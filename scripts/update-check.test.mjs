import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { lsRemoteArgs, treePath, updateCheck, localVersion, kitLock, commitToPin, findProjectDir, globalLockPath } from './update-check.mjs';
import { DEFAULT_SOURCE } from './kit.mjs';

// The mirror as a skills lock names it. Written out here, not imported from kit.mjs: these tests pin the user-facing text.
const MIRROR = 'premium-minds/a11y';

// The global skills lock is read from HOME / XDG_STATE_HOME: point them at an empty folder so the developer's own lock never leaks into a test.
const HOME = mkdtempSync(join(tmpdir(), 'a11y-uc-home-'));
process.env.HOME = HOME; delete process.env.XDG_STATE_HOME;

// A git hook exports GIT_* variables that would point the temporary repos these tests create at the outer repo.
for (const k of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX']) delete process.env[k];

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const dir = () => mkdtempSync(join(tmpdir(), 'a11y-uc-'));
const lock = (entry, key = 'a11y') => JSON.stringify({ version: 2, skills: { [key]: { sourceType: 'github', computedHash: 'x', ...entry } } });
const lv = ({ projectDir, ...rest }) => localVersion({ entry: kitLock(projectDir)?.entry, ...rest });
const base = (over = {}) => ({ projectDir: dir(), skillDir: dir(), env: {}, tmp: dir(), now: 1_000_000, gitHead: () => null, lsRemote: async () => B, compare: async () => 'behind', ...over });

test('local version: lock commit wins, then git checkout, then unknown', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  assert.deepEqual(lv({ projectDir, skillDir: dir(), gitHead: () => B }), { local: A, source: MIRROR });
  const p2 = dir();
  assert.equal(lv({ projectDir: p2, skillDir: dir(), gitHead: () => B }).local, B);
  assert.equal(lv({ projectDir: p2, skillDir: dir(), gitHead: () => null }).local, null);
});

test('local version: finds a renamed entry by skillName; a lock entry without commit falls through', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, skillName: 'a11y', commit: A }, 'a11y-kit'));
  assert.equal(lv({ projectDir, skillDir: dir(), gitHead: () => null }).local, A);
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR }));
  assert.equal(lv({ projectDir, skillDir: dir(), gitHead: () => B }).local, B);
});

test('up to date, newer available (with compare URL), unknown local', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => A })), /up to date/i);
  const out = await updateCheck(base({ projectDir }));
  assert.match(out, /latest commit is/);
  assert.match(out, /npx skills update a11y/);
  assert.match(out, new RegExp(`github.com/${MIRROR}/compare/${A}...${B}`));
  assert.equal(out.split('\n').length, 1);
  assert.match(await updateCheck(base()), new RegExp(`Can.t tell.*npx skills add ${MIRROR}`));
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
  assert.match(await updateCheck(o({ now: 1_000_000 + 3600_000 })), /latest commit is/);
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
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, ref: 'real-run', commit: A }));
  assert.deepEqual(lv({ projectDir, skillDir: dir() }), { local: A, source: MIRROR, ref: 'real-run' });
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
  assert.equal(lv({ projectDir: dir(), skillDir: inner }).local, null);
  assert.match(lv({ projectDir: dir(), skillDir: outer }).local, /^[0-9a-f]{40}$/);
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
  assert.match(await updateCheck(o({ now: 1_000_000 + 1000, force: true })), /latest commit is/);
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
  const project = dir();
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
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
  writeFileSync(join(cwd, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  writeFileSync(join(kit, 'skills-lock.json'), lock({ source: MIRROR, commit: B }));
  assert.match(await updateCheck(base({ projectDir: cwd, skillDir: kit, lsRemote: async () => A })), /up to date/i);
  // no lock in the working folder: the kit folder's lock is not read
  assert.match(await updateCheck(base({ projectDir: dir(), skillDir: kit })), /Can.t tell/);
});

