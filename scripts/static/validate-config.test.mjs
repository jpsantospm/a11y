import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateConfig } from './validate-config.mjs';

const exampleUrl = new URL('../../schema/a11y.config.example.json', import.meta.url);
const example = () => JSON.parse(readFileSync(exampleUrl, 'utf8'));
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected "${text}" in:\n${errors.join('\n')}`);

test('the example config is valid', () => {
  assert.deepEqual(validateConfig(example()), []);
});

test('missing required field is reported', () => {
  const c = example(); delete c.markets;
  has(validateConfig(c), 'markets');
});

test('unknown field is rejected', () => {
  const c = example(); c.password = 'x';
  has(validateConfig(c), 'password');
});

test('bad enum is rejected', () => {
  const c = example(); c.flows[0].priority = 'urgent';
  has(validateConfig(c), '/flows/0/priority');
});

test('a step with an unknown action is rejected', () => {
  const c = example(); c.flows[0].steps.push({ hover: { text: 'x' } });
  assert.ok(validateConfig(c).length > 0);
});

test('fill needs value or valueEnv, not both', () => {
  const c = example();
  c.flows[0].steps[2] = { fill: { label: 'Email' } };
  assert.ok(validateConfig(c).length > 0);
  c.flows[0].steps[2] = { fill: { label: 'Email' }, value: 'a', valueEnv: 'A11Y_USER' };
  assert.ok(validateConfig(c).length > 0);
});

test('env names must look like env names (no secrets inline)', () => {
  const c = example(); c.flows[0].steps[3].valueEnv = 'hunter2 secret';
  has(validateConfig(c), 'valueEnv');
});

test('duplicate flow ids are reported', () => {
  const c = example(); c.flows[1].id = c.flows[0].id;
  has(validateConfig(c), 'duplicate flow id');
});

test('a flow without a scan is reported', () => {
  const c = example(); c.flows[1].steps = c.flows[1].steps.filter((s) => !('scan' in s));
  has(validateConfig(c), 'no scan');
});

test('target below the EU minimum is reported', () => {
  const c = example(); c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'working floor for market EU');
  c.target = { wcag: '2.1', level: 'A' };
  has(validateConfig(c), 'working floor for market EU');
});

test('WCAG 2.1 AA meets the EU minimum', () => {
  const c = example(); c.target = { wcag: '2.1', level: 'AA' };
  assert.deepEqual(validateConfig(c), []);
});

test('CLI exits 1 with readable errors on a bad file, 0 on the example', () => {
  const script = fileURLToPath(new URL('./validate-config.mjs', import.meta.url));
  const ok = spawnSync('node', [script, fileURLToPath(exampleUrl)], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  const bad = spawnSync('node', [script, fileURLToPath(new URL('./validate-config.test.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Cannot read/);
});

const light = () => JSON.parse(readFileSync(new URL('../../schema/a11y.config.light.example.json', import.meta.url), 'utf8'));

test('the Light example is valid and needs no markets, flows or stack.app', () => {
  assert.deepEqual(validateConfig(light()), []);
});

test('Full needs markets, flows and stack.app; Middle needs flows and stack.app but not markets', () => {
  const c = example(); delete c.markets;
  has(validateConfig(c), 'markets');
  const m = example(); m.triage = { ...m.triage, audience: ['business'], track: 'middle' }; delete m.markets;
  assert.deepEqual(validateConfig(m), []);
  delete m.flows;
  has(validateConfig(m), 'flows');
  const l = example(); l.triage = { ...l.triage, audience: ['staff'], track: 'full' }; delete l.stack.app;
  has(validateConfig(l), 'app');
});

test('removed fields are rejected: pr, flows[].auth, triage.euConsumers', () => {
  const a = example(); a.pr = { maxLines: 600 }; has(validateConfig(a), 'pr');
  const b = example(); b.flows[0].auth = { userEnv: 'A', passwordEnv: 'B' }; has(validateConfig(b), 'auth');
  const c = example(); c.triage.euConsumers = true; has(validateConfig(c), 'euConsumers');
});

test('HU counts as an EU member', () => {
  const c = example(); c.markets = ['HU']; c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'market HU');
});

test('the floor message is not worded as legal', () => {
  const c = example(); c.target = { wcag: '2.0', level: 'AA' };
  const msg = validateConfig(c).join('\n');
  assert.match(msg, /working floor: WCAG 2\.1 AA|working floor for market EU: WCAG 2\.1 AA/);
  assert.match(msg, /EN 301 549 v3\.2\.1/);
  assert.doesNotMatch(msg, /legal|requires/i);
});

test('EU member codes imply the EU minimum', () => {
  const c = example(); c.markets = ['PT']; c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'market PT');
});

test('the track may be stronger than the triage says', () => {
  const s = example(); s.triage = { ...s.triage, audience: ['staff'], track: 'full' };
  assert.deepEqual(validateConfig(s), []);
});

test('a weaker track needs triage.override with who and why', () => {
  const c = light(); c.triage = { ...c.triage, audience: ['public'], track: 'light' };
  has(validateConfig(c), 'triage.override');
  c.triage.override = { track: 'light', by: 'Ana', reason: 'Pilot with 5 users, public launch is next year', on: '2026-11-25' };
  assert.deepEqual(validateConfig(c), []);
});

test('a public body can never override to a weaker track', () => {
  const c = light(); c.triage = { ...c.triage, operator: 'public-body', track: 'light',
    override: { track: 'light', by: 'Ana', reason: 'x', on: '2026-11-25' } };
  has(validateConfig(c), 'public body');
});

test('flows[].after must name an existing flow', () => {
  const c = example(); c.flows[1].after = 'nope';
  has(validateConfig(c), '/flows/1/after');
});

test('flows[].after cycles are reported', () => {
  const c = example(); c.flows[0].after = 'update-profile'; c.flows[1].after = 'sign-in';
  has(validateConfig(c), 'cycle');
  const d = example(); d.flows[0].after = 'sign-in';
  has(validateConfig(d), 'cycle');
});

test('widths on flows and steps, stack.lint tools', () => {
  const c = example(); c.flows[0].widths = [1280]; c.flows[0].steps[1].widths = [320];
  assert.deepEqual(validateConfig(c), []);
  c.stack.lint.tool = 'html-validate';
  assert.deepEqual(validateConfig(c), []);
  c.stack.lint.tool = 'stylelint';
  assert.ok(validateConfig(c).length > 0);
});

test('locator nth is accepted', () => {
  const c = example(); c.flows[0].steps[4] = { click: { role: 'button', name: 'Sign in', nth: 0 } };
  assert.deepEqual(validateConfig(c), []);
});
