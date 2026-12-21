// @ts-check
// The gate's verdict: what gates, and the order of the rules. Plain data in, plain data out: no text, no I/O.
import { compare, seed as seedEntriesOf, confirm as confirmDiff, flowsToConfirm, pairUp } from './ratchet.mjs';
import { SEVERITY, SOURCE } from '../findings.mjs';
import { isSnapshotFinding } from '../walk/snapshot.mjs';

/**
 * @typedef {import('../findings.mjs').Finding} Finding
 * @typedef {import('./ratchet.mjs').KnownFailure} KnownFailure
 * @typedef {import('../walk/result.mjs').FlowResult} FlowResult
 * @typedef {{ kind: 'new' | 'stale', entry: Finding | KnownFailure }} Unstable  An entry seen in only one of the two walks.
 * @typedef {{ file: string, force?: boolean, dryRun?: boolean, reason: string, ticket?: string, today: string }} SeedOpts
 *
 * The verdicts, one type per kind (VERDICT_KINDS); every one has `code` (0 pass, 1 fail, 2 no valid result) and the gated `findings`.
 * @typedef {{ kind: typeof VERDICT_KINDS.REFUSED, code: 2, findings: Finding[], file: string, entries: number }} Refused
 * @typedef {{ kind: typeof VERDICT_KINDS.CONFIRM_FAILED, code: 2, findings: Finding[], ids: string[], problems: string[] }} ConfirmFailed
 * @typedef {{ kind: typeof VERDICT_KINDS.SEED, code: 0, findings: Finding[], seedEntries: KnownFailure[], unstable: Unstable[], snapshotFails: Finding[] }} Seeded
 * @typedef {{ kind: typeof VERDICT_KINDS.JUDGED, code: 0 | 1, findings: Finding[], newFailures: Finding[], stale: KnownFailure[], downgraded: KnownFailure[], retired: (KnownFailure & { why: string, axe: string })[], snapshotFails: Finding[], unstable: Unstable[], confirmed: string[], skipped: KnownFailure[], judged: KnownFailure[], acceptedCount: number, ignoredCount: number }} Judged
 * @typedef {{ kind: typeof VERDICT_KINDS.REPORT, code: 0 | 1, findings: Finding[], required: Finding[], others: Record<string, number>, snapshotFails: Finding[] }} Report
 * @typedef {Refused | ConfirmFailed | Seeded | Judged | Report} Verdict
 */

// Heuristic checks (focus visibility, contrast estimates, order, reflow...) are too noisy for a gate.
/** @type {string[]} */
export const GATE_SOURCES = [SOURCE.AXE, SOURCE.DIALOG, SOURCE.RENDERED_HTML, SOURCE.LINT];

/** @param {FlowResult[]} results @returns {Finding[]} */
const findingsOf = (results) => results.flatMap((r) => (Array.isArray(r.findings) ? r.findings : []));
/** Snapshot differences gate on their own: a snapshot is accepted by updating the file, never by a known-failures entry.
 * @type {(results: FlowResult[]) => Finding[]} */
export const snapshotsOf = (results) => findingsOf(results).filter(isSnapshotFinding);
/** @type {(results: FlowResult[]) => Finding[]} */
export const gatedOf = (results) => findingsOf(results).filter((f) => GATE_SOURCES.includes(f.source));
/** What gates: the walk's gated findings plus the lint report's.
 * @type {(flows: FlowResult[], lintFindings: Finding[]) => Finding[]} */
export const gatedFindings = (flows, lintFindings) => [...gatedOf(flows), ...lintFindings.filter((f) => GATE_SOURCES.includes(f.source))];

/** What kind of verdict: the shape of the result depends on it. */
export const VERDICT_KINDS = Object.freeze({ REFUSED: 'refused', CONFIRM_FAILED: 'confirm-failed', SEED: 'seed', JUDGED: 'judged', REPORT: 'report' });

/**
 * The rules, in order: scope, seed refusal (before any second walk), the flows to confirm, the merge of both walks,
 * unstable entries, seed entries. flows: the first walk's results; lintFindings: [] when lint did not run; linted: it did.
 * confirm(ids) walks those flows again and returns their results; if it throws, the verdict is code 2.
 * Every result has { kind, code (0 pass, 1 fail, 2 no valid result), findings } and then, by kind:
 *   REFUSED         { file, entries }: seeding over a non-empty list without --force
 *   CONFIRM_FAILED  { ids, problems }: the second walk failed
 *   SEED            { seedEntries, unstable, snapshotFails }
 *   JUDGED          { newFailures, stale, downgraded (entries now not required: a warning, never failing), retired (entries with no finding that the kit's checks no longer report as they did, a warning, never failing; `why` is one of `RETIRED` in ratchet.mjs: a page walk's html-validate finding inside <noscript>, a wcag/h32, an old keyboard-trap, or a rendered-html rule now left to axe), snapshotFails, unstable, confirmed, skipped, judged, acceptedCount, ignoredCount }
 *   REPORT          { required, others, snapshotFails }: no known-failures file (knownFailures null) and not seeding; nothing is compared,
 *                   there is no second walk. others: the count of each other severity. Code 1 when anything required was found.
 * @param {{ flows: FlowResult[], lintFindings?: Finding[], linted?: boolean, knownFailures?: KnownFailure[] | null, seed?: SeedOpts, confirm?: (ids: string[]) => Promise<FlowResult[]> }} input
 * @returns {Promise<Verdict>}
 */