test('the cache is written under the working folder', async () => {
  const cwd = dir(), kit = dir();
  mkdirSync(join(cwd, '.a11y')); mkdirSync(join(kit, '.a11y'));
  writeFileSync(join(cwd, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  await updateCheck(base({ projectDir: cwd, skillDir: kit }));
  assert.equal(readdirSync(join(cwd, '.a11y')).includes('update-check.json'), true);
  assert.equal(readdirSync(join(kit, '.a11y')).length, 0);
});

test('compares the project\'s kit.commit too: a differing pin says to re-pin, and names nothing else', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: B }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => B }));
  assert.match(out, /The pin \(`kit.commit`\) differs from the latest: change it to b{40}, then run `npx -y github:premium-minds\/a11y#b{40} a11y ci --write --force` \(add `--script`/);
  assert.match(out, /update the pinned commit in `ACCESSIBILITY\.md` \(commands and kit links\)\. Steps: "Bump the kit" in the kit's README: https:\/\/github\.com\/premium-minds\/a11y#bump-the-kit/);
  assert.doesNotMatch(out, /skill differs|npx skills update|<a11y>/);
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => B })), /up to date/i);
  // global install: no lock, the pin alone is compared
  const g = dir();
  writeFileSync(join(g, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  assert.match(await updateCheck(base({ projectDir: g })), /The pin \(`kit.commit`\) differs from the latest/);
});

test('commitToPin: kit.commit, then the lock, then the public repo\'s head (no commit in a lock entry)', async () => {
  const d = dir();
  const never = async () => { throw new Error('no network expected'); };
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  writeFileSync(join(d, 'skills-lock.json'), lock({ source: MIRROR, commit: B }));
  assert.deepEqual(await commitToPin({ cwd: d, lsRemote: never }), { commit: A, note: null });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: 'short' } }));
  assert.deepEqual(await commitToPin({ cwd: d, lsRemote: never }), { commit: B, note: null });
  const g = dir();
  const r = await commitToPin({ cwd: g, lsRemote: async (url) => { assert.equal(url, DEFAULT_SOURCE); return A; } });
  assert.equal(r.commit, A);
  assert.match(r.note, /public repo's current commit \(no commit in a lock entry/);
  assert.deepEqual(await commitToPin({ cwd: g, lsRemote: never }), { commit: null, note: null });
});

test('kitLock: the lock commit, found walking up from a subfolder; null without one', () => {
  const project = dir();
  const sub = join(project, 'apps', 'web');
  mkdirSync(sub, { recursive: true });
  assert.equal(kitLock(sub)?.entry?.commit ?? null, null);
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  assert.equal(kitLock(sub).entry.commit, A);
  writeFileSync(join(project, 'skills-lock.json'), lock({ source: MIRROR }));
  assert.equal(kitLock(sub)?.entry?.commit ?? null, null);
});

test('a local-path lock without a commit: says it cannot compare, does not ask to reinstall', async () => {
  const { projectDir } = (() => ({ projectDir: dir() }))();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ sourceType: 'local', source: '/Users/x/a11y' }));
  const out = await updateCheck({ projectDir, skillDir: dir(), env: {}, tmp: dir(), gitHead: () => null, lsRemote: async () => { throw new Error('no network'); } });
  assert.match(out, /local folder/);
  assert.doesNotMatch(out, /[Rr]einstall/);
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
  assert.match(out, /latest commit is/);
  assert.ok(out.includes(`Installed ${A}, latest ${B}.`));
  assert.doesNotMatch(out, /compare/);
  const bare = dir();
  writeFileSync(join(bare, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  asked.length = 0;
  await updateCheck(base({ projectDir: bare, lsRemote }));
  assert.deepEqual(asked, [DEFAULT_SOURCE]);
});

test('commitToPin asks kit.source for the current commit', async () => {
  const d = dir();
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { source: 'github:someone/a11y' } }));
  const r = await commitToPin({ cwd: d, lsRemote: async (url) => { assert.equal(url, 'https://github.com/someone/a11y.git'); return A; } });
  assert.equal(r.commit, A);
});

test('a lock naming its fork in scp form is compared with that fork, without a compare link', async () => {
  const asked = [];
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'someone@git.example.com:team/a11y.git', sourceType: 'git', commit: A }));
  const out = await updateCheck(base({ projectDir, lsRemote: async (url) => { asked.push(url); return B; } }));
  assert.deepEqual(asked, ['someone@git.example.com:team/a11y.git']);
  assert.match(out, /latest commit is/);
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

test('commitToPin with kit.source "" pins to the mirror, no note about the source', async () => {
  const d = dir();
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { source: '' } }));
  const r = await commitToPin({ cwd: d, lsRemote: async (url) => { assert.equal(url, DEFAULT_SOURCE); return A; } });
  assert.equal(r.commit, A);
  assert.match(r.note, /the public repo's current commit/);
  assert.doesNotMatch(r.note, /not a valid source/);
});

