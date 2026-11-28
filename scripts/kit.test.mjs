import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL_SHA, kitCommand, expandKit } from './kit.mjs';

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
