import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, seed } from './ratchet.mjs';

const f = (id, severity = 'required', extra = {}) => ({ id, flow: 'sign-in', checkpoint: 'login form', rule: 'color-contrast', target: `t-${id}`, severity, ...extra });
const k = (id) => ({ id, flow: 'sign-in', checkpoint: 'login form', rule: 'color-contrast', target: `t-${id}`, severity: 'required', reason: 'r', addedOn: '2026-11-25', ticket: 'A11Y-1' });

test('only a new required finding fails; recommended does not', () => {
  const r = compare([f('a'), f('b', 'recommended')], []);
  assert.deepEqual(r.newFailures.map((x) => x.id), ['a']);
  assert.deepEqual(r.ignored.map((x) => x.id), ['b']);
});

test('known findings are accepted, not new', () => {
  const r = compare([f('a')], [k('a')]);
  assert.equal(r.newFailures.length, 0);
  assert.deepEqual(r.accepted.map((x) => x.id), ['a']);
  assert.equal(r.stale.length, 0);
});

test('entries no longer found are stale', () => {
  const r = compare([], [k('gone')]);
  assert.deepEqual(r.stale.map((x) => x.id), ['gone']);
});

test('recommended, optional and needs-human are ignored and never fail', () => {
  const r = compare([f('a', 'optional'), f('b', 'needs-human'), f('c', 'recommended')], []);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.ignored.length, 3);
});

test('an entry whose finding is now only optional is stale', () => {
  const r = compare([f('a', 'optional')], [k('a')]);
  assert.deepEqual(r.stale.map((x) => x.id), ['a']);
});

test('duplicate finding ids count once', () => {
  assert.equal(compare([f('a'), f('a')], []).newFailures.length, 1);
});

test('seed writes entries for required only', () => {
  const out = seed([f('a'), f('b', 'recommended'), f('c', 'optional'), f('a')], { reason: 'legacy', ticket: 'A11Y-9', today: '2026-11-25' });
  assert.deepEqual(out.map((x) => x.id), ['a']);
  assert.deepEqual(Object.keys(out[0]), ['id', 'flow', 'checkpoint', 'rule', 'target', 'severity', 'reason', 'addedOn', 'ticket']);
  assert.equal(out[0].reason, 'legacy');
  assert.equal(out[0].addedOn, '2026-11-25');
  assert.equal(out[0].ticket, 'A11Y-9');
});

test('seeded file passes the next compare', () => {
  const fs = [f('a'), f('b', 'required'), f('c', 'recommended')];
  const r = compare(fs, seed(fs, { reason: 'x', ticket: '', today: '2026-11-25' }));
  assert.equal(r.newFailures.length + r.stale.length, 0);
});