test('a lock ref is not sent to another source: kit.source "" or an invalid lock source', async () => {
  for (const [cfg, src] of [[{ kit: { source: '' } }, 'someone/a11y'], [{}, 'ext::sh -c id']]) {
    const projectDir = dir();
    writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify(cfg));
    writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: src, ref: 'br', commit: A }));
    const asked = [];
    await updateCheck(base({ projectDir, lsRemote: async (url, ref) => { asked.push(ref); return A; } }));
    assert.deepEqual(asked, [undefined]);
  }
});

test('commitToPin with an invalid kit.source uses the mirror; the note names the source', async () => {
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
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  writeFileSync(join(projectDir, '.a11y', 'update-check.json'), JSON.stringify({ checkedAt: 1_000_000, local: A, remote: A }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => B })), /latest commit is/);
});

test('a lock-only form in kit.source is refused like any invalid config source: mirror and note', async () => {
  const d = dir();
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { source: 'u@git.example.com:team/a11y.git' } }));
  const r = await commitToPin({ cwd: d, lsRemote: async (url) => { assert.equal(url, DEFAULT_SOURCE); return A; } });
  assert.equal(r.commit, A);
  assert.match(r.note, /kit\.source is not a valid source/);
});

// ---- the skills CLI's global lock ----
const globalLock = (entry, key = 'a11y') => JSON.stringify({ version: 3, skills: { [key]: { source: MIRROR, sourceType: 'github', sourceUrl: `https://github.com/${MIRROR}.git`, skillPath: 'skills/a11y/SKILL.md', ...entry } }, dismissed: {}, lastSelectedAgents: [] });
const putGlobal = (content, { xdg = false } = {}) => {
  const root = dir();
  const file = xdg ? join(root, 'skills', '.skill-lock.json') : join(root, '.agents', '.skill-lock.json');
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
  return xdg ? { env: { XDG_STATE_HOME: root }, home: dir() } : { env: {}, home: root };
};
const lockedProject = (entry) => { const d = dir(); writeFileSync(join(d, 'skills-lock.json'), lock(entry)); return d; };

test('global lock path: XDG_STATE_HOME/skills/.skill-lock.json when set, else ~/.agents/.skill-lock.json', () => {
  assert.equal(globalLockPath({ env: { XDG_STATE_HOME: '/x/state' }, home: '/h' }), join('/x/state', 'skills', '.skill-lock.json'));
  assert.equal(globalLockPath({ env: {}, home: '/h' }), join('/h', '.agents', '.skill-lock.json'));
  assert.equal(globalLockPath(), join(HOME, '.agents', '.skill-lock.json'), 'defaults read HOME at call time');
});

test('a global install: found via XDG_STATE_HOME and via the home folder; says which place', () => {
  for (const xdg of [true, false]) {
    const where = putGlobal(globalLock({ commit: A }), { xdg });
    const found = kitLock(dir(), where);
    assert.equal(found.place, 'global');
    assert.equal(found.entry.commit, A);
  }
  assert.equal(kitLock(dir(), { env: {}, home: dir() }), null);
  assert.equal(kitLock(lockedProject({ source: MIRROR, commit: B }), putGlobal(globalLock({ commit: A }))).place, 'project');
});

test('a renamed entry (skillName) is found in the global lock', () => {
  const where = putGlobal(globalLock({ skillName: 'a11y', commit: A }, 'a11y-kit'));
  assert.equal(kitLock(dir(), where).entry.commit, A);
});

