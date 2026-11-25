import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { detectStack } from './detect-stack.mjs';

const fx = (n) => fileURLToPath(new URL(`./__fixtures__/${n}`, import.meta.url));

test('react + playwright + eslint + github actions', () => {
  const { stack, unknown } = detectStack(fx('react-pw-gha'));
  assert.equal(stack.framework, 'react');
  assert.deepEqual(stack.e2e, { runner: 'playwright', config: 'playwright.config.ts' });
  assert.deepEqual(stack.lint, { tool: 'eslint', config: 'eslint.config.js' });
  assert.equal(stack.ci, 'github-actions');
  assert.equal(stack.app.start, 'npm run dev');
  assert.deepEqual(unknown, ['app.baseUrl']);
});

test('vue + cypress + gitlab, no lint', () => {
  const { stack, unknown } = detectStack(fx('vue-cypress'));
  assert.equal(stack.framework, 'vue');
  assert.equal(stack.e2e.runner, 'cypress');
  assert.equal(stack.e2e.config, 'cypress.config.js');
  assert.deepEqual(stack.lint, { tool: 'none' });
  assert.equal(stack.ci, 'gitlab');
  assert.equal(stack.app.start, 'npm run serve');
  assert.ok(unknown.includes('app.baseUrl'));
});

test('plain html with nothing detected', () => {
  const { stack, unknown } = detectStack(fx('plain-html'));
  assert.equal(stack.framework, 'html');
  assert.deepEqual(stack.e2e, { runner: 'none' });
  assert.equal(stack.ci, 'none');
  assert.equal(stack.app, undefined);
  assert.deepEqual(unknown.sort(), ['app.baseUrl', 'app.start']);
});

test('missing dir has framework unknown', () => {
  const { unknown } = detectStack(fx('nope'));
  assert.ok(unknown.includes('framework'));
});
