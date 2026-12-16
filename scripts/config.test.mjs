import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, selectFlows, envNames, lintEnabled } from './config.mjs';

const REAL = 'a'.repeat(40);
const example = () => ({ ...JSON.parse(readFileSync(new URL('../schema/a11y.config.example.json', import.meta.url), 'utf8')), kit: { commit: REAL } });
const dir = mkdtempSync(join(tmpdir(), 'config-'));
let n = 0;
const write = (config) => { const p = join(dir, `c${n++}.json`); writeFileSync(p, typeof config === 'string' ? config : JSON.stringify(config)); return p; };
const failure = (path) => { try { loadConfig(path); } catch (e) { return e; } assert.fail('expected loadConfig to throw'); };

test('a valid config loads with what it sets left alone', () => {
  const c = example();
  const got = loadConfig(write(c));
  assert.deepEqual({ ...got, docs: undefined, gate: undefined }, { ...c, docs: undefined, gate: undefined });
  assert.equal(got.docs.rawOutput, c.docs.rawOutput);
});

test('defaults come from the schema, also when docs and gate are absent', () => {
  const c = example(); delete c.docs; delete c.gate; delete c.widths;
  const got = loadConfig(write(c));
  assert.equal(got.docs.rawOutput, '.a11y/');
  assert.equal(got.docs.snapshots, 'docs/accessibility/snapshots');
  assert.deepEqual(got.widths, [320, 1280]);
  assert.equal(got.gate.knownFailures, 'docs/accessibility/known-failures.json');
});

test('a value in the config wins over the default', () => {
  const c = example(); c.docs = { rawOutput: 'out/' }; c.gate = { knownFailures: 'kf.json' }; c.widths = [400];
  const got = loadConfig(write(c));
  assert.deepEqual([got.docs.rawOutput, got.docs.snapshots, got.gate.knownFailures, got.widths], ['out/', 'docs/accessibility/snapshots', 'kf.json', [400]]);
});

test('broken JSON: one error, unreadable, naming the file', () => {
  const p = write('{ nope');
  const e = failure(p);
  assert.equal(e.unreadable, true);
  assert.equal(e.problems.length, 1);
  assert.match(e.problems[0], new RegExp(`^Cannot read ${p}`));
});

test('a missing file is unreadable too', () => {
  assert.equal(failure(join(dir, 'absent.json')).unreadable, true);
});

test('a schema error is reported', () => {
  const c = example(); c.password = 'x';
  const e = failure(write(c));
  assert.equal(e.unreadable, false);
  assert.ok(e.problems.some((p) => p.includes('password')));
});

test('a semantic error is reported', () => {
  const c = example(); c.flows.push({ ...c.flows[0] });
  assert.ok(failure(write(c)).problems.some((p) => p.includes('duplicate flow id')));
});

test('every problem is collected into one error', () => {
  const c = example(); c.password = 'x'; c.flows[0].priority = 'urgent';
  const e = failure(write(c));
  assert.ok(e.problems.length >= 2);
  for (const p of e.problems) assert.ok(e.message.includes(p));
});

test('stack.lint.command is required for eslint and html-validate, not for none', () => {
  for (const tool of ['eslint', 'html-validate']) {
    const c = example(); c.stack.lint = { tool };
    assert.ok(failure(write(c)).problems.some((p) => p.includes('/stack/lint') && p.includes('command')), tool);
  }
  const ok = example(); ok.stack.lint = { tool: 'none' };
  assert.equal(loadConfig(write(ok)).stack.lint.tool, 'none');
});

test('selectFlows: all, main, ids, and one error for an unknown id', () => {
  const config = { flows: [{ id: 'a', priority: 'main' }, { id: 'b' }, { id: 'c', priority: 'backlog' }] };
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

test('lintEnabled: false for none or unset, true for a tool', () => {
  assert.equal(lintEnabled({ stack: { lint: { tool: 'none' } } }), false);
  assert.equal(lintEnabled({ stack: {} }), false);
  assert.equal(lintEnabled({}), false);
  assert.equal(lintEnabled({ stack: { lint: { tool: 'eslint', command: 'x' } } }), true);
});
