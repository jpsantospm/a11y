import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGate, GATE_SOURCES } from './gate.mjs';

const f = (id, severity = 'required', source = 'axe', flow = 'sign-in') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity, source });
const walkOf = (findings, flow = 'sign-in') => async () => [{ flow, findings, checkpoints: ['cp'] }];
const entry = (id, flow = 'sign-in') => ({ id, flow, checkpoint: 'cp', rule: 'r', target: id, severity: 'required', reason: 'x', addedOn: '2026-11-25', ticket: '' });

test('clean run exits 0', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [] });
  assert.equal(r.code, 0);
});

test('new required finding exits 1 and is named', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [] });
  assert.equal(r.code, 1);
  assert.match(r.output, /New/);
});

test('stale entry exits 1', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [entry('old')] });
  assert.equal(r.code, 1);
  assert.match(r.output, /stale/i);
});

test('accepted finding exits 0', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('a')] });
  assert.equal(r.code, 0);
});

test('optional finding does not fail', async () => {
  assert.equal((await runGate({ walk: walkOf([f('a', 'optional')]), knownFailures: [] })).code, 0);
});

test('heuristic sources stay out of the gate', async () => {
  assert.ok(!GATE_SOURCES.includes('contrast'));
  const r = await runGate({ walk: walkOf([f('a', 'required', 'contrast')]), knownFailures: [] });
  assert.equal(r.code, 0);
});

test('walk that throws exits 2', async () => {
  const r = await runGate({ walk: async () => { throw new Error('boom'); }, knownFailures: [] });
  assert.equal(r.code, 2);
  assert.match(r.output, /boom/);
});

test('walk with no checkpoints exits 2', async () => {
  const r = await runGate({ walk: async () => [{ flow: 'sign-in', findings: [], checkpoints: [] }], knownFailures: [] });
  assert.equal(r.code, 2);
});

test('lint requested but invalid exits 2', async () => {
  const r = await runGate({ walk: walkOf([]), lint: () => { throw new Error('no report'); }, knownFailures: [] });
  assert.equal(r.code, 2);
});

test('lint findings fail the gate', async () => {
  const r = await runGate({ walk: walkOf([]), lint: () => [f('l', 'required', 'lint', 'static')], knownFailures: [] });
  assert.equal(r.code, 1);
});

test('stale check only covers flows that were walked', async () => {
  const r = await runGate({ walk: walkOf([]), knownFailures: [entry('x', 'other-flow')] });
  assert.equal(r.code, 0);
});

test('seed writes the file and exits 0', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [], seed: { file, reason: 'legacy', ticket: 'T', today: '2026-11-25' } });
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(readFileSync(file, 'utf8'))[0].id, 'a');
});

test('lint-only gate needs no walk', async () => {
  const r = await runGate({ lint: () => [f('l', 'required', 'lint', 'static')], knownFailures: [] });
  assert.equal(r.code, 1);
  assert.equal((await runGate({ lint: () => [], knownFailures: [entry('x', 'sign-in')] })).code, 0);
  assert.equal((await runGate({ knownFailures: [] })).code, 2);
});

test('seed refuses to overwrite a non-empty known-failures file unless forced', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gate-')), 'kf.json');
  const opts = { file, reason: 'legacy', ticket: 'T', today: '2026-11-25' };
  const refused = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('old')], seed: opts });
  assert.equal(refused.code, 2);
  assert.match(refused.output, /--force/);
  const forced = await runGate({ walk: walkOf([f('a')]), knownFailures: [entry('old')], seed: { ...opts, force: true } });
  assert.equal(forced.code, 0);
});

test('the result carries the findings for the CI artifact', async () => {
  const r = await runGate({ walk: walkOf([f('a')]), knownFailures: [] });
  assert.equal(r.findings.length, 1);
});
