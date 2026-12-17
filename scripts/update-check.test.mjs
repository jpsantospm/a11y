import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { lsRemoteArgs, updateCheck, localVersion, installedCommit, repoFromSource, DEFAULT_SOURCE } from './update-check.mjs';

// A git hook exports GIT_* variables that would point the temporary repos these tests create at the outer repo.
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX']) delete process.env[k];

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const dir = () => mkdtempSync(join(tmpdir(), 'a11y-uc-'));
const lock = (entry, key = 'a11y') => JSON.stringify({ version: 2, skills: { [key]: { sourceType: 'github', computedHash: 'x', ...entry } } });
const base = (over = {}) => ({ projectDir: dir(), skillDir: dir(), env: {}, tmp: dir(), now: 1_000_000, gitHead: () => null, lsRemote: async () => B, ...over });

test('local version: lock commit wins, then git checkout, then unknown', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  assert.deepEqual(localVersion({ projectDir, skillDir: dir(), gitHead: () => B }), { local: A, source: 'jpsantospm/a11y' });
  const p2 = dir();
  assert.equal(localVersion({ projectDir: p2, skillDir: dir(), gitHead: () => B }).local, B);
  assert.equal(localVersion({ projectDir: p2, skillDir: dir(), gitHead: () => null }).local, null);
});

test('local version: finds a renamed entry by skillName; a lock entry without commit falls through', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', skillName: 'a11y', commit: A }, 'a11y-kit'));
  assert.equal(localVersion({ projectDir, skillDir: dir(), gitHead: () => null }).local, A);
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y' }));
  assert.equal(localVersion({ projectDir, skillDir: dir(), gitHead: () => B }).local, B);
});

test('repoFromSource handles owner/repo, sourceUrl and full URLs', () => {
  assert.deepEqual(repoFromSource('jpsantospm/a11y'), { url: 'https://github.com/jpsantospm/a11y.git', slug: 'jpsantospm/a11y' });
  assert.deepEqual(repoFromSource('https://github.com/o/r.git'), { url: 'https://github.com/o/r.git', slug: 'o/r' });
  assert.deepEqual(repoFromSource(undefined), { url: DEFAULT_SOURCE, slug: 'jpsantospm/a11y' });
});

test('up to date, newer available (with compare URL), unknown local', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => A })), /up to date/i);
  const out = await updateCheck(base({ projectDir }));
  assert.match(out, /newer kit is available/);
  assert.match(out, /npx skills update a11y/);
  assert.match(out, new RegExp(`github.com/jpsantospm/a11y/compare/${A}...${B}`));
  assert.equal(out.split('\n').length, 1);
  assert.match(await updateCheck(base()), /Can.t tell.*npx skills add jpsantospm\/a11y/);
});

test('any remote failure prints one line and never throws', async () => {
  const out = await updateCheck(base({ gitHead: () => A, lsRemote: async () => { throw new Error('boom'); } }));
  assert.equal(out, "Couldn't check for kit updates (offline or no access).");
  assert.equal(await updateCheck(base({ gitHead: () => A, lsRemote: async () => '' })), "Couldn't check for kit updates (offline or no access).");
});

test('CI set: no output, no network', async () => {
  let called = false;
  assert.equal(await updateCheck(base({ env: { CI: 'true' }, gitHead: () => A, lsRemote: async () => { called = true; return B; } })), null);
  assert.equal(called, false);
});

test('throttle: once a day, cached in .a11y/ when it exists, else in tmp; --force bypasses', async () => {
  const projectDir = dir(); mkdirSync(join(projectDir, '.a11y'));
  let calls = 0;
  const o = (over = {}) => base({ projectDir, gitHead: () => A, lsRemote: async () => { calls++; return B; }, ...over });
  await updateCheck(o());
  assert.equal(calls, 1);
  const cache = JSON.parse(readFileSync(join(projectDir, '.a11y', 'update-check.json'), 'utf8'));
  assert.deepEqual([cache.local, cache.remote, cache.checkedAt], [A, B, 1_000_000]);
  assert.match(await updateCheck(o({ now: 1_000_000 + 3600_000 })), /newer kit/);
  assert.equal(calls, 1, 'cached within a day');
  await updateCheck(o({ now: 1_000_000 + 25 * 3600_000 }));
  assert.equal(calls, 2);
  await updateCheck(o({ force: true }));
  assert.equal(calls, 3);
  const noKit = base({ gitHead: () => A });
  await updateCheck(noKit);
  assert.ok(readdirSync(noKit.tmp).some((f) => /^a11y-update-check-[0-9a-f]{12}\.json$/.test(f)));
});