test('update-check with a global install: compares its commit and says to update globally', async () => {
  const where = putGlobal(globalLock({ commit: A }));
  assert.match(await updateCheck(base({ ...where, lsRemote: async () => A })), /up to date/i);
  const out = await updateCheck(base({ ...where }));
  assert.match(out, /npx skills update -g a11y/);
  assert.match(out, new RegExp(`compare/${A}...${B}`));
  const project = await updateCheck(base({ projectDir: lockedProject({ source: MIRROR, commit: A }), ...where }));
  assert.match(project, /npx skills update a11y`/);
  assert.doesNotMatch(project, / -g /);
});

test('a project lock with the kit wins over the global lock; the global one is not read', async () => {
  const where = putGlobal(globalLock({ commit: B }));
  const projectDir = lockedProject({ source: MIRROR, commit: A });
  assert.match(await updateCheck(base({ projectDir, ...where, lsRemote: async () => A })), /up to date/i);
  assert.equal(kitLock(projectDir, where).place, 'project');
  // a project lock without an entry for the kit falls through to the global one
  const other = dir(); writeFileSync(join(other, 'skills-lock.json'), JSON.stringify({ version: 1, skills: { other: { source: 'x/y', commit: A } } }));
  assert.equal(kitLock(other, where).place, 'global');
});

test('a global lock with a local-folder source: no remote to compare', async () => {
  const where = putGlobal(globalLock({ source: '/some/local/a11y', sourceType: 'local' }));
  assert.match(await updateCheck(base({ ...where, lsRemote: async () => { throw new Error('no network expected'); } })), /local folder/);
});

test('kit.commit still wins over a global install: compared, and pinned', async () => {
  const where = putGlobal(globalLock({ commit: A }));
  const projectDir = dir();
  const C = 'c'.repeat(40);
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: C } }));
  assert.match(await updateCheck(base({ projectDir, ...where, lsRemote: async () => A })), /The pin \(`kit.commit`\) differs from the latest/);
  assert.deepEqual(await commitToPin({ cwd: projectDir, ...where, lsRemote: async () => { throw new Error('no'); } }), { commit: C, note: null });
});

test('no entry in either place, or an unreadable global lock: cannot tell; never throws', async () => {
  const msg = /Can.t tell.*no lock entry in the project's skills-lock\.json or the global skills lock/;
  assert.match(await updateCheck(base({ env: {}, home: dir() })), msg);
  for (const bad of ['{ not json', 'null', '[]', JSON.stringify({ skills: 5 })]) {
    assert.match(await updateCheck(base(putGlobal(bad))), msg);
    assert.match(await updateCheck(base(putGlobal(bad, { xdg: true }))), msg);
  }
});

test('commitToPin pins to the global install\'s commit and says so', async () => {
  const where = putGlobal(globalLock({ commit: A }));
  const never = async () => { throw new Error('no network expected'); };
  const r = await commitToPin({ cwd: dir(), ...where, lsRemote: never });
  assert.equal(r.commit, A);
  assert.match(r.note, /global install/);
  assert.deepEqual(await commitToPin({ cwd: lockedProject({ source: MIRROR, commit: B }), ...where, lsRemote: never }), { commit: B, note: null });
  const bad = putGlobal('{ nope');
  assert.equal((await commitToPin({ cwd: dir(), ...bad, lsRemote: async () => A })).commit, A);
});

test('the global lock is shared: its entry counts only when kit.source is unset or names the same repo', async () => {
  const where = putGlobal(globalLock({ commit: A }));
  const never = async () => { throw new Error('no network expected'); };
  // same repo in another form: owner/repo (the lock's source) vs a git+https kit.source
  const same = dir(); writeFileSync(join(same, 'a11y.config.json'), JSON.stringify({ kit: { source: `git+https://github.com/${MIRROR}.git` } }));
  assert.equal(kitLock(same, { ...where, source: `git+https://github.com/${MIRROR}.git` })?.place, 'global');
  assert.match(await updateCheck(base({ projectDir: same, ...where, lsRemote: async () => A })), /up to date/i);
  assert.deepEqual(await commitToPin({ cwd: same, ...where, lsRemote: never }), { commit: A, note: "Pinned to the commit of the global install (the skills CLI's global lock)." });
  // a fork as kit.source: the mirror's global entry is ignored (current commit of the fork, no lock compare)
  const fork = dir(); writeFileSync(join(fork, 'a11y.config.json'), JSON.stringify({ kit: { source: 'github:someone/a11y' } }));
  const urls = [];
  const out = await updateCheck(base({ projectDir: fork, ...where, lsRemote: async (u) => { urls.push(u); return B; } }));
  assert.doesNotMatch(out, /behind/);
  assert.deepEqual(urls, []); // nothing to compare: it cannot tell, and asks no remote
  const r = await commitToPin({ cwd: fork, ...where, lsRemote: async (url) => { assert.equal(url, 'https://github.com/someone/a11y.git'); return B; } });
  assert.equal(r.commit, B);
  assert.match(r.note, /current commit of github:someone\/a11y/);
});

test('a commit that is not a full sha counts as no commit, in either lock', async () => {
  for (const bad of ['abc123', 'A'.repeat(40), 42, '']) {
    assert.equal(kitLock(dir(), putGlobal(globalLock({ commit: bad }))).entry.commit, null);
    assert.equal(kitLock(lockedProject({ source: MIRROR, commit: bad }), {}).entry.commit, null);
  }
  const out = await updateCheck(base(putGlobal(globalLock({ commit: 'abc123' }))));
  assert.doesNotMatch(out, /abc123/);
  assert.equal((await commitToPin({ cwd: dir(), ...putGlobal(globalLock({ commit: 'abc123' })), lsRemote: async () => B })).commit, B);
});

test("can't tell: an entry without a commit says so; no entry says there is no lock entry", async () => {
  assert.match(await updateCheck(base(putGlobal(globalLock({})))), /Can.t tell which kit version is installed \(no commit in the kit's lock entry\)\. Reinstall/);
  assert.match(await updateCheck(base({ projectDir: lockedProject({ source: MIRROR }) })), /\(no commit in the kit's lock entry\)/);
  assert.match(await updateCheck(base({ env: {}, home: dir() })), /\(no lock entry in the project's skills-lock\.json or the global skills lock\)/);
});

test('XDG_STATE_HOME wins over the home folder when both locks exist', () => {
  const root = dir(), home = dir();
  mkdirSync(join(root, 'skills'), { recursive: true }); mkdirSync(join(home, '.agents'), { recursive: true });
  writeFileSync(join(root, 'skills', '.skill-lock.json'), globalLock({ commit: A }));
  writeFileSync(join(home, '.agents', '.skill-lock.json'), globalLock({ commit: B }));
  assert.equal(kitLock(dir(), { env: { XDG_STATE_HOME: root }, home }).entry.commit, A);
  assert.equal(kitLock(dir(), { env: {}, home }).entry.commit, B);
});

test('a bad global lock next to a project lock with the kit: the project result, no error', async () => {
  const where = putGlobal('{ not json');
  const projectDir = lockedProject({ source: MIRROR, commit: A });
  assert.equal(kitLock(projectDir, where).place, 'project');
  assert.match(await updateCheck(base({ projectDir, ...where, lsRemote: async () => A })), /up to date/i);
  assert.match(await updateCheck(base({ projectDir, ...where })), /latest commit is/);
});

test('advice per part: only the pin is current, only the global skill differs: no re-pin text, no raw placeholder', async () => {
  const where = putGlobal(globalLock({ commit: A }));
  const projectDir = dir();
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  const out = await updateCheck(base({ projectDir, ...where, lsRemote: async () => B }));
  assert.match(out, /^The kit's latest commit is b{7}\. The installed skill differs from the latest: run `npx skills update -g a11y`\. Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README \(https:\/\/github\.com\/premium-minds\/a11y#audits-on-skillssh\)\. See what changed: .*\/compare\/a{40}\.\.\.b{40}$/);
  assert.doesNotMatch(out, /pin|re-pin|ci --write|<a11y>/);
});

test('advice per part: both differing gives both sentences, with the project\'s kit.source in the command', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'someone/a11y', commit: A }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A, source: 'github:someone/a11y' } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => B }));
  assert.match(out, /^The kit's latest commit is b{7}\. The installed skill differs from the latest: run `npx skills update a11y`\. Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README \(https:\/\/github\.com\/someone\/a11y#audits-on-skillssh\)\. The pin \(`kit.commit`\) differs from the latest: change it to b{40}, then run `npx -y github:someone\/a11y#b{40} a11y ci --write --force` \(add `--script` if your CI uses the script\)\./);
  assert.doesNotMatch(out, /<a11y>/);
});

test('no GitHub slug: the pin-only line says "Pinned", the skill line says "Installed"', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A, source: 'git+https://git.example.com/team/a11y.git' } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => B }));
  assert.match(out, new RegExp(`Pinned ${A}, latest ${B}\\.$`));
  assert.match(out, /npx -y git\+https:\/\/git\.example\.com\/team\/a11y\.git#b{40} a11y ci/);
});

