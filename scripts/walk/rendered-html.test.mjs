// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { RENDERED_CONFIG, AXE_COVERED } from './rendered-html.mjs';
import { checkRenderedHtml } from './rendered-html.mjs';
import { AXE_TAGS } from './checks.mjs';

const require = createRequire(import.meta.url);

test('every overlap entry names a rule html-validate enables and an axe rule the walk runs', async () => {
  const { HtmlValidate } = await import('html-validate');
  const config = await new HtmlValidate({ ...RENDERED_CONFIG, rules: { 'heading-level': 'warn' } }).getConfigFor('x.html');
  const enabled = new Set([...config.getRules()].filter(([, v]) => v[0]).map(([k]) => k));
  const axeRules = new Set(require('axe-core').getRules().filter((/** @type {any} */ r) => r.tags.some((/** @type {string} */ t) => AXE_TAGS.includes(t))).map((/** @type {any} */ r) => r.ruleId));
  assert.ok(Object.keys(AXE_COVERED).length > 0);
  for (const [rule, { axe, reason }] of Object.entries(AXE_COVERED)) {
    assert.ok(enabled.has(rule), `${rule} is not enabled by the preset`);
    assert.ok(axeRules.has(axe), `${axe} does not run with ${AXE_TAGS}`);
    assert.ok(reason.length > 0);
  }
  assert.ok(Object.isFrozen(AXE_COVERED));
});

test('rules axe covers are off in the rendered-html check', () => {
  for (const rule of Object.keys(AXE_COVERED)) assert.equal(/** @type {Record<string, string>} */ (RENDERED_CONFIG.rules)[rule], 'off');
});

test('an invalid autocomplete value gives no html-validate finding (axe reports it)', async () => {
  const html = '<!doctype html><html lang="en"><head><title>t</title></head><body><label>Name <input autocomplete="nope"></label></body></html>';
  const out = await checkRenderedHtml(html, { flow: 'f', checkpoint: 'c', width: 1280, url: 'http://x/' });
  assert.deepEqual(out.filter((f) => f.rule === 'valid-autocomplete'), []);
});
