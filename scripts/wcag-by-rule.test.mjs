// @ts-check
// Every rule of every linter preset the kit configures has a criteria entry (a list, possibly empty): a new plugin rule fails here until it is mapped in wcag-by-rule.mjs.
// Rule lists come from the installed packages (devDependencies), except Angular's: see ANGULAR_TEMPLATE_ACCESSIBILITY.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WCAG_BY_RULE, SVELTE_A11Y_CRITERIA, wcagFor } from './wcag-by-rule.mjs';
import { RENDERED_CONFIG } from './walk/rendered-html.mjs';

const require = createRequire(import.meta.url);
const unmapped = (/** @type {Iterable<string>} */ ids) => [...ids].filter((id) => !Array.isArray(WCAG_BY_RULE[id]));

test('every jsx-a11y rule has an entry (all rules, so also its strict config)', () => {
  const plugin = require('eslint-plugin-jsx-a11y');
  assert.deepEqual(unmapped(Object.keys(plugin.rules).map((r) => `jsx-a11y/${r}`)), []);
  assert.deepEqual(unmapped(Object.keys(plugin.configs.strict.rules)), []);
});

test('every eslint-plugin-vuejs-accessibility rule has an entry', () => {
  const plugin = require('eslint-plugin-vuejs-accessibility');
  assert.deepEqual(unmapped(Object.keys(plugin.rules).map((r) => `vuejs-accessibility/${r}`)), []);
  assert.deepEqual(unmapped(Object.keys(/** @type {any[]} */ (plugin.configs['flat/recommended']).find((c) => c.rules)?.rules ?? {})), []);
});

// angular-eslint cannot be installed next to TypeScript 7 (its peer range), so its preset is copied here from
// `angular-eslint/dist/configs/template-accessibility.js` (22.8.0), plus the accessibility rule that preset leaves out.
// When bumping angular-eslint, compare the list with that file and with the [Accessibility] rows of the template plugin README.
const ANGULAR_TEMPLATE_ACCESSIBILITY = ['alt-text', 'click-events-have-key-events', 'elements-content', 'interactive-supports-focus', 'label-has-associated-control', 'mouse-events-have-key-events', 'no-autofocus', 'no-distracting-elements', 'role-has-required-aria', 'table-scope', 'valid-aria', 'no-positive-tabindex'];
test('every angular-eslint template accessibility rule has an entry', () => {
  assert.deepEqual(unmapped(ANGULAR_TEMPLATE_ACCESSIBILITY.map((r) => `@angular-eslint/template/${r}`)), []);
});

// Only Svelte 5's codes are read from the installed package. The codes that exist only in Svelte 3/4 are a hand-kept list this test doesn't cover.
test('every accessibility warning code of the Svelte compiler has an entry, keyed by code', () => {
  const warnings = readFileSync(join(dirname(require.resolve('svelte/package.json')), 'src/compiler/warnings.js'), 'utf8');
  const codes = [...warnings.matchAll(/^export function (a11y_\w+)/gm)].map((m) => m[1]);
  assert.ok(codes.length > 30, `found only ${codes.length} codes: did the compiler move them?`);
  assert.deepEqual(codes.filter((c) => !Array.isArray(SVELTE_A11Y_CRITERIA[c])), []);
});

test('every html-validate a11y preset rule, heading-level and the rendered config have an entry', async () => {
  const { HtmlValidate } = await import('html-validate');
  const config = await new HtmlValidate({ root: true, extends: ['html-validate:a11y'] }).getConfigFor('x.html');
  assert.deepEqual(unmapped([...config.getRules().keys(), 'heading-level', ...Object.keys(RENDERED_CONFIG.rules)]), []);
});

test('no entry cites 4.1.1 (WCAG 2.2 removed it), and every criterion is written x.y.z', () => {
  const all = [...Object.values(WCAG_BY_RULE), ...Object.values(SVELTE_A11Y_CRITERIA)].flat();
  assert.ok(all.every((c) => /^[1-4]\.\d\.\d+$/.test(c) && c !== '4.1.1'));
});

test('wcagFor: by rule id; svelte/valid-compile by the code at the end of the message; unknown cites none', () => {
  assert.deepEqual(wcagFor('jsx-a11y/alt-text'), ['1.1.1']);
  assert.deepEqual(wcagFor('vuejs-accessibility/tabindex-no-positive'), ['2.4.3']);
  assert.deepEqual(wcagFor('svelte/valid-compile', 'x (a11y_click_events_have_key_events)'), ['2.1.1']);
  assert.deepEqual(wcagFor('svelte/valid-compile', 'x (a11y-click-events-have-key-events)'), ['2.1.1']);
  assert.deepEqual(wcagFor('svelte/valid-compile', 'x (css_unused_selector)'), []);
  assert.deepEqual(wcagFor('some/new-rule'), []);
  for (const id of ['jsx-a11y/no-aria-hidden-on-focusable', 'vuejs-accessibility/no-aria-hidden-on-focusable', 'hidden-focusable']) assert.deepEqual(wcagFor(id), ['4.1.2'], id); // the same problem blocks in every stack
});

test('the maps are frozen', () => {
  assert.ok(Object.isFrozen(WCAG_BY_RULE) && Object.isFrozen(WCAG_BY_RULE['jsx-a11y/alt-text']));
});

test('a rule id or Svelte code named like an Object.prototype member cites nothing', () => {
  assert.deepEqual(wcagFor('constructor'), []);
  assert.deepEqual(wcagFor('toString'), []);
  assert.deepEqual(wcagFor('svelte/valid-compile', 'x (constructor)'), []);
  assert.deepEqual(wcagFor('svelte/valid-compile', 'x (to-string)'), []);
});

test('html-validate no-autoplay cites no criterion (it cannot tell a muted video from one with sound)', () => {
  assert.deepEqual(wcagFor('no-autoplay'), []);
});
