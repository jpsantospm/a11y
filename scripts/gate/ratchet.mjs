// Known-failures ratchet. Only `required` findings gate; the file should only shrink. Pure functions, no I/O.
import { SEVERITY } from '../findings.mjs';
import { H32_RULE } from '../html-validate-verdict.mjs';
import { AXE_COVERED, NOSCRIPT_RULE, hasNoscriptStep } from '../walk/rendered-html.mjs';

/** @typedef {{ id: string, flow: string, checkpoint: string, rule: string, target: string, severity: string, reason: string, addedOn: string, ticket: string }} KnownFailure */

/** Why a known-failures entry with no finding is retired instead of stale; result-text words each group. */
export const RETIRED = Object.freeze({ NOSCRIPT: 'noscript', H32: 'h32', KEYBOARD_TRAP: 'keyboard-trap', AXE: 'axe' });

export const FAILING = [SEVERITY.REQUIRED];

/** Attributes whose value follows the date or the UI state ("today" moves, a tab is selected): never part of a match. */
export const VOLATILE_ATTRS = Object.freeze(['aria-current', 'aria-selected', 'aria-expanded', 'aria-pressed', 'aria-checked', 'data-state', 'data-selected']);
// `(?<!\\)`: a colon or bracket after a backslash is inside an escaped class (`.\[\&\:first-child\]\:pt-0`), not a selector.
const POSITION = /(?<!\\):(?:nth-(?:last-)?(?:child|of-type)\([^)]*\)|(?:first|last|only)-(?:child|of-type)(?![\w-]))/g;
const STATE_ATTR = new RegExp(`(?<!\\\\)\\[(?:${VOLATILE_ATTRS.join('|')})(?=[\\]=~|^$*\\s])(?:[^\\]"']|"[^"]*"|'[^']*')*\\]`, 'g');
const NOT_ARGS = /(?<!\\):not\(([^()]*)\)/g;

/** `:not(:first-child, .x)` leaves `:not(, .x)` once the position goes: tidy the commas, and drop a `:not()` with nothing left. */
const tidyNot = (selector) => selector.replace(NOT_ARGS, (_, args) => {
  const kept = args.split(',').map((a) => a.trim()).filter(Boolean).join(', ');
  return kept ? `:not(${kept})` : '';
});

const squash = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/** A selector without list positions and state attributes, so the same element matches on any day. */
export function normaliseTarget(target) {
  return squash(tidyNot(String(target ?? '').replace(POSITION, '').replace(STATE_ATTR, '')));
}

/** True when the target leans on a list position or a state attribute. */
export const isVolatileTarget = (target) => normaliseTarget(target) !== squash(target);

/** rule + flow + checkpoint + normalised target: the fallback key that pairs a finding with a known entry. */
const keyOf = (x) => [x.flow, x.checkpoint, x.rule, normaliseTarget(x.target)].join('|');

/**
 * Pairs items (findings, or entries) one-to-one with a pool of entries. First by equal id; then, among what is left, by
 * equal normalised key, but only when one side's target is volatile (a plain target never matches on anything but its id).
 * Each pool entry is claimed at most once, so distinct entries stay distinct and an extra item with no entry left is
 * unpaired (new). Returns the pool index per item (-1 when unpaired).
 */
export function pairUp(items, pool) {
  const claimed = new Set();
  const out = items.map(() => -1);
  const take = (i, fits) => { const j = pool.findIndex((e, k) => !claimed.has(k) && fits(e)); if (j >= 0) { claimed.add(j); out[i] = j; } };
  items.forEach((it, i) => take(i, (e) => e.id === it.id));
  // A plain item can only pair with a volatile entry, so it goes first; a volatile item tries plain entries before volatile ones.
  const sameKey = (it) => (e) => keyOf(e) === keyOf(it);
  const volatile = items.map((it) => isVolatileTarget(it.target));
  items.forEach((it, i) => { if (out[i] < 0 && !volatile[i]) take(i, (e) => isVolatileTarget(e.target) && sameKey(it)(e)); });
  items.forEach((it, i) => { if (out[i] < 0 && volatile[i]) take(i, (e) => !isVolatileTarget(e.target) && sameKey(it)(e)); });
  items.forEach((it, i) => { if (out[i] < 0 && volatile[i]) take(i, sameKey(it)); });
  return out;
}

/**
 * @param {import('../findings.mjs').Finding[]} findings @param {KnownFailure[]} knownFailures
 * @returns {{ newFailures: import('../findings.mjs').Finding[], stale: KnownFailure[], downgraded: KnownFailure[], retired: (KnownFailure & { why: string, axe: string })[], accepted: import('../findings.mjs').Finding[], ignored: import('../findings.mjs').Finding[] }}
 * newFailures: required findings not in the file. stale: file entries whose finding is gone.
 * downgraded: file entries whose finding (same id) is still there but no longer `required`: they no longer gate, and are not stale.
 * retired: (each with `why`, one of `RETIRED`, and `axe`: the rule that now covers it, or its own rule for h32 and keyboard-trap) file entries, with no finding, for a rule `rendered-html` now leaves to axe (`AXE_COVERED`): not stale, never failing. An entry has no source, so only a rule
 * whose axe twin has another name counts (`wcag/h37` → `image-alt`), and never a `static` (lint on source) entry or a same-named one (`area-alt`: it may be axe's own): those stay stale.
 * An entry whose target has a `noscript` element step (page walks only) is retired too, with `why` `noscript` and `axe` = `noscript-content`: that finding is now a needs-human item. An old selector rooted at an id (`#nojs > a`) cannot be told.
 * accepted: findings the file covers. ignored: recommended, optional and needs-human (never fail).
 */
