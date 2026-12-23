import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideTrack, isTriageStale, deriveEuConsumers } from './triage.mjs';

const t = (o) => decideTrack({ audience: ['public'], operator: 'private', markets: ['EU'], resold: false, ...o });

test('public audience, private operator -> full', () => {
  assert.equal(t({}).track, 'full');
});
test('public audience, no EU market -> still full, no EAA reason', () => {
  const r = t({ markets: ['US'] });
  assert.equal(r.track, 'full');
  assert.ok(!r.reasons.some((x) => /European Accessibility Act/.test(x)));
});
test('euConsumers is derived from markets and audience', () => {
  assert.equal(deriveEuConsumers(['EU'], ['public']), true);
  assert.equal(deriveEuConsumers(['HU'], ['public']), true);
  assert.equal(deriveEuConsumers(['PT'], ['business', 'public']), true);
  assert.equal(deriveEuConsumers(['PT'], ['business']), false);
  assert.equal(deriveEuConsumers(['US', 'GB'], ['public']), false);
  assert.equal(deriveEuConsumers([], ['public']), false);
  assert.ok(t({}).reasons.some((x) => /European Accessibility Act/.test(x)));
});
const brLine = 'Offered in Brazil: LBI art. 63 may apply if the company has a seat or commercial representation there.';
const euLine = 'Offered to EU consumers: the European Accessibility Act may apply.';
const baseLine = 'Used by the general public: the strongest track applies.';
test('public audience, Brazil only: the Brazil reason, track unchanged', () => {
  assert.deepEqual(t({ markets: ['BR'] }), { track: 'full', reasons: [baseLine, brLine] });
});
test('public audience, PT and BR: EU reason, then the Brazil reason', () => {
  assert.deepEqual(t({ markets: ['BR', 'PT'] }).reasons, [baseLine, euLine, brLine]);
});
test('public audience, PT only: no Brazil reason', () => {
  assert.deepEqual(t({ markets: ['PT'] }).reasons, [baseLine, euLine]);
});
test('business only, Brazil: no Brazil reason', () => {
  assert.ok(!t({ audience: ['business'], markets: ['BR'] }).reasons.includes(brLine));
});
test('public body, Brazil: no Brazil reason', () => {
  assert.ok(!t({ operator: 'public-body', markets: ['BR'] }).reasons.includes(brLine));
});
test('resold business audience, Brazil: no Brazil reason', () => {
  assert.ok(!t({ audience: ['business'], resold: true, markets: ['BR'] }).reasons.includes(brLine));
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
test('business only: contracts and tenders "may require" EN 301 549, never "often"', () => {
  const r = t({ audience: ['business'] }).reasons.join(' ');
  assert.match(r, /contracts and tenders may require EN 301 549/);
  assert.doesNotMatch(r, /often/);
});
test('public body, EU market: cites Directive (EU) 2016/2102 with the 23 September 2019 line', () => {
  const r = t({ operator: 'public-body', markets: ['PT'] });
  assert.equal(r.track, 'full');
  const text = r.reasons.join(' ');
  assert.match(text, /Directive \(EU\) 2016\/2102/);
  assert.match(text, /intranets and extranets published or substantially revised after 23 September 2019/);
});
test('public body, EU market even for a staff-only audience', () => {
  assert.match(t({ operator: 'public-body', audience: ['staff'], markets: ['EU'] }).reasons.join(' '), /2016\/2102/);
});
test('public body, no EU market: no directive cited, track stays full', () => {
  const r = t({ operator: 'public-body', markets: ['US'] });
  assert.equal(r.track, 'full');
  const text = r.reasons.join(' ');
  assert.doesNotMatch(text, /2016\/2102/);
  assert.match(text, /public-sector accessibility law in your market applies; check it/);
});
test('public body, no markets given: treated as no EU market', () => {
  assert.doesNotMatch(decideTrack({ audience: ['public'], operator: 'public-body' }).reasons.join(' '), /2016\/2102/);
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

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const cli = (...args) => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./triage.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

test('CLI: prints JSON with track, reasons, stale', () => {
  const r = cli('--audience', 'public,business', '--operator', 'private', '--markets', 'PT,ES');
  assert.equal(r.code, 0);
  const j = JSON.parse(r.out);
  assert.equal(j.track, 'full');
  assert.ok(j.reasons.length > 0);
  assert.equal(j.stale, null);
});
test('CLI: --resold yes makes business-only full', () => {
  const j = JSON.parse(cli('--audience', 'business', '--operator', 'private', '--resold', 'yes').out);
  assert.equal(j.track, 'full');
});
test('CLI: --decided-on reports stale', () => {
  const j = JSON.parse(cli('--audience', 'staff', '--operator', 'private', '--decided-on', '2020-01-01').out);
  assert.equal(j.track, 'light');
  assert.equal(j.stale, true);
});
test('CLI: invalid input exits 1 with a message', () => {
  const r = cli('--audience', 'martians', '--operator', 'private');
  assert.equal(r.code, 1);
  assert.match(r.err, /audience/);
});
