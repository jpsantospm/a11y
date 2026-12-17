import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FULL_SHA, KIT_SOURCE, KIT_REPO, DEFAULT_SOURCE, repoFromSource, resolveSource, SOURCE_FROM, kitPin, kitSource, kitCommand, expandKit } from './kit.mjs';

const sha = 'a'.repeat(40);

test('FULL_SHA accepts only a full lower-case sha', () => {
  assert.ok(FULL_SHA.test(sha));
  assert.ok(!FULL_SHA.test('A'.repeat(40)));
  assert.ok(!FULL_SHA.test('abc1234'));
});

test('expandKit replaces every <a11y> with the pinned command', () => {
  assert.equal(kitCommand(sha), `npx -y github:jpsantospm/a11y#${sha} a11y`);
  assert.equal(expandKit('<a11y> html-validate x && <a11y> y', sha), `${kitCommand(sha)} html-validate x && ${kitCommand(sha)} y`);
  assert.equal(expandKit('npx eslint .', sha), 'npx eslint .');
  assert.equal(expandKit(undefined, sha), '');
});

test('the source defaults to the mirror and is a parameter', () => {
  assert.equal(kitSource({ kit: { commit: sha } }), 'github:jpsantospm/a11y');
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
  assert.deepEqual(repoFromSource('jpsantospm/a11y'), { url: 'https://github.com/jpsantospm/a11y.git', slug: 'jpsantospm/a11y' });
  assert.deepEqual(repoFromSource('https://github.com/o/r.git'), { url: 'https://github.com/o/r.git', slug: 'o/r' });
  assert.deepEqual(repoFromSource(undefined), { url: DEFAULT_SOURCE, slug: 'jpsantospm/a11y' });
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
  const mirror = { url: DEFAULT_SOURCE, slug: 'jpsantospm/a11y', source: null };
  assert.deepEqual(resolveSource(null, 'config'), { ...mirror, note: '' });
  assert.deepEqual(resolveSource('', 'lock'), { ...mirror, note: '' });
  assert.deepEqual(resolveSource('ext::sh -c id', 'config'), { ...mirror, note: ' kit.source is not a valid source; using the default.' });
  assert.equal(resolveSource('null', 'config').note, SOURCE_FROM.config);
  assert.throws(() => resolveSource('x/y', 'other'), /unknown origin/);
  assert.deepEqual(resolveSource('ext::sh -c id', 'lock'), { ...mirror, note: " The skill's source in skills-lock.json is not a valid source; using the default." });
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
  assert.deepEqual(files.filter((f) => readFileSync(f, 'utf8').includes('jpsantospm/a11y')).map((f) => relative(root, f)), ['scripts/kit.mjs']);
});