export function compare(findings, knownFailures) {
  const seen = new Set();
  const gated = [], ignored = [];
  for (const f of findings) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    (FAILING.includes(f.severity) ? gated : ignored).push(f);
  }
  const at = pairUp(gated, knownFailures);
  const accepted = gated.filter((_, i) => at[i] >= 0);
  const newFailures = gated.filter((_, i) => at[i] < 0);
  const used = new Set(at);
  const unused = knownFailures.filter((_, j) => !used.has(j));
  const into = pairUp(unused, ignored); // the same pairing as the gate: a volatile target moves between walks
  const downgraded = unused.flatMap((e, k) => (into[k] >= 0 ? [{ ...e, severity: ignored[into[k]].severity }] : [])); // the entry as it reads now: its finding's current severity
  const gone = unused.filter((_, k) => into[k] < 0);
  // An entry has no source: a rendered-page entry is told by its flow (`static` is html-validate on source, which axe never replaces) and by a rule whose axe twin has another name
  // (`wcag/h37` → `image-alt`). A same-named rule (`area-alt`) can be axe's own entry, so it is never retired.
  const retiredTo = (e) => {
    if (e.flow === 'static') return undefined;
    if (hasNoscriptStep(e.target)) return { why: RETIRED.NOSCRIPT, axe: NOSCRIPT_RULE }; // a page walk's html-validate finding inside <noscript> is now one needs-human item
    if (e.rule === H32_RULE) return { why: RETIRED.H32, axe: H32_RULE }; // h32 is now needs-human, and none at all for a form with no field a person can change
    if (e.rule === 'keyboard-trap') return { why: RETIRED.KEYBOARD_TRAP, axe: e.rule }; // the check changed (radio groups, a wrap through the browser): the old trap may be nothing now, or something else; not said which
    const axe = AXE_COVERED[e.rule]?.axe;
    return axe && axe !== e.rule ? { why: RETIRED.AXE, axe } : undefined;
  };
  const retired = gone.flatMap((e) => { const to = retiredTo(e); return to ? [{ ...e, ...to }] : []; });
  const stale = gone.filter((e) => !retiredTo(e));
  return { newFailures, stale, downgraded, retired, accepted, ignored };
}

/** known-failures entries for the current required findings (legacy projects, after the first audit). */
export function seed(findings, { reason, ticket = '', today }, existing = []) {
  const gated = [...new Map(findings.filter((f) => FAILING.includes(f.severity)).map((f) => [f.id, f])).values()];
  const at = pairUp(gated, existing);
  return gated.map((f, i) => {
    const fresh = { id: f.id, flow: f.flow, checkpoint: f.checkpoint, rule: f.rule, target: f.target, severity: f.severity, reason, addedOn: today, ticket };
    return at[i] >= 0 ? { ...fresh, ...existing[at[i]] } : fresh; // a surviving entry keeps its human fields
  });
}

/** Entries present now but not at the base ref. A null base (file absent there) means all of them are new.
 * @param {KnownFailure[]} current @param {KnownFailure[] | null} base @returns {KnownFailure[]} */
export function addedSince(current, base) {
  const at = pairUp(current, base ?? []);
  return current.filter((_, i) => at[i] < 0);
}

/** Flows (not `static`, which no walk covers) that have new or stale entries: the ones worth a second walk. */
export function flowsToConfirm({ newFailures, stale }) {
  return [...new Set([...newFailures, ...stale].map((e) => e.flow).filter((flow) => flow !== 'static'))];
}

/**
 * Two compares of the same flows. A new or stale entry counts only when both walks agree; any entry on just one side is
 * unstable ({ kind: 'new' | 'stale', entry }): reported, never failing.
 */
export function confirm(first, second) {
  const split = (a, b) => { // one pairing per pair of lists: every verdict below derives from it
    const at = pairUp(a, b), used = new Set(at);
    return { both: a.filter((_, i) => at[i] >= 0), aOnly: a.filter((_, i) => at[i] < 0), bOnly: b.filter((_, j) => !used.has(j)) };
  };
  const n = split(first.newFailures, second.newFailures), st = split(first.stale, second.stale);
  const mark = (kind, list) => list.map((entry) => ({ kind, entry }));
  return {
    newFailures: n.both,
    stale: st.both,
    unstable: [...mark('new', n.aOnly), ...mark('new', n.bOnly), ...mark('stale', st.aOnly), ...mark('stale', st.bOnly)],
  };
}

/** The known-failures entries whose target leans on a list position or state attribute, once per id, with the target normalised. Never fails. */
export function volatileEntries(knownFailures) {
  const seen = new Set();
  return knownFailures.filter((e) => isVolatileTarget(e.target) && !seen.has(e.id) && seen.add(e.id)).map((e) => ({ ...e, target: normaliseTarget(e.target) }));
}