export async function verdict({ flows, lintFindings = [], linted = false, knownFailures = [], seed: seedOpts, confirm }) {
  const findings = gatedFindings(flows, lintFindings);
  if (knownFailures === null && !seedOpts) {
    const { newFailures: required, ignored } = compare(findings, []); // every required finding is "found": there is nothing to compare with
    const others = Object.fromEntries([SEVERITY.RECOMMENDED, SEVERITY.OPTIONAL, SEVERITY.NEEDS_HUMAN].map((s) => [s, ignored.filter((f) => f.severity === s).length]));
    const snapshotFails = snapshotsOf(flows);
    return { kind: VERDICT_KINDS.REPORT, code: required.length + snapshotFails.length ? 1 : 0, findings: [...findings, ...snapshotFails], required, others, snapshotFails };
  }
  knownFailures ??= []; // seeding with no file: the file is created
  const scope = new Set(flows.map((r) => r.flow));
  if (linted) scope.add('static'); // a partial run can only judge the entries of the flows it walked (and static, when lint ran)
  const judged = knownFailures.filter((e) => scope.has(e.flow));
  const skipped = knownFailures.filter((e) => !scope.has(e.flow));
  let snapshotFails = snapshotsOf(flows);
  let { newFailures, stale, downgraded, retired, accepted, ignored } = compare(findings, judged);
  let unstable = [], confirmed = [];
  const allFindings = () => [...findings, ...snapshotFails];
  if (seedOpts && knownFailures.length && !seedOpts.force && !seedOpts.dryRun) { // refuse before a second walk starts stacks for nothing
    return { kind: VERDICT_KINDS.REFUSED, code: 2, findings: allFindings(), file: seedOpts.file, entries: knownFailures.length };
  }
  if (confirm && (!seedOpts || knownFailures.length) && (newFailures.length || stale.length || snapshotFails.length)) {
    const ids = [...new Set([...flowsToConfirm({ newFailures, stale }), ...snapshotFails.map((x) => x.flow)])];
    if (ids.length) {
      let second;
      try { second = await confirm(ids); } catch (err) { const e = /** @type {Error & { problems?: string[] }} */ (err); return { kind: VERDICT_KINDS.CONFIRM_FAILED, code: 2, findings: allFindings(), ids, problems: e.problems ?? [e.message] }; }
      confirmed = ids;
      /** @param {{ flow: string }} e */
      const inIds = (e) => ids.includes(e.flow);
      const gatedConfirm = confirmDiff(
        { newFailures: newFailures.filter(inIds), stale: stale.filter(inIds) },
        compare(gatedOf(second), knownFailures.filter(inIds)),
      );
      newFailures = [...newFailures.filter((e) => !inIds(e)), ...gatedConfirm.newFailures];
      stale = [...stale.filter((e) => !inIds(e)), ...gatedConfirm.stale];
      unstable = gatedConfirm.unstable;
      const snapshotConfirm = confirmDiff({ newFailures: snapshotFails.filter(inIds), stale: [] }, { newFailures: snapshotsOf(second).filter(inIds), stale: [] });
      snapshotFails = [...snapshotFails.filter((e) => !inIds(e)), ...snapshotConfirm.newFailures];
      unstable.push(...snapshotConfirm.unstable);
    }
  }
  if (seedOpts) {
    const flaky = unstable.filter((u) => u.kind === 'new').map((u) => u.entry);
    const flakyAt = pairUp(findings, flaky);
    const seedEntries = seedEntriesOf(findings.filter((_, i) => flakyAt[i] < 0), seedOpts, seedOpts.force ? knownFailures : []);
    for (const u of unstable) if (u.kind === 'stale' && pairUp([u.entry], seedEntries)[0] < 0) seedEntries.push(u.entry); // found by one walk only: keep it, it is not new next run
    return { kind: VERDICT_KINDS.SEED, code: 0, findings: allFindings(), seedEntries, unstable, snapshotFails };
  }
  const code = newFailures.length + stale.length + snapshotFails.length ? 1 : 0;
  return { kind: VERDICT_KINDS.JUDGED, code, findings: allFindings(), newFailures, stale, downgraded, retired, snapshotFails, unstable, confirmed, skipped, judged, acceptedCount: accepted.length, ignoredCount: ignored.length };
}
