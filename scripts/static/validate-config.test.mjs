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
  const c = example(); c.flows[0].auth.passwordEnv = 'hunter2 secret';
  has(validateConfig(c), 'passwordEnv');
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
  has(validateConfig(c), 'below what market EU requires');
  c.target = { wcag: '2.1', level: 'A' };
  has(validateConfig(c), 'below what market EU requires');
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
  const l = example(); l.triage = { ...l.triage, audience: ['staff'], euConsumers: false, track: 'full' }; delete l.stack.app;
  has(validateConfig(l), 'app');
});

test('the pr block is optional', () => {
  assert.equal(example().pr, undefined);
  const c = example(); c.pr = { maxLines: 600 };
  assert.deepEqual(validateConfig(c), []);
});

test('EU member codes imply the EU minimum', () => {
  const c = example(); c.markets = ['PT']; c.target = { wcag: '2.0', level: 'AA' };
  has(validateConfig(c), 'market PT requires');
});

test('the track may be stronger than the triage says, never weaker', () => {
  const c = light(); c.triage = { ...c.triage, audience: ['public'], track: 'light' };
  has(validateConfig(c), 'weaker');
  const s = example(); s.triage = { ...s.triage, audience: ['staff'], euConsumers: false, track: 'full' };
  assert.deepEqual(validateConfig(s), []);
});

test('locator nth is accepted', () => {
  const c = example(); c.flows[0].steps[4] = { click: { role: 'button', name: 'Sign in', nth: 0 } };
  assert.deepEqual(validateConfig(c), []);
});
