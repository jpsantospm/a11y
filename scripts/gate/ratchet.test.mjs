import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, seed, confirm, flowsToConfirm, normaliseTarget, isVolatileTarget, pairUp, volatileEntries } from './ratchet.mjs';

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

test('an entry whose finding is now only optional is downgraded, not stale', () => {
  const r = compare([f('a', 'optional')], [k('a')]);
  assert.deepEqual(r.downgraded.map((x) => x.id), ['a']);
  assert.deepEqual(r.stale, []);
});

test('an entry whose finding is now needs-human is downgraded, not stale', () => {
  const r = compare([f('a', 'needs-human')], [k('a')]);
  assert.deepEqual(r.downgraded.map((x) => [x.id, x.severity]), [['a', 'needs-human']]);
  assert.deepEqual(r.stale, []);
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

test('a list tile that moves between two days is known, not new + stale', () => {
  const r = compare([v('id-day2', DAY2)], [v('id-day1', DAY1, { reason: 'r' })]);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.stale.length, 0);
  assert.equal(r.accepted.length, 1);
});

test('a downgraded entry with a volatile target is paired by its key, not stale', () => {
  const r = compare([v('id-day2', DAY2, { severity: 'recommended' })], [v('id-day1', DAY1, { reason: 'r' })]);
  assert.equal(r.stale.length, 0);
  assert.deepEqual(r.downgraded.map((e) => [e.id, e.severity]), [['id-day1', 'recommended']]);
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

test('two tiles, one entry: the second is new (one entry covers one finding)', () => {
  const r = compare([v('a', 'li:nth-child(1) > b'), v('b', 'li:nth-child(2) > b')], [v('old', 'li:nth-child(3) > b')]);
  assert.equal(r.accepted.length, 1);
  assert.equal(r.newFailures.length, 1);
  assert.equal(r.stale.length, 0);
});

test('six tiles with six entries stay six: exact ids pair first, the rest pair by key', () => {
  const tiles = (pre) => [1, 2, 3, 4, 5, 6].map((n) => v(`${pre}${n}`, `ul > li:nth-child(${n}) > .tile`));
  const entries = tiles('e').map((e, i) => ({ ...e, id: i < 2 ? `d${i + 1}` : e.id })); // two ids still equal today, four changed
  const r = compare(tiles('d'), entries);
  assert.equal(r.accepted.length, 6);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.stale.length, 0);
});

test('a seventh tile with its own id is new when all six entries are taken', () => {
  const six = [1, 2, 3, 4, 5, 6].map((n) => v(`d${n}`, `ul > li:nth-child(${n}) > .tile`));
  const r = compare([...six, v('d7', 'ul > li:nth-child(7) > .tile')], six);
  assert.deepEqual(r.newFailures.map((x) => x.id), ['d7']);
});

test('an id matched on one side is never also matched by key (no new + stale)', () => {
  const a = v('same', 'li:nth-child(2) > b');
  const r = compare([a, v('other', 'li:nth-child(3) > b')], [{ ...a }, v('x', 'li[aria-selected="true"] > b')]);
  assert.equal(r.newFailures.length, 0);
  assert.equal(r.stale.length, 0);
});

test('pairUp pairs each entry once', () => {
  assert.deepEqual(pairUp([v('a', 'li:first-child'), v('b', 'li:last-child')], [v('z', 'li:nth-child(2)')]), [0, -1]);
});

test('escaped classes and look-alike attributes are left alone', () => {
  const t = 'div.\\[\\&\\:first-child\\]\\:pt-0 > a[aria-current-x="1"]:not(:first-child)';
  assert.equal(normaliseTarget(t), 'div.\\[\\&\\:first-child\\]\\:pt-0 > a[aria-current-x="1"]');
});

test('a warning is given once per entry', () => {
  assert.equal(volatileEntries([v('abc', DAY1), v('abc', DAY1)]).length, 1);
});

test('an entry written by the old code (old id, raw target) matches', () => {
  const old = { ...v('0123old', DAY1), reason: 'r', addedOn: '2026-11-28', ticket: '' };
  assert.equal(compare([v('new-id', DAY1)], [old]).newFailures.length, 0);
});

test('non-volatile targets still match by id', () => {
  assert.equal(compare([v('a', 'button.x')], [v('b', 'button.x')]).newFailures.length, 1);
});

test('confirm agrees across walks when only the volatile part differs', () => {
  const c = confirm({ newFailures: [v('a', DAY1)], stale: [] }, { newFailures: [v('b', DAY2)], stale: [] });
  assert.equal(c.newFailures.length, 1);
  assert.equal(c.unstable.length, 0);
});

test('seed keeps distinct ids, keeps the raw target, and keeps human fields of a key-paired entry', () => {
  const out = seed([v('a', DAY1), v('b', DAY2)], { reason: '', today: '2026-11-30' }, [v('old', 'li:nth-child(9) > x', { reason: 'kept' }), v('old2', DAY2, { reason: 'kept2' })]);
  assert.equal(out.length, 2);
  assert.equal(out[0].target, DAY2); // a paired entry is kept as it is
  assert.equal(out[1].target, DAY2);
  assert.deepEqual(out.map((e) => e.reason), ['kept2', '']);
});

test('volatileEntries keeps the volatile entries, with the normalised target', () => {
  const w = volatileEntries([v('abc', DAY1), v('def', 'button.x')]);
  assert.equal(w.length, 1);
  assert.equal(w[0].id, 'abc');
  assert.match(w[0].target, /^li > /);
});

test('pairUp finds both pairs whichever side is volatile (plain items first, plain entries first)', () => {
  const V = v('v', 'ul > li:nth-child(2) > a'), P = v('p', 'ul > li > a');
  const W = v('w', 'ul > li:nth-child(5) > a'), Q = v('q', 'ul > li > a');
  const other = (x, id) => ({ ...x, id });
  const items = [other(V, 'i1'), other(P, 'i2')];
  assert.deepEqual(pairUp(items, [other(W, 'e1'), other(Q, 'e2')]).slice().sort(), [0, 1]);
  assert.deepEqual(pairUp(items, [other(Q, 'e2'), other(W, 'e1')]).slice().sort(), [0, 1]);
  assert.deepEqual(pairUp([items[1], items[0]], [other(W, 'e1'), other(Q, 'e2')]).slice().sort(), [0, 1]);
});

test('confirm: [V, P] against [W, Q] (same key) is two confirmed, none unstable', () => {
  const a = [v('a1', 'ul > li:nth-child(1) > a'), v('a2', 'ul > li > a')];
  const b = [v('b1', 'ul > li:nth-child(4) > a'), v('b2', 'ul > li > a')];
  const c = confirm({ newFailures: a, stale: [] }, { newFailures: b, stale: [] });
  assert.equal(c.newFailures.length, 2);
  assert.equal(c.unstable.length, 0);
});

test('comma clean-up stays inside :not(); an escaped class with `\\(,` or `,\\)` is untouched and not volatile', () => {
  for (const t of ['div.a\\(,b > i', 'div.a\\,\\) > i', 'p.\\:not\\(\\,x\\)']) {
    assert.equal(normaliseTarget(t), t);
    assert.equal(isVolatileTarget(t), false);
  }
});

test('an emptied :not() and its comma are stripped', () => {
  assert.equal(normaliseTarget('a:not(:first-child, .x)'), 'a:not(.x)');
  assert.equal(normaliseTarget('a:not(.x, :last-child)'), 'a:not(.x)');
  assert.equal(normaliseTarget('a:not(:first-child)'), 'a');
});

test('an entry whose finding is still there but no longer required is downgraded, not stale', () => {
  const rec = { ...v('kept', 'ul > li a'), severity: 'recommended' };
  const r = compare([rec], [v('kept', 'ul > li a', { reason: 'r' }), v('gone', 'p', { reason: 'r' })]);
  assert.deepEqual(r.downgraded.map((e) => e.id), ['kept']);
  assert.deepEqual(r.stale.map((e) => e.id), ['gone']);
  assert.equal(r.ignored.length, 1);
});

test('an entry for a rendered-html rule now left to axe, with no finding, is retired, not stale', () => {
  const e = { ...k('a'), rule: 'wcag/h37' };
  const r = compare([], [e, k('gone')]);
  assert.deepEqual(r.retired.map((x) => [x.id, x.axe, x.why]), [['a', 'image-alt', 'axe']]);
  assert.deepEqual(r.stale.map((x) => x.id), ['gone']);
});

test('a same-named rule (area-alt) with no finding is stale, twin entry or not', () => {
  const same = (id) => ({ ...k(id), rule: 'area-alt' });
  const r = compare([], [same('a')]);
  assert.deepEqual(r.retired, []);
  assert.deepEqual(r.stale.map((x) => x.id), ['a']);
  const twin = compare([f('t', 'required', { rule: 'area-alt' })], [same('t'), same('old')]);
  assert.deepEqual(twin.retired, []);
  assert.deepEqual(twin.stale.map((x) => x.id), ['old']);
});

test('a static (lint) entry for a rule the rendered check leaves to axe is stale, not retired', () => {
  const r = compare([], [{ ...k('a'), rule: 'wcag/h37', flow: 'static' }]);
  assert.deepEqual(r.retired, []);
  assert.deepEqual(r.stale.map((x) => x.id), ['a']);
});

test('seed drops a retired entry even with --force', () => {
  const e = { ...k('a'), rule: 'wcag/h37' };
  assert.deepEqual(seed([f('b')], { reason: 'r', today: '2026-12-18' }, [e]).map((x) => x.id), ['b']);
});

test('a page-walk entry inside <noscript> is retired to the needs-human item; a class or id text, or a static entry, is not', () => {
  const h30 = (id, target, over = {}) => ({ ...k(id), rule: 'wcag/h30', target, ...over });
  const r = compare([], [
    h30('a', 'html > body > noscript:nth-child(7) > nav > div > a'),
    h30('b', 'html > body > div.noscript-note > a'),
    h30('c', 'html > body > div#noscript > a'),
    h30('d', 'html > body > noscript > a', { flow: 'static' }),
  ]);
  assert.deepEqual(r.retired.map((x) => [x.id, x.axe, x.why]), [['a', 'noscript-content', 'noscript']]);
  assert.deepEqual(r.stale.map((x) => x.id), ['b', 'c', 'd']);
});

test('a page-walk wcag/h32 entry with no finding is retired, not stale; a static one is stale', () => {
  const h32 = (id, over = {}) => ({ ...k(id), rule: 'wcag/h32', target: 'html > body > form', ...over });
  const r = compare([], [h32('a'), h32('b', { flow: 'static' })]);
  assert.deepEqual(r.retired.map((x) => [x.id, x.axe, x.why]), [['a', 'wcag/h32', 'h32']]);
  assert.deepEqual(r.stale.map((x) => x.id), ['b']);
});

test('an old page-walk keyboard-trap entry with no finding is retired (not claimed to be tab-unreachable); a static one is stale; a trap still found stays matched', () => {
  const trap = (id, over = {}) => ({ ...k(id), rule: 'keyboard-trap', ...over });
  const r = compare([], [trap('a'), trap('b', { flow: 'static' })]);
  assert.deepEqual(r.retired.map((x) => [x.id, x.axe]), [['a', 'keyboard-trap']]);
  assert.deepEqual(r.retired.map((x) => x.why), ['keyboard-trap']);
  assert.deepEqual(r.stale.map((x) => x.id), ['b']);
  const still = compare([f('a', 'required', { rule: 'keyboard-trap' })], [trap('a')]);
  assert.deepEqual(still.retired, []);
  assert.deepEqual(still.accepted.map((x) => x.id), ['a']);
});

test('an old required text-content entry whose finding is now recommended (no criterion) is downgraded, not stale', () => {
  const entry = { ...k('a'), rule: 'text-content' };
  const r = compare([f('a', 'recommended', { rule: 'text-content' })], [entry]);
  assert.deepEqual(r.downgraded.map((x) => [x.id, x.severity]), [['a', 'recommended']]);
  assert.deepEqual(r.stale, []);
});