test('cache is ignored when the local version changed', async () => {
  const projectDir = dir(); mkdirSync(join(projectDir, '.a11y'));
  let calls = 0;
  const o = (head) => base({ projectDir, gitHead: () => head, lsRemote: async () => { calls++; return B; } });
  await updateCheck(o(A));
  assert.match(await updateCheck(o(B)), /up to date/i);
  assert.equal(calls, 2);
});

test('a lock entry with a ref (installed from a branch or tag) is compared with that ref, not HEAD', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', ref: 'real-run', commit: A }));
  assert.deepEqual(localVersion({ projectDir, skillDir: dir() }), { local: A, source: 'jpsantospm/a11y', ref: 'real-run' });
  const asked = [];
  const out = await updateCheck(base({ projectDir, lsRemote: async (url, ref) => { asked.push(ref); return A; } }));
  assert.deepEqual(asked, ['real-run']);
  assert.match(out, /up to date/i);
});

test('git HEAD is used only when the kit folder is its own repo root; a copy inside another repo is "installed by copy"', () => {
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  const outer = dir();
  git(outer, 'init', '-q');
  git(outer, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'x');
  const inner = join(outer, 'vendor', 'a11y');
  mkdirSync(inner, { recursive: true });
  assert.equal(localVersion({ projectDir: dir(), skillDir: inner }).local, null);
  assert.match(localVersion({ projectDir: dir(), skillDir: outer }).local, /^[0-9a-f]{40}$/);
});

test('a failed check is cached for the day: the failure line shows once, --force tries again', async () => {
  const projectDir = dir();
  mkdirSync(join(projectDir, '.a11y'));
  const fail = async () => { throw new Error('boom'); };
  const o = (over) => base({ projectDir, gitHead: () => A, ...over });
  assert.match(await updateCheck(o({ lsRemote: fail })), /Couldn't check/);
  const cached = JSON.parse(readFileSync(join(projectDir, '.a11y', 'update-check.json'), 'utf8'));
  assert.deepEqual(cached, { checkedAt: 1_000_000, local: A, url: DEFAULT_SOURCE, remote: null, failed: true });
  let called = false;
  assert.equal(await updateCheck(o({ now: 1_000_000 + 1000, lsRemote: async () => { called = true; return B; } })), null);
  assert.equal(called, false);
  assert.match(await updateCheck(o({ now: 1_000_000 + 1000, force: true })), /newer kit/);
  assert.match(await updateCheck(o({ now: 1_000_000 + 25 * 3600 * 1000, lsRemote: fail })), /Couldn't check/);
});

test('without .a11y/, the tmp cache is per project: one project\'s failure does not silence another', async () => {
  const tmp = dir();
  const fail = async () => { throw new Error('boom'); };
  const msg = "Couldn't check for kit updates (offline or no access).";
  assert.equal(await updateCheck(base({ tmp, gitHead: () => A, lsRemote: fail })), msg);
  assert.equal(await updateCheck(base({ tmp, gitHead: () => A, lsRemote: fail })), msg, 'second project still reports');
  assert.equal(readdirSync(tmp).length, 2);
});

test('same answer from the kit folder and the project root', async () => {
  const { findProjectDir } = await import('./update-check.mjs');
  const project = dir();
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  const skillDir = join(project, '.agents', 'skills', 'a11y');
  mkdirSync(skillDir, { recursive: true });
  assert.equal(findProjectDir(skillDir), project);
  const fromRoot = await updateCheck(base({ projectDir: project, skillDir, lsRemote: async () => A }));
  const fromSkill = await updateCheck(base({ projectDir: skillDir, skillDir, lsRemote: async () => A }));
  assert.match(fromRoot, /up to date/i);
  assert.equal(fromSkill, fromRoot);
  assert.equal(findProjectDir(dir()), null);
});

test('the kit folder\'s own (or a parent\'s) lock is ignored: only the working folder counts', async () => {
  const cwd = dir(), kit = dir();
  writeFileSync(join(cwd, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  writeFileSync(join(kit, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: B }));
  assert.match(await updateCheck(base({ projectDir: cwd, skillDir: kit, lsRemote: async () => A })), /up to date/i);
  // no lock in the working folder: the kit folder's lock is not read
  assert.match(await updateCheck(base({ projectDir: dir(), skillDir: kit })), /Can.t tell/);
});

test('the cache is written under the working folder', async () => {
  const cwd = dir(), kit = dir();
  mkdirSync(join(cwd, '.a11y')); mkdirSync(join(kit, '.a11y'));
  writeFileSync(join(cwd, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  await updateCheck(base({ projectDir: cwd, skillDir: kit }));
  assert.equal(readdirSync(join(cwd, '.a11y')).includes('update-check.json'), true);
  assert.equal(readdirSync(join(kit, '.a11y')).length, 0);
});

test('compares the project\'s kit.commit too: behind says to update the skill and re-pin', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: B }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => B }));
  assert.match(out, /the pin \(`kit.commit`\) behind/);
  assert.match(out, /npx skills update a11y/);
  assert.match(out, /ci --write --force/);
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => B })), /up to date/i);
  // global install: no lock, the pin alone is compared
  const g = dir();
  writeFileSync(join(g, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  assert.match(await updateCheck(base({ projectDir: g })), /the pin \(`kit.commit`\) behind/);
});

