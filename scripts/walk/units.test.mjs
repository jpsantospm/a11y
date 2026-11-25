import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from './fingerprint.mjs';
import { locatorSpec, describeStep, runStep } from './steps.mjs';
import { severityFromAxe, wcagFromTags, visualOrderJumps } from './checks.mjs';
import { summarize, dedupe, countBySeverity } from './run.mjs';

test('fingerprint is stable and sensitive to every part', () => {
  const a = { flow: 'f', checkpoint: 'c', rule: 'r', target: 't' };
  assert.equal(fingerprint(a), fingerprint({ ...a }));
  assert.match(fingerprint(a), /^[0-9a-f]{40}$/);
  for (const k of Object.keys(a)) assert.notEqual(fingerprint(a), fingerprint({ ...a, [k]: 'x' }));
});

test('locatorSpec maps config targets to Playwright locators', () => {
  assert.deepEqual(locatorSpec({ role: 'button', name: 'Save' }), { method: 'getByRole', args: ['button', { name: 'Save' }] });
  assert.deepEqual(locatorSpec({ role: 'heading', level: 1 }), { method: 'getByRole', args: ['heading', { level: 1 }] });
  assert.deepEqual(locatorSpec({ role: 'main' }), { method: 'getByRole', args: ['main'] });
  assert.deepEqual(locatorSpec({ label: 'Email' }), { method: 'getByLabel', args: ['Email'] });
  assert.deepEqual(locatorSpec({ text: 'Hi' }), { method: 'getByText', args: ['Hi'] });
  assert.deepEqual(locatorSpec({ testId: 'x' }), { method: 'getByTestId', args: ['x'] });
  assert.deepEqual(locatorSpec({ css: '.a' }), { method: 'locator', args: ['.a'] });
  assert.throws(() => locatorSpec({}), /needs one of/);
  assert.throws(() => locatorSpec(null));
});

test('describeStep names the action and never shows a secret', () => {
  assert.equal(describeStep({ goto: '/login' }).action, 'goto');
  assert.equal(describeStep({ scan: 'home', dialog: true }).action, 'scan');
  const d = describeStep({ fill: { label: 'Password' }, valueEnv: 'A11Y_PASSWORD' });
  assert.match(d.text, /\$A11Y_PASSWORD/);
  assert.throws(() => describeStep({ nope: 1 }), /Unknown step/);
});

test('fill with a missing env var names the variable, not a value', async () => {
  const page = { getByLabel: () => ({ first: () => ({ fill: async () => { throw new Error('should not fill'); } }) }) };
  await assert.rejects(runStep(page, { fill: { label: 'P' }, valueEnv: 'A11Y_MISSING' }, { env: {} }), /A11Y_MISSING is not set/);
  let filled;
  const page2 = { getByLabel: () => ({ first: () => ({ fill: async (v) => { filled = v; } }) }) };
  await runStep(page2, { fill: { label: 'P' }, valueEnv: 'S' }, { env: { S: 'secret' } });
  assert.equal(filled, 'secret');
});

test('severity follows the target', () => {
  const t21 = { wcag: '2.1', level: 'AA' };
  assert.equal(severityFromAxe({ tags: ['wcag22aa'] }, { target: t21 }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag21aa'] }, { target: t21 }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag21aa'] }, { target: { wcag: '2.0', level: 'AA' } }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aa'] }, { target: { wcag: '2.2', level: 'A' } }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2a'] }, { target: { wcag: '2.2', level: 'A' } }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa'] }, { target: { wcag: '2.2', level: 'AA' } }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa'] }), 'required'); // default 2.2 AA
});

test('severity from axe tags and result kind', () => {
  assert.equal(severityFromAxe({ tags: ['wcag2aa', 'wcag143'] }), 'required');
  assert.equal(severityFromAxe({ tags: ['wcag22aa'] }), 'required');
  assert.equal(severityFromAxe({ tags: ['best-practice'] }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aaa'] }), 'recommended');
  assert.equal(severityFromAxe({ tags: ['wcag2aa'] }, { incomplete: true }), 'needs-human');
  assert.deepEqual(wcagFromTags(['wcag2aa', 'wcag143', 'wcag1410', 'wcag2411', 'cat.color']), ['1.4.3', '1.4.10', '2.4.11']);
});

test('visualOrderJumps flags stops that go back up the page', () => {
  const s = (top) => ({ el: 'a', top });
  assert.equal(visualOrderJumps([s(10), s(100), s(200)]).length, 0);
  assert.equal(visualOrderJumps([s(10), s(300), s(100)]).length, 1);
  assert.equal(visualOrderJumps([s(100), s(80)]).length, 0); // within tolerance
});

test('summary counts by severity, lists top items and what was not checked', () => {
  const fs = [
    { id: '1', severity: 'optional', rule: 'a', checkpoint: 'c', width: 320, message: 'm', target: 't', wcag: [] },
    { id: '2', severity: 'required', rule: 'b', checkpoint: 'c', width: 320, message: 'm', target: 't', wcag: ['1.4.3'] },
  ];
  assert.deepEqual(countBySeverity(fs), { required: 1, recommended: 0, optional: 1, 'needs-human': 0 });
  const md = summarize(fs, { flow: 'f', date: '2026-01-01', widths: [320], checkpoints: ['c'], skipped: ['zoom'], evidence: 'mock-data' });
  assert.match(md, /- required: 1/);
  assert.ok(md.indexOf('**required**') < md.indexOf('**optional**'));
  assert.match(md, /NOT checked/);
  assert.match(md, /recheck on real data/);
  assert.equal(dedupe([fs[0], { ...fs[0], width: 1280 }]).length, 1);
});
