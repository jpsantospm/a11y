import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FULL_SHA, KIT_SOURCE, KIT_REPO, DEFAULT_SOURCE, repoFromSource, resolveSource, resolveKitSource, sameRepo, SOURCE_FROM, kitPin, kitSource, kitCommand, expandKit } from './kit.mjs';

const sha = 'a'.repeat(40);

test('FULL_SHA accepts only a full lower-case sha', () => {
  assert.ok(FULL_SHA.test(sha));
  assert.ok(!FULL_SHA.test('A'.repeat(40)));
  assert.ok(!FULL_SHA.test('abc1234'));
});

test('expandKit replaces every <a11y> with the pinned command', () => {
  assert.equal(kitCommand(sha), `npx -y github:premium-minds/a11y#${sha} a11y`);
  assert.equal(expandKit('<a11y> html-validate x && <a11y> y', sha), `${kitCommand(sha)} html-validate x && ${kitCommand(sha)} y`);
  assert.equal(expandKit('npx eslint .', sha), 'npx eslint .');
  assert.equal(expandKit(undefined, sha), '');
});

test('the source defaults to the mirror and is a parameter', () => {
  assert.equal(kitSource({ kit: { commit: sha } }), 'github:premium-minds/a11y');
  assert.equal(kitSource(undefined), KIT_REPO);
  const src = 'git+ssh://git@git.example.com/team/a11y.git';
  assert.equal(kitSource({ kit: { source: src } }), src);
  assert.equal(kitCommand(sha, src), `npx -y ${src}#${sha} a11y`);
  assert.equal(kitCommand(undefined, src), `npx -y ${src} a11y`);
  assert.equal(expandKit('<a11y> x', sha, src), `npx -y ${src}#${sha} a11y x`);
});

test('the schema pattern for kit.source is KIT_SOURCE', () => {
  const schema = JSON.parse(readFileSync(new URL('../schema/a11y.config.schema.json', import.meta.url), 'utf8'));
  assert.equal(new RegExp(schema.properties.kit.properties.source.pattern).source, KIT_SOURCE.source);
  assert.ok(KIT_SOURCE.test(KIT_REPO));
  for (const bad of ['--upload-pack=x', 'ext::sh -c id', 'git+ssh://-oProxyCommand=x@host/p.git', 'git+ssh://git@-host/p.git', 'git+https://-host/p.git', 'git+https://host/../p.git'])
    assert.ok(!KIT_SOURCE.test(bad), bad);
});

test('repoFromSource handles owner/repo, github:, git+ and full URLs; other hosts have no compare slug', () => {
  assert.deepEqual(repoFromSource('premium-minds/a11y'), { url: 'https://github.com/premium-minds/a11y.git', slug: 'premium-minds/a11y' });
  assert.deepEqual(repoFromSource('https://github.com/o/r.git'), { url: 'https://github.com/o/r.git', slug: 'o/r' });
  assert.deepEqual(repoFromSource(undefined), { url: DEFAULT_SOURCE, slug: 'premium-minds/a11y' });
  assert.deepEqual(repoFromSource('github:someone/a11y'), { url: 'https://github.com/someone/a11y.git', slug: 'someone/a11y' });
  assert.deepEqual(repoFromSource('git+ssh://git@git.example.com/team/a11y.git'), { url: 'ssh://git@git.example.com/team/a11y.git', slug: null });
  assert.deepEqual(repoFromSource('git+https://git.example.com/team/a11y.git'), { url: 'https://git.example.com/team/a11y.git', slug: null });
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

test('resolveSource: a valid source is kept; empty or invalid falls back to the mirror with a note per origin', () => {
  assert.deepEqual(resolveSource('someone/a11y', 'lock'), { url: 'https://github.com/someone/a11y.git', slug: 'someone/a11y', source: 'someone/a11y', note: '' });
  const mirror = { url: DEFAULT_SOURCE, slug: 'premium-minds/a11y', source: null };
  assert.deepEqual(resolveSource(null, 'config'), { ...mirror, note: '' });
  assert.deepEqual(resolveSource('', 'lock'), { ...mirror, note: '' });
  assert.deepEqual(resolveSource('ext::sh -c id', 'config'), { ...mirror, note: ' kit.source is not a valid source; using the default.' });
  assert.equal(resolveSource('null', 'config').note, SOURCE_FROM.config);
  assert.throws(() => resolveSource('x/y', 'other'), /unknown origin/);
  assert.deepEqual(resolveSource('ext::sh -c id', 'lock'), { ...mirror, note: " The source in the skill's lock entry is not a valid source; using the default." });
});

test('resolveSource: a config accepts only the kit.source forms; lock-only forms are valid for the lock alone', () => {
  const mirror = { url: DEFAULT_SOURCE, slug: 'premium-minds/a11y', source: null };
  for (const lockOnly of ['someone/a11y', 'https://git.example.com/team/a11y.git', 'u@git.example.com:team/a11y.git']) {
    assert.deepEqual(resolveSource(lockOnly, 'config'), { ...mirror, note: SOURCE_FROM.config }, lockOnly);
    assert.equal(resolveSource(lockOnly, 'lock').note, '', lockOnly);
  }
  for (const ok of ['github:someone/a11y', 'git+ssh://u@git.example.com/team/a11y.git', 'git+https://git.example.com/team/a11y.git'])
    assert.equal(resolveSource(ok, 'config').note, '', ok);
  assert.equal(Object.isFrozen(SOURCE_FROM), true);
});

test('resolveKitSource: the config source, else the lock\'s, else the mirror; a lock ref only goes with the lock\'s own valid source', () => {
  const lock = { source: 'someone/a11y', ref: 'br' };
  assert.deepEqual(resolveKitSource(null, lock), { url: 'https://github.com/someone/a11y.git', slug: 'someone/a11y', source: 'someone/a11y', note: '', ref: 'br' });
  assert.equal(resolveKitSource('github:other/a11y', lock).ref, undefined);
  assert.equal(resolveKitSource('', lock).ref, undefined);
  assert.equal(resolveKitSource(null, { source: 'ext::sh -c id', ref: 'br' }).ref, undefined);
  assert.equal(resolveKitSource(null, { source: undefined, ref: 'br' }).ref, undefined);
  assert.equal(resolveKitSource(null, lock).url, 'https://github.com/someone/a11y.git');
});

test('kitPin reads kit.commit and kit.source; null per missing field, broken or missing file', () => {
  const d = mkdtempSync(join(tmpdir(), 'a11y-kitpin-'));
  assert.deepEqual(kitPin(d), { commit: null, source: null });
  writeFileSync(join(d, 'a11y.config.json'), '{ broken');
  assert.deepEqual(kitPin(d), { commit: null, source: null });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: sha, source: 'github:o/r' } }));
  assert.deepEqual(kitPin(d), { commit: sha, source: 'github:o/r' });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: 'short', source: 5 } }));
  assert.deepEqual(kitPin(d), { commit: null, source: '5' });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ kit: { commit: sha.toUpperCase() } }));
  assert.deepEqual(kitPin(d), { commit: null, source: null });
  writeFileSync(join(d, 'a11y.config.json'), JSON.stringify({ project: {} }));
  assert.deepEqual(kitPin(d), { commit: null, source: null });
});