test('commitToPin: kit.commit, then the lock, then the public repo\'s head (global install)', async () => {
  const { commitToPin, configuredCommit } = await import('./update-check.mjs');
  const d = dir();
  const never = async () => { throw new Error('no network expected'); };
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  writeFileSync(join(d, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: B }));
  assert.deepEqual(await commitToPin({ cwd: d, lsRemote: never }), { commit: A, note: null });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: 'short' } }));
  assert.equal(configuredCommit(d), null);
  assert.deepEqual(await commitToPin({ cwd: d, lsRemote: never }), { commit: B, note: null });
  const g = dir();
  const r = await commitToPin({ cwd: g, lsRemote: async (url) => { assert.equal(url, DEFAULT_SOURCE); return A; } });
  assert.equal(r.commit, A);
  assert.match(r.note, /public repo's current commit \(global install/);
  assert.deepEqual(await commitToPin({ cwd: g, lsRemote: never }), { commit: null, note: null });
});

test('installedCommit: the lock commit, found walking up from a subfolder; null without one', () => {
  const project = dir();
  const sub = join(project, 'apps', 'web');
  mkdirSync(sub, { recursive: true });
  assert.equal(installedCommit(sub), null);
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  assert.equal(installedCommit(sub), A);
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y' }));
  assert.equal(installedCommit(sub), null);
});

test('a local-path lock without a commit: says it cannot compare, does not ask to reinstall', async () => {
  const { projectDir } = (() => ({ projectDir: dir() }))();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ sourceType: 'local', source: '/Users/x/a11y' }));
  const out = await updateCheck({ projectDir, skillDir: dir(), env: {}, tmp: dir(), gitHead: () => null, lsRemote: async () => { throw new Error('no network'); } });
  assert.match(out, /local folder/);
  assert.doesNotMatch(out, /[Rr]einstall/);
});

test('repoFromSource: github: and git+ forms; other hosts have no compare slug', () => {
  assert.deepEqual(repoFromSource('github:someone/a11y'), { url: 'https://github.com/someone/a11y.git', slug: 'someone/a11y' });
  assert.deepEqual(repoFromSource('git+ssh://git@git.example.com/team/a11y.git'), { url: 'ssh://git@git.example.com/team/a11y.git', slug: null });
  assert.deepEqual(repoFromSource('git+https://git.example.com/team/a11y.git'), { url: 'https://git.example.com/team/a11y.git', slug: null });
});

test('the source to compare with: kit.source, then the lock, then the mirror; no link off GitHub', async () => {
  const asked = [];
  const lsRemote = async (url) => { asked.push(url); return B; };
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'someone/a11y', commit: A }));
  await updateCheck(base({ projectDir, lsRemote }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { source: 'git+https://git.example.com/team/a11y.git' } }));
  const out = await updateCheck(base({ projectDir, lsRemote }));
  assert.deepEqual(asked, ['https://github.com/someone/a11y.git', 'https://git.example.com/team/a11y.git']);
  assert.match(out, /newer kit is available/);
  assert.ok(out.includes(`Installed ${A}, latest ${B}.`));
  assert.doesNotMatch(out, /compare/);
  const bare = dir();
  writeFileSync(join(bare, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  asked.length = 0;
  await updateCheck(base({ projectDir: bare, lsRemote }));
  assert.deepEqual(asked, [DEFAULT_SOURCE]);
});

test('commitToPin asks kit.source for the current commit', async () => {
  const { commitToPin } = await import('./update-check.mjs');
  const d = dir();
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { source: 'github:someone/a11y' } }));
  const r = await commitToPin({ cwd: d, lsRemote: async (url) => { assert.equal(url, 'https://github.com/someone/a11y.git'); return A; } });
  assert.equal(r.commit, A);
});