test('no GitHub slug (a git+ssh fork): the audits note has no link', async () => {
  const projectDir = dir();
  const source = 'git+ssh://git@git.example.com/team/a11y.git';
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source, commit: A }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A, source } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => B }));
  assert.match(out, /Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README\./);
  assert.doesNotMatch(out, /#audits-on-skillssh/);
});

// The installed skill (A, in the lock) against the pin (B, in the config): the compare API says whether the pin is ahead of the skill.
const pinned = ({ global = false } = {}) => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: A }));
  mkdirSync(join(projectDir, '.a11y'));
  return projectDir;
};

test('skill older than the pin: a STOP line, mentioning the update command and the OK', async () => {
  const seen = [];
  const out = await updateCheck(base({ projectDir: pinned(), compare: async (...a) => { seen.push(a); return 'ahead'; } }));
  assert.match(out, /^STOP: the installed skill \(aaaaaaa\) is older than the pin \(bbbbbbb\): run `npx skills update a11y`\. Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README \(https:\/\/github\.com\/premium-minds\/a11y#audits-on-skillssh\)\. Continue only once the person OKs/);
  assert.match(out, /no person in the loop: stop and report/);
  assert.equal(out.split('\n').length, 1);
  assert.deepEqual(seen, [[MIRROR, A, B]]);
});

test('skill older than the pin, global install: the -g form', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  const g = dir();
  mkdirSync(join(g, '.agents'));
  writeFileSync(join(g, '.agents', '.skill-lock.json'), lock({ source: MIRROR, commit: A }));
  const out = await updateCheck(base({ projectDir, home: g, compare: async () => 'ahead' }));
  assert.match(out, /^STOP: .*run `npx skills update -g a11y`/);
});

test('skill equal to or newer than the pin, or no lock: no STOP', async () => {
  for (const status of ['identical', 'behind']) {
    assert.doesNotMatch(await updateCheck(base({ projectDir: pinned(), compare: async () => status })), /^STOP:/);
  }
  const g = dir();
  writeFileSync(join(g, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  let called = false;
  assert.doesNotMatch(await updateCheck(base({ projectDir: g, compare: async () => { called = true; return 'ahead'; } })), /^STOP:/);
  assert.equal(called, false);
});

test("compare unreachable or shas unknown: a STOP line that says it can't tell", async () => {
  for (const compare of [async () => { throw new Error('offline'); }, async () => null, async () => 'diverged']) {
    const out = await updateCheck(base({ projectDir: pinned(), compare }));
    assert.match(out, /^STOP: can't tell whether the installed skill \(aaaaaaa\) is older than the pin \(bbbbbbb\)/);
  }
});

test('the compare result is cached for the day (not a failed one); --force asks again', async () => {
  const projectDir = pinned();
  let calls = 0;
  const o = (over = {}) => base({ projectDir, compare: async () => { calls++; return 'ahead'; }, ...over });
  await updateCheck(o());
  await updateCheck(o({ now: 1_000_000 + 3600_000 }));
  assert.equal(calls, 1);
  await updateCheck(o({ now: 1_000_000 + 25 * 3600_000 }));
  assert.equal(calls, 2);
  await updateCheck(o({ force: true }));
  assert.equal(calls, 3);
  const p2 = pinned(); let fails = 0;
  const f = () => base({ projectDir: p2, compare: async () => { fails++; return null; } });
  await updateCheck(f()); await updateCheck(f());
  assert.equal(fails, 2);
});

// The skills CLI moves the lock's commit only when the skill folder changes: a kit release that touches no skill file leaves the lock behind the pin for good.
const HASH = 'c'.repeat(40), OTHER = 'e'.repeat(40);
const sameTree = { skillFolderHash: HASH, skillPath: 'skills/a11y/SKILL.md' };
const pinnedWith = (extra) => {
  const projectDir = pinned();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: A, ...extra }));
  return projectDir;
};

test('lock commit behind the pin but the skill folder is the same tree: no STOP; the match is cached for the day, --force asks again', async () => {
  const seen = [];
  const projectDir = pinnedWith(sameTree);
  const o = (over = {}) => base({ projectDir, compare: async () => 'ahead', treeSha: async (...a) => { seen.push(a); return HASH; }, ...over });
  const out = await updateCheck(o());
  assert.doesNotMatch(out, /STOP:/);
  assert.equal(out, 'Kit is up to date.');
  assert.deepEqual(seen, [[MIRROR, B, 'skills/a11y']]);
  await updateCheck(o({ now: 1_000_000 + 3600_000 }));
  assert.equal(seen.length, 1);
  await updateCheck(o({ force: true }));
  assert.equal(seen.length, 2);
});

test('same skill folder: the advice never says to run skills update, only a differing pin is named', async () => {
  const out = await updateCheck(base({ projectDir: pinnedWith(sameTree), compare: async () => 'ahead', treeSha: async () => HASH, lsRemote: async () => 'd'.repeat(40) }));
  assert.doesNotMatch(out, /skills update/);
  assert.match(out, /The pin \(`kit.commit`\) differs from the latest/);
  const cant = await updateCheck(base({ projectDir: pinnedWith(sameTree), compare: async () => null, treeSha: async () => HASH }));
  assert.doesNotMatch(cant, /STOP:/);
});

test('the STOP stays when the tree differs or can not be had, or the lock has no hash or path', async () => {
  const cases = [[sameTree, async () => OTHER], [sameTree, async () => { throw new Error('offline'); }], [sameTree, async () => null], [{ skillPath: sameTree.skillPath }, async () => HASH], [{ skillFolderHash: HASH }, async () => HASH]];
  for (const [e, treeSha] of cases) {
    assert.match(await updateCheck(base({ projectDir: pinnedWith(e), compare: async () => 'ahead', treeSha })), /^STOP: the installed skill \(aaaaaaa\) is older/);
  }
  assert.match(await updateCheck(base({ projectDir: pinnedWith(sameTree), compare: async () => null, treeSha: async () => OTHER })), /^STOP: can't tell/);
});

test('a skillPath that is not a plain subfolder (root, absolute, `..`) is never tree-checked: the STOP stays', async () => {
  for (const skillPath of ['SKILL.md', '../x/SKILL.md', '/skills/a11y/SKILL.md', 'skills/../a11y/SKILL.md']) {
    let called = false;
    const out = await updateCheck(base({ projectDir: pinnedWith({ skillFolderHash: HASH, skillPath }), compare: async () => 'ahead', treeSha: async () => { called = true; return HASH; } }));
    assert.match(out, /^STOP:/, skillPath);
    assert.equal(called, false, skillPath);
  }
});

test('the tree API path encodes each folder segment', () => {
  assert.equal(treePath(MIRROR, B, 'skills/a11y'), `${MIRROR}/git/trees/${B}:skills/a11y`);
  assert.equal(treePath(MIRROR, B, 'my skills/a#1?/100%'), `${MIRROR}/git/trees/${B}:my%20skills/a%231%3F/100%25`);
});

test('a skill installed at a full sha (ref is a sha) is pinned on purpose: one line, no remote check, no failure', async () => {
  const projectDir = dir(), tmp = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, ref: A, commit: A }));
  const lsRemote = async () => { throw new Error('must not be called'); };
  const out = await updateCheck(base({ projectDir, tmp, lsRemote }));
  assert.equal(out, `The skill is pinned at ${'a'.repeat(7)} (installed with \`skills add ${MIRROR}@<sha>\`): \`skills update\` does not move it. No update check.`);
  assert.equal(await updateCheck(base({ projectDir, tmp, lsRemote })), out); // not turned into a daily failure
});

