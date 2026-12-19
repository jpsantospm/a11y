import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, selectFlows, envNames, lintEnabled, requiredEnv, missingEnv, missingEnvMessage } from './config.mjs';
import { validateConfig } from './static/validate-config.mjs';
import { exampleConfig } from './config.test-helper.mjs';

const dir = mkdtempSync(join(tmpdir(), 'config-'));
let n = 0;
const write = (config) => { const p = join(dir, `c${n++}.json`); writeFileSync(p, typeof config === 'string' ? config : JSON.stringify(config)); return p; };
const failure = (path) => { try { loadConfig(path); } catch (e) { return e; } assert.fail('expected loadConfig to throw'); };

test('a valid config loads with what it sets left alone', () => {
  const c = exampleConfig();
  const got = loadConfig(write(c));
  assert.deepEqual({ ...got, docs: undefined, gate: undefined }, { ...c, docs: undefined, gate: undefined });
  assert.equal(got.docs.rawOutput, c.docs.rawOutput);
});

test('defaults come from the schema, also when docs and gate are absent', () => {
  const c = exampleConfig(); delete c.docs; delete c.gate; delete c.widths;
  const got = loadConfig(write(c));
  assert.equal(got.docs.rawOutput, '.a11y/');
  assert.equal(got.docs.snapshots, 'docs/accessibility/snapshots');
  assert.deepEqual(got.widths, [320, 1280]);
  assert.equal(got.gate.knownFailures, 'docs/accessibility/known-failures.json');
});

test('a value in the config wins over the default', () => {
  const c = exampleConfig(); c.docs = { rawOutput: 'out/' }; c.gate = { knownFailures: 'kf.json' }; c.widths = [400];
  const got = loadConfig(write(c));
  assert.deepEqual([got.docs.rawOutput, got.docs.snapshots, got.gate.knownFailures, got.widths], ['out/', 'docs/accessibility/snapshots', 'kf.json', [400]]);
});

test('broken JSON: one error naming the file', () => {
  const p = write('{ nope');
  const e = failure(p);
  assert.match(e.message, new RegExp(`^Cannot read ${p}`));
  assert.equal(e.problems.length, 1);
  assert.match(e.problems[0], new RegExp(`^Cannot read ${p}`));
});

test('a missing file is reported as unreadable too', () => {
  assert.match(failure(join(dir, 'absent.json')).message, /^Cannot read /);
});

test('a schema error is reported', () => {
  const c = exampleConfig(); c.password = 'x';
  const e = failure(write(c));
  assert.match(e.message, / is not valid:/);
  assert.ok(e.problems.some((p) => p.includes('password')));
});

test('a semantic error is reported', () => {
  const c = exampleConfig(); c.flows.push({ ...c.flows[0] });
  assert.ok(failure(write(c)).problems.some((p) => p.includes('duplicate flow id')));
});

test('every problem is collected into one error', () => {
  const c = exampleConfig(); c.password = 'x'; c.flows[0].priority = 'urgent';
  const e = failure(write(c));
  assert.ok(e.problems.length >= 2);
  for (const p of e.problems) assert.ok(e.message.includes(p));
});

test('stack.lint.command is required for eslint and html-validate, not for none', () => {
  for (const tool of ['eslint', 'html-validate']) {
    const c = exampleConfig(); c.stack.lint = { tool };
    assert.ok(failure(write(c)).problems.some((p) => p.includes('/stack/lint') && p.includes('command')), tool);
  }
  const ok = exampleConfig(); ok.stack.lint = { tool: 'none' };
  assert.equal(loadConfig(write(ok)).stack.lint.tool, 'none');
});

test('selectFlows: all, main, ids, and one error for an unknown id', () => {
  const config = { flows: [{ id: 'a', priority: 'main' }, { id: 'b', priority: 'main' }, { id: 'c', priority: 'backlog' }] };
  assert.deepEqual(selectFlows(config, 'all').map((f) => f.id), ['a', 'b', 'c']);
  assert.deepEqual(selectFlows(config, 'main').map((f) => f.id), ['a', 'b']);
  assert.deepEqual(selectFlows(config, ['c', 'a']).map((f) => f.id), ['c', 'a']);
  assert.throws(() => selectFlows(config, ['a', 'zzz']), /Flow "zzz" is not in the config/);
  assert.throws(() => selectFlows(config, ['zzz'], 'x.json'), /Flow "zzz" is not in x\.json/);
});

