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

test('angular: eslint without the template a11y rules -> recommend angular', () => {
  const { stack, recommend, present } = detectStack(fx('angular'));
  assert.equal(stack.framework, 'angular');
  assert.equal(stack.lint.tool, 'eslint');
  assert.deepEqual(recommend, ['angular']);
  assert.deepEqual(present, []);
});

test('svelte: eslint-plugin-svelte already there', () => {
  const { stack, recommend, present } = detectStack(fx('svelte'));
  assert.equal(stack.framework, 'svelte');
  assert.deepEqual(recommend, []);
  assert.deepEqual(present, ['svelte']);
});

test('php (laravel + pest): php recommended, hints reported', () => {
  const { stack, recommend, php } = detectStack(fx('php-laravel'));
  assert.equal(stack.framework, 'other');
  assert.deepEqual(recommend, ['php']);
  assert.deepEqual(php, { framework: 'laravel', pest: true });
});

test('vue with vuejs-accessibility is present, not recommended', () => {
  const { recommend, present } = detectStack(fx('vue-a11y'));
  assert.deepEqual(recommend, []);
  assert.deepEqual(present, ['vue']);
});

test('react without jsx-a11y recommends react; plain html recommends vanilla', () => {
  assert.deepEqual(detectStack(fx('react-pw-gha')).recommend, ['react']);
  assert.deepEqual(detectStack(fx('plain-html')).recommend, ['vanilla']);
  assert.deepEqual(detectStack(fx('vue-cypress')).recommend, ['vue']);
});

test('html-validate in package.json is detected as the lint tool when eslint is absent', () => {
  const { stack, present } = detectStack(fx('html-validate'));
  assert.equal(stack.lint.tool, 'html-validate');
  assert.deepEqual(present, ['vanilla']);
});
