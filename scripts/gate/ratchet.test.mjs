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

import { confirm, flowsToConfirm } from './ratchet.mjs';

test('flowsToConfirm lists the flows of new and stale entries, once each, never static', () => {
  const first = compare([f('a'), f('b', 'required', { flow: 'cart' })], [k('gone'), { ...k('old'), flow: 'static' }]);
  assert.deepEqual(flowsToConfirm(first).sort(), ['cart', 'sign-in']);
  assert.deepEqual(flowsToConfirm(compare([], [])), []);
});

test('confirm: an entry still new or stale in the second walk counts; the rest is unstable', () => {
  const known = [k('gone'), k('flaky-stale')];
  const first = compare([f('a'), f('flaky-new')], known);
  const second = compare([f('a'), f('flaky-stale'), f('appeared')], known);
  const r = confirm(first, second);
  assert.deepEqual(r.newFailures.map((x) => x.id), ['a']);
  assert.deepEqual(r.stale.map((x) => x.id), ['gone']);
  assert.deepEqual(r.unstable.map((u) => [u.kind, u.entry.id]).sort(), [['new', 'appeared'], ['new', 'flaky-new'], ['stale', 'flaky-stale']]);
});

test('confirm: identical walks leave nothing unstable', () => {
  const c = compare([f('a')], [k('gone')]);
  const r = confirm(c, c);
  assert.equal(r.unstable.length, 0);
  assert.equal(r.newFailures.length + r.stale.length, 2);
});

// --- volatile targets (list positions, state attributes) ---
import { normaliseTarget, matchKey, volatileWarnings } from './ratchet.mjs';
const TAIL = '.rounded-media.after\\:absolute.after\\:-inset-x-\\[calc\\(var\\(--tile-gap\\)\\/2\\)\\]';
const DAY1 = `li[aria-current="date"] > ${TAIL}`;
const DAY2 = `li:nth-child(6) > ${TAIL}`;
const v = (id, target, extra = {}) => ({ id, flow: 'flow', checkpoint: 'home', rule: 'label-content-name-mismatch', target, severity: 'required', ...extra });

test('normaliseTarget drops positions and state attributes only', () => {
  assert.equal(normaliseTarget(DAY1), `li > ${TAIL}`);
  assert.equal(normaliseTarget(DAY2), `li > ${TAIL}`);
  assert.equal(normaliseTarget('ul > li:first-child:last-child a[aria-expanded="true"][href="/x"]'), 'ul > li a[href="/x"]');
  assert.equal(normaliseTarget('#login button[type=submit]'), '#login button[type=submit]');
});

test('the lifefit pair: the same tile on two days is known, not new + stale', () => {
  const r = compare([v('id-day2', DAY2)], [v('id-day1', DAY1, { reason: 'r' })]);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.stale.length, 0);
  assert.equal(r.accepted.length, 1);
});

test('a different rule on the same element is still new', () => {
  const r = compare([v('x', DAY2, { rule: 'color-contrast' })], [v('id-day1', DAY1)]);
  assert.equal(r.newFailures.length, 1);
  assert.equal(r.stale.length, 1);
});

test('the same rule on another page or flow is still new', () => {
  assert.equal(compare([v('x', DAY2, { checkpoint: 'other' })], [v('a', DAY1)]).newFailures.length, 1);
  assert.equal(compare([v('x', DAY2, { flow: 'other' })], [v('a', DAY1)]).newFailures.length, 1);
});

test('two tiles that normalise to one key are covered by one entry', () => {
  const r = compare([v('a', 'li:nth-child(1) > b'), v('b', 'li:nth-child(2) > b')], [v('old', 'li:nth-child(3) > b')]);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.stale.length, 0);
});

test('an entry written by the old code (old id, raw target) matches', () => {
  const old = { ...v('0123old', DAY1), reason: 'r', addedOn: '2026-11-28', ticket: '' };
  assert.equal(compare([v('new-id', DAY1)], [old]).newFailures.length, 0);
  assert.equal(matchKey(old), matchKey(v('whatever', DAY2)));
});

test('non-volatile targets still match by id', () => {
  assert.equal(matchKey(v('a', 'button.x')), 'a');
  assert.equal(compare([v('a', 'button.x')], [v('b', 'button.x')]).newFailures.length, 1);
});

test('confirm agrees across walks when only the volatile part differs', () => {
  const c = confirm({ newFailures: [v('a', DAY1)], stale: [] }, { newFailures: [v('b', DAY2)], stale: [] });
  assert.equal(c.newFailures.length, 1);
  assert.equal(c.unstable.length, 0);
});

test('seed collapses findings with one key and keeps the raw target', () => {
  const out = seed([v('a', DAY1), v('b', DAY2)], { reason: '', today: '2026-11-30' });
  assert.equal(out.length, 1);
  assert.equal(out[0].target, DAY1);
});

test('volatileWarnings names the entry and the normalised target', () => {
  const w = volatileWarnings([v('abc', DAY1), v('def', 'button.x')]);
  assert.equal(w.length, 1);
  assert.match(w[0], /known failure abc .* uses a position\/state selector; it now matches on li > /);
});
