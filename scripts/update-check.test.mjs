import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { updateCheck, localVersion, repoFromSource, DEFAULT_SOURCE } from './update-check.mjs';

const A = 'a'.repeat(40), B = 'b'.repeat(40);
const dir = () => mkdtempSync(join(tmpdir(), 'a11y-uc-'));
const lock = (entry, key = 'a11y') => JSON.stringify({ version: 2, skills: { [key]: { sourceType: 'github', computedHash: 'x', ...entry } } });
const base = (over = {}) => ({ projectDir: dir(), skillDir: dir(), env: {}, tmp: dir(), now: 1_000_000, gitHead: () => null, lsRemote: async () => B, ...over });

test('local version: lock commit wins, then git checkout, then unknown', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantos7/a11y', commit: A }));
  assert.deepEqual(localVersion({ projectDir, skillDir: dir(), gitHead: () => B }), { local: A, source: 'jpsantos7/a11y' });
  const p2 = dir();
  assert.equal(localVersion({ projectDir: p2, skillDir: dir(), gitHead: () => B }).local, B);
  assert.equal(localVersion({ projectDir: p2, skillDir: dir(), gitHead: () => null }).local, null);
});

test('local version: finds a renamed entry by skillName; a lock entry without commit falls through', () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantos7/a11y', skillName: 'a11y', commit: A }, 'a11y-kit'));
  assert.equal(localVersion({ projectDir, skillDir: dir(), gitHead: () => null }).local, A);
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantos7/a11y' }));
  assert.equal(localVersion({ projectDir, skillDir: dir(), gitHead: () => B }).local, B);
});

test('repoFromSource handles owner/repo, sourceUrl and full URLs', () => {
  assert.deepEqual(repoFromSource('jpsantos7/a11y'), { url: 'https://github.com/jpsantos7/a11y.git', slug: 'jpsantos7/a11y' });
  assert.deepEqual(repoFromSource('https://github.com/o/r.git'), { url: 'https://github.com/o/r.git', slug: 'o/r' });
  assert.deepEqual(repoFromSource(undefined), { url: DEFAULT_SOURCE, slug: 'jpsantos7/a11y' });
});

test('up to date, newer available (with compare URL), unknown local', async () => {
  const projectDir = dir();
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantos7/a11y', commit: A }));
  assert.match(await updateCheck(base({ projectDir, lsRemote: async () => A })), /up to date/i);
  const out = await updateCheck(base({ projectDir }));
  assert.match(out, /newer kit is available/);
  assert.match(out, /npx skills update a11y/);
  assert.match(out, new RegExp(`github.com/jpsantos7/a11y/compare/${A}...${B}`));
  assert.equal(out.split('\n').length, 1);
  assert.match(await updateCheck(base()), /installed by copy.*npx skills add jpsantos7\/a11y/);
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
  assert.ok(existsSync(join(noKit.tmp, 'update-check.json')));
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
  writeFileSync(join(projectDir, 'skills-lock.json'), lock({ source: 'jpsantos7/a11y', ref: 'real-run', commit: A }));
  assert.deepEqual(localVersion({ projectDir, skillDir: dir() }), { local: A, source: 'jpsantos7/a11y', ref: 'real-run' });
  const asked = [];
  const out = await updateCheck(base({ projectDir, lsRemote: async (url, ref) => { asked.push(ref); return A; } }));
  assert.deepEqual(asked, ['real-run']);
  assert.match(out, /up to date/i);
});