test('a sha-pinned skill whose kit.commit is another commit says how to install that one', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, ref: A, commit: A }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: B } }));
  const out = await updateCheck(base({ projectDir, lsRemote: async () => { throw new Error('no'); } }));
  assert.equal(out, `The skill is pinned at ${'a'.repeat(7)} but kit.commit is ${'b'.repeat(7)}: run \`npx skills add ${MIRROR}@${B} --skill a11y\` (add \`-g\` for a global install), or re-add without @ to follow the latest. Refused by the skills.sh audits? See "Audits on skills.sh" in the kit's README (https://github.com/${MIRROR}#audits-on-skillssh).`);
});

test('the pin advice for a GitHub source links the README section', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: MIRROR, commit: B }));
  writeFileSync(join(projectDir, 'a11y.config.json'), JSON.stringify({ kit: { commit: A } }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => B })), new RegExp(`"Bump the kit" in the kit's README: https://github.com/${MIRROR}#bump-the-kit`));
});

test('every advice to run skills update or add points to the README section on skills.sh audits', async () => {
  const stop = await updateCheck(base({ projectDir: pinned(), compare: async () => 'ahead' }));
  assert.match(stop, /Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README \(https:\/\/github\.com\/premium-minds\/a11y#audits-on-skillssh\)\. Continue only/);
  const cant = await updateCheck(base({ projectDir: pinned(), compare: async () => null }));
  assert.match(cant, /to be safe\. Refused by the skills\.sh audits\? See "Audits on skills\.sh" in the kit's README/);
});
