// Known-failures ratchet. Only `required` findings gate; the file should only shrink. Pure functions, no I/O.
import { SEVERITY } from '../findings.mjs';

export const FAILING = [SEVERITY.REQUIRED];

/**
 * @returns {{ newFailures: object[], stale: object[], accepted: object[], ignored: object[] }}
 * newFailures: required findings not in the file. stale: file entries with no matching required finding.
 * accepted: findings the file covers. ignored: recommended, optional and needs-human (never fail).
 */
export function compare(findings, knownFailures) {
  const known = new Map(knownFailures.map((e) => [e.id, e]));
  const seen = new Set();
  const newFailures = [], accepted = [], ignored = [];
  for (const f of findings) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    if (!FAILING.includes(f.severity)) { ignored.push(f); continue; }
    (known.has(f.id) ? accepted : newFailures).push(f);
  }
  const live = new Set(accepted.map((f) => f.id));
  const stale = knownFailures.filter((e) => !live.has(e.id));
  return { newFailures, stale, accepted, ignored };
}

/** known-failures entries for the current required findings (legacy projects, after the first audit). */
export function seed(findings, { reason, ticket = '', today }, existing = []) {
  const old = new Map(existing.map((e) => [e.id, e]));
  const out = new Map();
  for (const f of findings) {
    if (!FAILING.includes(f.severity) || out.has(f.id)) continue;
    const fresh = { id: f.id, flow: f.flow, checkpoint: f.checkpoint, rule: f.rule, target: f.target, severity: f.severity, reason, addedOn: today, ticket };
    out.set(f.id, old.has(f.id) ? { ...fresh, ...old.get(f.id) } : fresh); // a surviving id keeps its human fields
  }
  return [...out.values()];
}

/** Entries present now but not at the base ref. A null base (file absent there) means all of them are new. */
export function addedSince(current, base) {
  const had = new Set((base ?? []).map((e) => e.id));
  return current.filter((e) => !had.has(e.id));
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
  const both = (a, b) => { const ids = new Set(b.map((e) => e.id)); return a.filter((e) => ids.has(e.id)); };
  const only = (kind, a, b) => { const ids = new Set(b.map((e) => e.id)); return a.filter((e) => !ids.has(e.id)).map((entry) => ({ kind, entry })); };
  return {
    newFailures: both(first.newFailures, second.newFailures),
    stale: both(first.stale, second.stale),
    unstable: [
      ...only('new', first.newFailures, second.newFailures), ...only('new', second.newFailures, first.newFailures),
      ...only('stale', first.stale, second.stale), ...only('stale', second.stale, first.stale),
    ],
  };
}
