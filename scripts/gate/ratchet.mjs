// Known-failures ratchet (docs/decisions.md § Gate). Pure functions, no I/O.
import { SEVERITY } from '../findings.mjs';

export const FAILING = [SEVERITY.REQUIRED, SEVERITY.RECOMMENDED];

/**
 * @returns {{ newFailures: object[], stale: object[], accepted: object[], ignored: object[] }}
 * newFailures: required/recommended findings not in the file. stale: file entries with no matching
 * required/recommended finding. accepted: findings the file covers. ignored: optional/needs-human.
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

/** known-failures entries for the current required/recommended findings (legacy projects, after the first audit). */
export function seed(findings, { reason, ticket = '', today }) {
  const out = new Map();
  for (const f of findings) {
    if (!FAILING.includes(f.severity) || out.has(f.id)) continue;
    out.set(f.id, { id: f.id, flow: f.flow, checkpoint: f.checkpoint, rule: f.rule, target: f.target, severity: f.severity, reason, addedOn: today, ticket });
  }
  return [...out.values()];
}
