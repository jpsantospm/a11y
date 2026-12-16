import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_SHA, KIT_REPO, kitSource, kitCommand, expandKit } from './kit.mjs';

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
