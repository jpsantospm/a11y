// Known-failures ratchet. Only `required` findings gate; the file should only shrink. Pure functions, no I/O.
import { createHash } from 'node:crypto';
import { SEVERITY } from '../findings.mjs';

export const FAILING = [SEVERITY.REQUIRED];

/** Attributes whose value follows the date or the UI state ("today" moves, a tab is selected): never part of a match. */
export const VOLATILE_ATTRS = Object.freeze(['aria-current', 'aria-selected', 'aria-expanded', 'aria-pressed', 'aria-checked', 'data-state', 'data-selected']);
const POSITION = /:(?:nth-(?:last-)?(?:child|of-type)\([^)]*\)|first-child|last-child|only-child|first-of-type|last-of-type|only-of-type)/g;
const STATE_ATTR = new RegExp(`\\[(?:${VOLATILE_ATTRS.join('|')})(?:[^\\]"']|"[^"]*"|'[^']*')*\\]`, 'g');

/** A selector without list positions and state attributes, so the same element matches on any day. */
export function normaliseTarget(target) {
  return String(target ?? '').replace(POSITION, '').replace(STATE_ATTR, '').replace(/\s+/g, ' ').trim();
}

/** True when the target leans on a list position or a state attribute. */
export const isVolatileTarget = (target) => normaliseTarget(target) !== String(target ?? '').replace(/\s+/g, ' ').trim();

/**
 * What two findings/entries are compared by. A volatile target: rule + flow + checkpoint + normalised target, computed
 * the same on both sides (old files keep matching without edits). Anything else: the stored id, as before.
 */
export function matchKey(x) {
  if (!isVolatileTarget(x.target)) return x.id;
  return `n:${createHash('sha1').update([x.flow, x.checkpoint, x.rule, normaliseTarget(x.target)].join('|')).digest('hex')}`;
}

/**
 * @returns {{ newFailures: object[], stale: object[], accepted: object[], ignored: object[] }}
 * newFailures: required findings not in the file. stale: file entries with no matching required finding.
 * accepted: findings the file covers. ignored: recommended, optional and needs-human (never fail).
 */
export function compare(findings, knownFailures) {
  const known = new Map(knownFailures.map((e) => [matchKey(e), e]));
  const seen = new Set();
  const newFailures = [], accepted = [], ignored = [];
  for (const f of findings) {
    if (seen.has(matchKey(f))) continue;
    seen.add(matchKey(f));
    if (!FAILING.includes(f.severity)) { ignored.push(f); continue; }
    (known.has(matchKey(f)) ? accepted : newFailures).push(f);
  }
  const live = new Set(accepted.map(matchKey));
  const stale = knownFailures.filter((e) => !live.has(matchKey(e)));
  return { newFailures, stale, accepted, ignored };
}

/** known-failures entries for the current required findings (legacy projects, after the first audit). */
export function seed(findings, { reason, ticket = '', today }, existing = []) {
  const old = new Map(existing.map((e) => [matchKey(e), e]));
  const out = new Map();
  for (const f of findings) {
    if (!FAILING.includes(f.severity) || out.has(matchKey(f))) continue; // the raw target is kept for humans; the key is derived at compare time, so nothing extra is stored
    const fresh = { id: f.id, flow: f.flow, checkpoint: f.checkpoint, rule: f.rule, target: f.target, severity: f.severity, reason, addedOn: today, ticket };
    out.set(matchKey(f), old.has(matchKey(f)) ? { ...fresh, ...old.get(matchKey(f)) } : fresh); // a surviving id keeps its human fields
  }
  return [...out.values()];
}

/** Entries present now but not at the base ref. A null base (file absent there) means all of them are new. */
export function addedSince(current, base) {
  const had = new Set((base ?? []).map(matchKey));
  return current.filter((e) => !had.has(matchKey(e)));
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
  const both = (a, b) => { const ids = new Set(b.map(matchKey)); return a.filter((e) => ids.has(matchKey(e))); };
  const only = (kind, a, b) => { const ids = new Set(b.map(matchKey)); return a.filter((e) => !ids.has(matchKey(e))).map((entry) => ({ kind, entry })); };
  return {
    newFailures: both(first.newFailures, second.newFailures),
    stale: both(first.stale, second.stale),
    unstable: [
      ...only('new', first.newFailures, second.newFailures), ...only('new', second.newFailures, first.newFailures),
      ...only('stale', first.stale, second.stale), ...only('stale', second.stale, first.stale),
    ],
  };
}

/** One warning per known-failures entry whose target leans on a list position or state attribute. Never fails. */
export function volatileWarnings(knownFailures) {
  return knownFailures.filter((e) => isVolatileTarget(e.target)).map((e) =>
    `Warning: known failure ${e.id} (${e.rule} at ${e.flow} / ${e.checkpoint}) uses a position/state selector; it now matches on ${normaliseTarget(e.target)}`);
}