test('envNames lists each valueEnv once, sorted', () => {
  const flows = [{ steps: [{ fill: {}, valueEnv: 'B' }, { goto: '/' }] }, { steps: [{ valueEnv: 'A' }, { valueEnv: 'B' }] }];
  assert.deepEqual(envNames(flows), ['A', 'B']);
  assert.deepEqual(envNames([]), []);
});

test('requiredEnv: the flows\' valueEnv, plus secretEnv only when asked; sorted, once; missingEnv lists them all, never values', () => {
  const flows = [{ steps: [{ fill: {}, valueEnv: 'B' }, { valueEnv: 'S' }] }];
  const config = { stack: { app: { secretEnv: ['S', 'A'] } } };
  assert.deepEqual(requiredEnv(config, flows), ['B', 'S']);
  assert.deepEqual(requiredEnv(config, flows, { secrets: true }), ['A', 'B', 'S']);
  assert.deepEqual(requiredEnv({ stack: {} }, undefined, { secrets: true }), []);
  assert.deepEqual(missingEnv(config, flows, { B: 'hunter2', S: '' }, { secrets: true }), ['A', 'S']); // an empty value counts as unset
  assert.deepEqual(missingEnv(config, flows, { B: 'hunter2', S: '' }), ['S']);
  assert.deepEqual(missingEnv(config, flows, { A: '1', B: '2', S: '3' }, { secrets: true }), []);
  assert.equal(missingEnvMessage(['A', 'S']), 'Environment variables not set: A, S');
});

test('lintEnabled: false for none or unset, true for a tool', () => {
  assert.equal(lintEnabled({ stack: { lint: { tool: 'none' } } }), false);
  assert.equal(lintEnabled({ stack: {} }), false);
  assert.equal(lintEnabled({}), false);
  assert.equal(lintEnabled({ stack: { lint: { tool: 'eslint', command: 'x' } } }), true);
});

test('the config is validated without being changed, and loading adds the defaults', () => {
  const c = exampleConfig(); delete c.docs;
  const before = structuredClone(c);
  assert.deepEqual(validateConfig(c), []);
  assert.deepEqual(c, before);
  assert.equal(loadConfig(write(c)).docs.rawOutput, '.a11y/');
});

test('selectFlows: localized runs are selected as any flow, by their id <id>@<locale>', () => {
  const config = { locales: { pt: { pathPrefix: '/pt' } }, flows: [{ id: 'home', priority: 'main', locales: ['pt'], steps: [] }, { id: 'b', priority: 'backlog', steps: [] }] };
  assert.deepEqual(selectFlows(config, 'all').map((f) => f.id), ['home', 'home@pt', 'b']);
  assert.deepEqual(selectFlows(config, 'main').map((f) => f.id), ['home', 'home@pt']);
  assert.deepEqual(selectFlows(config, ['home@pt']).map((f) => f.id), ['home@pt']);
  assert.throws(() => selectFlows(config, ['home@nl']), /Flow "home@nl" is not in the config/);
});

test('selectFlows: a config flow id selects the flow and every locale it lists; <id>@<locale> only that one', () => {
  const config = { locales: { pt: { pathPrefix: '/pt' }, fr: { pathPrefix: '/fr' } }, flows: [{ id: 'home', priority: 'main', locales: ['pt', 'fr'], steps: [] }, { id: 'b', priority: 'backlog', steps: [] }] };
  const ids = (sel) => selectFlows(config, sel).map((f) => f.id);
  assert.deepEqual(ids(['home']), ['home', 'home@pt', 'home@fr']);
  assert.deepEqual(ids(['home@fr']), ['home@fr']);
  assert.deepEqual(ids(['b']), ['b']);
  assert.deepEqual(ids(['home', 'home@pt']), ['home', 'home@pt', 'home@fr']);
  assert.deepEqual(ids(['home@pt', 'home']), ['home@pt', 'home', 'home@fr']);
  assert.deepEqual(ids(['b', 'home@fr']), ['b', 'home@fr']);
  assert.throws(() => selectFlows(config, ['home', 'zzz']), /Flow "zzz" is not in the config/);
});

test('docs.findingsFiles defaults to false after load; tracker stays absent', () => {
  const c = exampleConfig(); delete c.docs; delete c.tracker;
  const got = loadConfig(write(c));
  assert.equal(got.docs.findingsFiles, false);
  assert.equal(got.tracker, undefined);
  const d = exampleConfig(); d.docs = { findingsFiles: true };
  assert.equal(loadConfig(write(d)).docs.findingsFiles, true);
});