test('repoFromSource refuses anything that is not an accepted form or a plain https URL', () => {
  for (const bad of ['--upload-pack=touch /tmp/x', 'ext::sh -c id', 'git+ext::sh -c id', 'file:///tmp/r', '/tmp/r', '-x/y', 'http://git.example.com/a.git'])
    assert.equal(repoFromSource(bad), null, bad);
  assert.deepEqual(repoFromSource('https://git.example.com/team/a11y.git'), { url: 'https://git.example.com/team/a11y.git', slug: null });
});

test('repoFromSource accepts the scp form a lock holds, with no compare slug', () => {
  assert.deepEqual(repoFromSource('someone@git.example.com:team/a11y.git'), { url: 'someone@git.example.com:team/a11y.git', slug: null });
  assert.deepEqual(repoFromSource('someone@git.example.com:team/a11y'), { url: 'someone@git.example.com:team/a11y', slug: null });
});

test('repoFromSource refuses malformed scp forms', () => {
  for (const bad of ['-u@git.example.com:team/a11y.git', 'u@-git.example.com:team/a11y.git', 'u@git.example.com:-team/a11y.git',
    'u@git.example.com:team/../a11y.git', 'u@git.example.com:..', 'u@ext::sh -c id', 'ext::u@git.example.com:team/a.git', 'file:u@git.example.com:team/a.git',
    'u@git.example.com:/team/a11y.git', 'u@git.example.com:team/a 11y.git', 'u@git.example.com:team/a11y.git; id', 'u@git.example.com:team:$(id)/a.git',
    'u@git.example.com:22:team/a.git', 'u@git.example.com::team/a.git', 'u@git.example.com:'])
    assert.equal(repoFromSource(bad), null, bad);
});

test('a lock naming its fork in scp form is compared with that fork, without a compare link', async () => {
  const asked = [];
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'someone@git.example.com:team/a11y.git', sourceType: 'git', commit: A }));
  const out = await updateCheck(base({ projectDir, lsRemote: async (url) => { asked.push(url); return B; } }));
  assert.deepEqual(asked, ['someone@git.example.com:team/a11y.git']);
  assert.match(out, /newer kit is available/);
  assert.doesNotMatch(out, /compare/);
});

test('ls-remote gets `--` before the URL', () => {
  assert.deepEqual(lsRemoteArgs('https://git.example.com/a.git'), ['ls-remote', '--', 'https://git.example.com/a.git', 'HEAD']);
  assert.deepEqual(lsRemoteArgs('u', 'main').slice(0, 3), ['ls-remote', '--', 'u']);
});

test('an invalid kit.source or lock source never reaches ls-remote; the mirror is used and the line says so', async () => {
  for (const bad of ['--upload-pack=touch /tmp/x', 'ext::sh -c id']) {
    const asked = [];
    const lsRemote = async (url) => { asked.push(url); return B; };
    const projectDir = dir();
    writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'someone/a11y', commit: A }));
    writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { source: bad } }));
    const out = await updateCheck(base({ projectDir, lsRemote }));
    assert.deepEqual(asked, [DEFAULT_SOURCE]);
    assert.match(out, /kit\.source is not a valid source; using the default/);
    const p2 = dir(); asked.length = 0;
    writeFileSync(join(p2, 'skills-lock.json'), lock({ source: bad, commit: A }));
    assert.match(await updateCheck(base({ projectDir: p2, lsRemote })), /not a valid source; using the default/);
    assert.deepEqual(asked, [DEFAULT_SOURCE]);
  }
});

test('commitToPin with an invalid kit.source uses the mirror; the note names the source', async () => {
  const { commitToPin } = await import('./update-check.mjs');
  const d = dir();
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { source: '--upload-pack=x' } }));
  const urls = [];
  await commitToPin({ cwd: d, lsRemote: async (u) => { urls.push(u); return A; } });
  assert.deepEqual(urls, [DEFAULT_SOURCE]);
  const g = dir();
  writeFileSync(join(g, 'a11y.config.json'), JSON.stringify({ kit: { source: 'github:someone/a11y' } }));
  assert.match((await commitToPin({ cwd: g, lsRemote: async () => A })).note, /github:someone\/a11y/);
});

test('a cache entry without a url is not trusted', async () => {
  const projectDir = dir(); mkdirSync(join(projectDir, '.a11y'));
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantospm/a11y', commit: A }));
  writeFileSync(join(projectDir, '.a11y', 'update-check.json'), JSON.stringify({ checkedAt: 1_000_000, local: A, remote: A }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => B })), /newer kit/);
});