test('the mirror slug is written only in kit.mjs', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (['__fixtures__', 'node_modules'].includes(e.name) ? [] : walk(join(d, e.name))) : [join(d, e.name)]));
  const files = ['scripts', 'bin'].flatMap((d) => walk(join(root, d))).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'));
  assert.ok(files.length > 10);
  const naming = (/** @type {string} */ slug) => files.filter((f) => readFileSync(f, 'utf8').includes(slug)).map((f) => relative(root, f));
  assert.deepEqual(naming('premium-minds/a11y'), ['scripts/kit.mjs']);
});

test('no file the kit ships or runs names the address from before the move', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(join(d, e.name))) : [join(d, e.name)]));
  const files = ['skills', 'schema', 'scripts', 'bin'].flatMap((d) => walk(join(root, d))).filter((f) => !f.endsWith('.test.mjs'));
  assert.ok(files.some((f) => f.endsWith('SKILL.md')) && files.some((f) => f.endsWith('.schema.json')));
  assert.deepEqual(files.filter((f) => readFileSync(f, 'utf8').includes('jpsantospm/a11y')).map((f) => relative(root, f)), []);
});

test('sameRepo: one repo in any accepted form; invalid or empty is never the same', () => {
  assert.equal(sameRepo('premium-minds/a11y', 'https://github.com/premium-minds/a11y.git'), true);
  assert.equal(sameRepo('github:premium-minds/a11y', 'https://github.com/premium-minds/a11y/'), true);
  assert.equal(sameRepo('someone/a11y', 'premium-minds/a11y'), false);
  assert.equal(sameRepo('ext::sh -c id', 'ext::sh -c id'), false);
  assert.equal(sameRepo('/local/folder', '/local/folder'), false);
  assert.equal(sameRepo(null, 'premium-minds/a11y'), false);
});

test('flow kit record: written as { commit }, read back; a missing record is "commit not recorded", a null one "commit not pinned"', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { writeFlowKit, flowKitText } = await import('./kit.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'a11y-kit-'));
  assert.equal(flowKitText(dir), 'commit not recorded');
  writeFlowKit(dir, 'a'.repeat(40));
  assert.equal(flowKitText(dir), 'a'.repeat(40));
  writeFlowKit(dir, null);
  assert.equal(flowKitText(dir), 'commit not pinned');
});

test('flow kit record: only a full sha is recorded, anything else is null', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { writeFlowKit, flowKitText } = await import('./kit.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'a11y-kit-'));
  for (const bad of ['main', 'abc123', 'A'.repeat(40), '', 'a'.repeat(40) + '\n']) { writeFlowKit(dir, bad); assert.equal(flowKitText(dir), 'commit not pinned', JSON.stringify(bad)); }
});
