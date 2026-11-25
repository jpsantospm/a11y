import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideTrack, isTriageStale } from './triage.mjs';

const t = (o) => decideTrack({ audience: ['public'], operator: 'private', euConsumers: true, resold: false, ...o });

test('public audience, private operator -> full', () => {
  assert.equal(t({}).track, 'full');
});
test('public audience, not offered to EU consumers -> still full', () => {
  assert.equal(t({ euConsumers: false }).track, 'full');
});
test('business only -> middle', () => {
  assert.equal(t({ audience: ['business'] }).track, 'middle');
});
test('staff only, private -> light', () => {
  assert.equal(t({ audience: ['staff'] }).track, 'light');
});
test('mixed business + staff -> middle', () => {
  assert.equal(t({ audience: ['business', 'staff'] }).track, 'middle');
});
test('mixed public + staff -> full', () => {
  assert.equal(t({ audience: ['staff', 'public'] }).track, 'full');
});
test('mixed public + business -> full', () => {
  assert.equal(t({ audience: ['business', 'public'] }).track, 'full');
});
test('B2B2C / white-label (resold) -> full', () => {
  const r = t({ audience: ['business'], resold: true });
  assert.equal(r.track, 'full');
  assert.ok(r.reasons.some((x) => /resold|white-label/i.test(x)));
});
test('public body, public audience -> full', () => {
  assert.equal(t({ operator: 'public-body' }).track, 'full');
});
test('public body, business audience -> full', () => {
  assert.equal(t({ operator: 'public-body', audience: ['business'] }).track, 'full');
});
test('internal tool of a public body never gets light', () => {
  const r = t({ operator: 'public-body', audience: ['staff'] });
  assert.equal(r.track, 'full');
  assert.ok(r.reasons.some((x) => /2016\/2102|intranet/i.test(x)));
});
test('every result has at least one reason', () => {
  for (const audience of [['public'], ['business'], ['staff']]) {
    assert.ok(t({ audience }).reasons.length > 0);
  }
});
test('invalid input throws', () => {
  assert.throws(() => t({ audience: [] }));
  assert.throws(() => t({ audience: ['aliens'] }));
  assert.throws(() => t({ operator: 'other' }));
  assert.throws(() => decideTrack({}));
});

test('stale after 12 months', () => {
  assert.equal(isTriageStale('2025-11-25', '2026-11-25'), false);
  assert.equal(isTriageStale('2025-11-24', '2026-11-25'), true);
  assert.equal(isTriageStale('2026-01-01', '2026-11-25'), false);
});
test('missing or invalid date is stale', () => {
  assert.equal(isTriageStale(undefined, '2026-11-25'), true);
  assert.equal(isTriageStale('nope', '2026-11-25'), true);
});
