// @ts-check
// The gate's result as text: one place turns a verdict (verdict.mjs, plain data) into result lines. No I/O.
import { addedSince, volatileEntries, RETIRED } from './ratchet.mjs';
import { VERDICT_KINDS, gatedOf } from './verdict.mjs';
import { fenced, clip, inert } from '../needs-human.mjs';
import { plural, ROLES, resultLine, section } from '../output.mjs';
import { SNAPSHOT_STATUS, LISTED_SNAPSHOT_STATUSES, snapshotSummary, missingSnapshotsNote } from '../walk/snapshot.mjs';
import { CHECK_NAMES, GATE_CHECKS } from '../walk/check-names.mjs';
import { H32_RULE } from '../html-validate-verdict.mjs';

/**
 * @typedef {import('../findings.mjs').Finding} Finding
 * @typedef {import('./ratchet.mjs').KnownFailure} KnownFailure
 * @typedef {import('../output.mjs').ResultLine} ResultLine
 * @typedef {import('./verdict.mjs').Unstable} Unstable
 * @typedef {import('../walk/result.mjs').FlowResult} FlowResult
 * @typedef {import('../walk/result.mjs').Group} Group
 * @typedef {{ results: import('../walk/snapshot.mjs').SnapshotResult[], orphans: string[], dir: string, update: boolean }} SnapshotContext
 * @typedef {{ groups: Group[], flows: FlowResult[], snapshots: SnapshotContext, knownFailuresPath: string, walked: boolean, linted?: boolean, lintSkipped?: import('./lint-readers.mjs').LintSkipped, knownFailures: KnownFailure[] | null, baseRef?: string, baseKnown?: KnownFailure[] | null | 'failed', configFlows?: string[], seedOpts?: import('./verdict.mjs').SeedOpts, newEntriesPath?: string }} Context  What the text needs besides the verdict (see `resultText`).
 */

/** @typedef {{ flow: string, checkpoint: string, rule: string, target: string }} Where  What every finding and known failure has: where a rule broke.
 * @typedef {Where & { id: string }} Entry */

/** One finding or entry. A target read from this run's page is fenced (page text; the full target is in findings.json and new-entries.json); a baseline entry's target stays whole (`whole`): a person finds the entry by it.
 * @param {Where} f @param {boolean} [whole] */
const line = (f, whole = false) => `  - ${f.rule} at ${f.flow} / ${f.checkpoint}: ${whole ? f.target : fenced(f.target)}`;
/** @param {Entry} f */
const lineWithId = (f) => `${line(f)} (id ${f.id})`;
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const fail = (text, opts) => resultLine(ROLES.FAIL, text, opts);
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const plain = (text, opts) => resultLine(ROLES.PLAIN, text, opts);
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const dim = (text, opts) => resultLine(ROLES.DIM, text, opts);
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const warn = (text, opts) => resultLine(ROLES.WARN, text, opts);
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const heading = (text, opts) => resultLine(ROLES.HEADING, text, opts);
/** @param {string} text @param {Partial<ResultLine>} [opts] */
const pass = (text, opts) => resultLine(ROLES.PASS, text, opts);
/** @param {number} code @param {string} text */
const verdictLine = (code, text) => resultLine(code ? ROLES.FAIL : ROLES.PASS, text);
const verboseHint = () => plain('  Run with --verbose to see their ids and selectors.', { view: 'brief' });
/** @param {Group} g */
const stateLabel = (g) => g.state ?? 'base';

/** Count by rule, most frequent first: what a person reads before seeding for real.
 * @param {KnownFailure[]} entries */
export function seedSummary(entries) {
  const counts = new Map();
  for (const e of entries) counts.set(e.rule, (counts.get(e.rule) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([rule, n]) => `  ${String(n).padStart(4)}  ${rule}`);
  const flows = new Map();
  for (const e of entries) flows.set(e.flow, (flows.get(e.flow) ?? 0) + 1);
  const flowRow = [...flows].sort((a, b) => a[0].localeCompare(b[0])).map(([flow, n]) => `${flow} ${n}`).join(', ');
  return `Seed summary: ${plural(entries.length, 'required finding')} in ${plural(counts.size, 'rule')}\n${rows.join('\n')}${rows.length ? '\n' : ''}Flows: ${flowRow || 'none'}\n`;
}

/** One heading per state group: its flows with their gated finding counts (one line when none was walked), and an error line when the group failed.
 * @param {Group[]} groups @param {FlowResult[]} results @returns {ResultLine[]} */
export function groupLines(groups, results) {
  const byFlow = new Map(results.map((r) => [r.flow, gatedOf([r]).length]));
  return groups.flatMap((g) => [
    heading(g.flows.some((id) => byFlow.has(id))
      ? `State ${stateLabel(g)}: ${g.flows.map((id) => `${id} (${byFlow.has(id) ? byFlow.get(id) : 'not walked'})`).join(', ')}`
      : `State ${stateLabel(g)}: not walked, ${plural(g.flows.length, 'flow')}`),
    ...(g.error ? [fail(`  error: ${g.error}`)] : []),
  ]);
}

/** Entries seen in only one of the two walks: listed, never failing. The selector shows only in the full detail.
 * @param {Unstable[]} unstable @returns {ResultLine[]} */
export function unstableLines(unstable) {
  if (!unstable.length) return [];
  return section([warn(`Unstable (${unstable.length}): seen in only one of two walks, so not failing. Look again if they keep coming back.`),
    ...unstable.flatMap(({ kind, entry: e }) => {
      const text = `  - ${kind === 'new' ? 'new' : 'stale'} ${e.rule} at ${e.flow} / ${e.checkpoint}`;
      return [plain(text, { view: 'brief' }), plain(`${text}: ${kind === 'stale' ? e.target : fenced(e.target)}`, { view: 'full' })];
    })]);
}

/** Entries by rule, one row per rule (most first) with the count and where it occurs; each entry's id and selector in the full detail.
 * @param {Entry[]} entries @returns {ResultLine[]} */
function ruleRows(entries) {
  const byRule = new Map();
  for (const e of entries) byRule.set(e.rule, [...(byRule.get(e.rule) ?? []), e]);
  /** @param {Entry[]} es @param {(e: Entry) => string} pick */
  const distinct = (es, pick) => [...new Set(es.map(pick))].sort();
  /** @param {Entry[]} es */
  const where = (es) => { const spots = distinct(es, (e) => `${e.flow} / ${e.checkpoint}`); return (spots.length === 1 ? spots : distinct(es, (e) => e.flow)).join(', '); };
  return [...byRule].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).flatMap(([rule, es]) => [
    plain(`  - ${rule}: ${es.length} (${where(es)})`),
    ...es.map((/** @type {Entry} */ e) => plain(`      ${e.id} at ${e.flow} / ${e.checkpoint}: ${fenced(e.target)}`, { view: 'full' })),
  ]);
}

/** Known failures that match on a position or state selector, one line per rule (most first) and where it occurs; ids and selectors in the full detail.
 * @param {KnownFailure[]} knownFailures @returns {ResultLine[]} */
export function volatileLines(knownFailures) {
  const entries = volatileEntries(knownFailures);
  if (!entries.length) return [];
  const total = entries.length;
  return section([
    warn(`${plural(total, 'known failure')} ${total === 1 ? 'uses' : 'use'} a position or state selector, so a markup change can stop ${total === 1 ? 'it' : 'them'} matching:`),
    ...ruleRows(entries),
    verboseHint(),
  ]);
}

/** The state groups as one section; nothing for an unmanaged walk.
 * @param {Group[]} groups @param {FlowResult[]} flows @returns {ResultLine[]} */
const groupSection = (groups, flows) => (groups.length ? section(groupLines(groups, flows)) : []);

/** The text of a gate that produced no valid result: the problems, then the closing lines. `notes` go before "No valid result".
 * @param {string} title @param {string[]} problems @param {string} closingText @param {ResultLine[]} [notes] @returns {ResultLine[]} */
const couldNotFinish = (title, problems, closingText, notes = []) => [
  ...section([fail(title), ...problems.map((p) => plain(`  - ${p}`))]),
  ...section([...notes, plain('No valid result, so the gate fails. It never passes silently.'), fail(closingText)])];

/** The problems of a walk or a lint report, under the state groups: the gate could not finish.
 * @param {Group[]} groups @param {FlowResult[]} flows @param {string[]} problems @returns {ResultLine[]} */
export function problemLines(groups, flows, problems) {
  return [...groupSection(groups, flows),
    ...couldNotFinish(`Gate could not finish: ${plural(problems.length, 'problem')}.`, problems, `COULD NOT FINISH: ${plural(problems.length, 'problem')}.`,
      [plain('Known failures were not compared, because of the problems above.')])];
}

/** @param {Finding[]} fails @param {string} heading @returns {ResultLine[]} */
const snapshotDifferences = (fails, heading) => (fails.length ? section([fail(`ARIA snapshot differences (${fails.length}): ${heading}`),
  ...fails.map((x) => plain(`  - ${x.checkpoint} at ${x.flow} (${fenced(x.target)}):\n${x.message.split('\n').map((l) => `    ${inert(clip(l, 200))}`).join('\n')}`))]) : []);

/** Snapshots written this run, the summary under --update-snapshots, and the note when there are no snapshot files.
 * @param {SnapshotContext} snapshots @returns {ResultLine[]} */
function snapshotLines({ results: snapshotResults, update: updateSnapshots, dir: snapshotsDir }) {
  const written = [...snapshotResults.filter((s) => LISTED_SNAPSHOT_STATUSES.includes(s.status)).map((x) => plain(`Snapshot ${x.status}: ${x.file}`)),
    ...(updateSnapshots && snapshotResults.length ? [plain(snapshotSummary(snapshotResults))] : [])];
  const skipped = snapshotResults.some((s) => s.status === SNAPSHOT_STATUS.SKIPPED)
    ? section([dim(`No ARIA snapshots in ${snapshotsDir}: snapshot compare skipped (write them with --update-snapshots)`)]) : [];
  const noBaseline = missingSnapshotsNote(snapshotResults);
  return [...section(written), ...(noBaseline ? section([dim(noBaseline)]) : []), ...skipped];
}

/** @param {string[]} orphans @returns {ResultLine[]} */
const orphanLines = (orphans) => (orphans.length ? section([warn(`Orphan snapshot files (${orphans.length}): no step produces them, not failing. Delete them, or run with --update-snapshots --prune-snapshots.`), ...orphans.map((f) => plain(`  - ${f}`))]) : []);
/** One line when the lint reader dropped messages about rules of plugins the gate-only config doesn't load. Not a finding, no effect on the exit code.
 * @param {import('./lint-readers.mjs').LintSkipped | undefined} skipped @returns {ResultLine[]} */
const lintSkippedLines = (skipped) => (skipped?.count
  ? section([dim(`Skipped ${plural(skipped.count, 'lint message')} about rules ${skipped.plugins.length ? `from plugins this config doesn't load (${skipped.plugins.join(', ')})` : "this config doesn't know"}.`)]) : []);
/** @param {boolean} walked @returns {ResultLine[]} */
const lintOnlyLines = (walked) => (walked ? [] : section([dim('Lint only: the browser walk was not run.')]));
/** @param {string} path */
const pasteReady = (path) => section([plain(`Paste-ready entries for the new findings (fill in each reason): ${path}`)]);
/** Which checks the gate ran and which only `a11y walk` runs, so a clean gate is not read as a clean walk. Built from the walk's constants.
 * @param {Context} c @returns {ResultLine[]} */
const checksLine = (c) => {
  const ran = c.walked ? GATE_CHECKS : [];
  const notRun = CHECK_NAMES.filter((n) => !ran.includes(n)).sort();
  return section([dim(`Checks run: ${[...[...ran].sort(), ...(c.linted ? ['lint'] : [])].join(', ') || 'none'}. Not run in the gate: ${notRun.join(', ')} (run \`a11y walk\`).`)]);
};
/** @param {number} code @param {string} text */
const closing = (code, text) => section([dim('Automated checks cover only part of the problem; this gate is not proof of accessibility.'), verdictLine(code, text)]);

/** @param {import('./verdict.mjs').Seeded} v @param {Context & { seedOpts: import('./verdict.mjs').SeedOpts }} c @returns {ResultLine[]} */
function seedText({ seedEntries: entries, unstable, snapshotFails }, c) {
  const { groups, flows, seedOpts, lintSkipped } = c;
  const [title, ...rest] = seedSummary(entries).trimEnd().split('\n');
  const known = plural(entries.length, 'known failure');
  return [...groupSection(groups, flows), ...section([heading(title), plain(rest.join('\n'))]), ...volatileLines(entries), ...unstableLines(unstable), ...lintSkippedLines(lintSkipped), ...checksLine(c),
    ...(seedOpts.dryRun ? section([pass(`DRY RUN: ${known} would be seeded, nothing written. ${seedOpts.file} is unchanged.`)])
      : section([plain(`Seeded ${known} into ${seedOpts.file}. Give each a reason and a ticket.`),
        ...(snapshotFails.length ? [warn(`${plural(snapshotFails.length, 'ARIA snapshot difference')} ${snapshotFails.length === 1 ? 'was' : 'were'} not seeded: accept them with --update-snapshots.`)] : []),
        pass(`SEEDED: ${known}.`)]))];
}

/** @param {import('./verdict.mjs').Report} v @param {Context} c @returns {ResultLine[]} */
function reportText({ code, required, others, snapshotFails }, c) {
  const out = [...groupSection(c.groups, c.flows)];
  if (required.length) out.push(...section([heading(`Found ${plural(required.length, 'required finding')} in ${plural(new Set(required.map((f) => f.rule)).size, 'rule')}:`), ...ruleRows(required),
    verboseHint()]));
  const counts = Object.entries(others).filter(([, n]) => n).map(([severity, n]) => `${n} ${severity}`);
  out.push(...section([plain(counts.length ? `Also found: ${counts.join(', ')} (not required).` : 'No recommended, optional or needs-human findings.')]),
    ...snapshotDifferences(snapshotFails, 'fix the page, or accept the change with --update-snapshots and review the file in the PR.'),
    ...snapshotLines(c.snapshots), ...orphanLines(c.snapshots.orphans),
    ...section([plain(`No known-failures file at ${c.knownFailuresPath}, so nothing was compared. To start a ratchet: preview with --seed --dry-run, then run with --seed.`)]),
    ...lintSkippedLines(c.lintSkipped), ...lintOnlyLines(c.walked), ...checksLine(c));
  const tally = [`${required.length} required`, ...Object.entries(others).map(([severity, n]) => `${n} ${severity}`), ...(snapshotFails.length ? [`${snapshotFails.length} snapshot`] : [])].join(', ');
  return [...out, ...closing(code, `FOUND: ${tally}.`)];
}

/** `1 known failure is` / `3 known failures are`, and the `it` / `them` for removing. @param {unknown[]} list */
const failures = (list) => ({ count: list.length === 1 ? '1 known failure is' : `${list.length} known failures are`, them: list.length === 1 ? 'it' : 'them' });

/** The warning for each group of retired entries (`RETIRED` in ratchet.mjs): `head` is the headline for the group and the file, `row` an optional tail on each entry's line. */
/** @type {Readonly<{ [K in (typeof RETIRED)[keyof typeof RETIRED]]: { head: (list: any[], path: string) => string, row?: (f: any) => string } }>} */
const RETIRED_TEXT = Object.freeze({
  [RETIRED.AXE]: Object.freeze({
    head: (/** @type {{ rule: string, axe: string }[]} */ list, /** @type {string} */ path) => { const { count, them } = failures(list); return `${count} for ${list.length === 1 ? 'a rendered-html rule' : 'rendered-html rules'} now left to axe (${[...new Set(list.map((f) => `${f.rule} → ${f.axe}`))].join(', ')}): remove ${them} from ${path}.`; },
    row: (/** @type {{ axe: string }} */ f) => ` (now axe ${f.axe})`,
  }),
  [RETIRED.H32]: Object.freeze({
    head: (/** @type {unknown[]} */ list, /** @type {string} */ path) => { const { count, them } = failures(list); return `${count} for ${H32_RULE} (a form with no submit button), which is now a needs-human item and none for a form with no field a person can change: remove ${them} from ${path}.`; },
  }),
  [RETIRED.KEYBOARD_TRAP]: Object.freeze({
    head: (/** @type {unknown[]} */ list, /** @type {string} */ path) => { const { count, them } = failures(list); return `${count} for keyboard-trap no longer found; the keyboard-trap check changed (radio groups count once, focus that reaches the browser is no trap): remove ${them} from ${path}.`; },
  }),
  [RETIRED.NOSCRIPT]: Object.freeze({
    head: (/** @type {unknown[]} */ list, /** @type {string} */ path) => { const { count, them } = failures(list); return `${count} for content inside <noscript>, now one needs-human item per page: remove ${them} from ${path}.`; },
  }),
});

/** @param {import('./verdict.mjs').Judged} v @param {Context} c @returns {ResultLine[]} */
function judgedText({ code, newFailures, stale, downgraded, retired, snapshotFails, unstable, confirmed, skipped, judged, acceptedCount, ignoredCount }, c) {
  const out = [...groupSection(c.groups, c.flows)];
  if (confirmed.length) out.push(...section([plain(`Confirmed by a second walk of: ${confirmed.join(', ')}.`)]));
  if (newFailures.length) out.push(...section([fail(`New required failures (${newFailures.length}): fix them, or add to known-failures with a reason and ticket.`), ...newFailures.map((f) => plain(lineWithId(f)))]));
  out.push(...snapshotDifferences(snapshotFails, 'not known failures. Fix the page, or accept the change with --update-snapshots and review the file in the PR.'),
    ...snapshotLines(c.snapshots), ...orphanLines(c.snapshots.orphans));
  if (stale.length) out.push(...section([fail(`Stale entries (${stale.length}): no longer found. Remove them from known-failures.`), ...stale.map((f) => plain(line(f, true)))]));
  if (downgraded.length) out.push(...section([warn(`${downgraded.length === 1 ? '1 known failure is no longer required' : `${downgraded.length} known failures are no longer required`} (now needs a person, recommended or optional: the severity is on each line): ${downgraded.length === 1 ? 'it no longer gates' : 'they no longer gate'}; remove ${downgraded.length === 1 ? 'it' : 'them'} from ${c.knownFailuresPath}.`), ...downgraded.map((f) => plain(`${line(f, true)} (now ${f.severity})`))]));
  for (const why of Object.values(RETIRED)) {
    const group = retired.filter((f) => f.why === why);
    if (group.length) out.push(...section([warn(RETIRED_TEXT[why].head(group, c.knownFailuresPath)), ...group.map((f) => plain(`${line(f, true)}${RETIRED_TEXT[why].row?.(f) ?? ''}`))]));
  }
  out.push(...unstableLines(unstable), ...volatileLines(judged));
  if (skipped.length) {
    /** @param {KnownFailure} e */
    const inConfig = (e) => !c.configFlows || e.flow === 'static' || c.configFlows.includes(e.flow);
    const a = skipped.filter(inConfig).length;
    out.push(...section([dim(`Not judged in this run: ${plural(skipped.length, 'entry', 'entries')} (${a} from flows not walked, ${skipped.length - a} from flows not in the config).`)]));
  }
  if (c.baseRef && c.baseKnown === 'failed') out.push(...section([warn(`Couldn't compare known failures with ${c.baseRef}.`)]));
  else if (c.baseRef && c.baseKnown !== undefined) {
    // knownFailures is set for a JUDGED verdict (no file means REPORT); baseKnown is not 'failed' here, the branch above handles it
    const added = addedSince(/** @type {KnownFailure[]} */ (c.knownFailures), /** @type {KnownFailure[] | null} */ (c.baseKnown));
    if (added.length) out.push(...section([plain(`Added to known failures since ${c.baseRef}: ${added.length}`), ...added.map((e) => plain(`  - ${e.id}: ${e.reason || '(no reason)'}`))]));
  }
  out.push(...lintSkippedLines(c.lintSkipped), ...lintOnlyLines(c.walked), ...checksLine(c), ...(newFailures.length && c.newEntriesPath ? pasteReady(c.newEntriesPath) : []));
  return [...out, ...closing(code, `${code ? 'FAILED' : 'PASSED'}: ${newFailures.length} new, ${stale.length} stale, ${snapshotFails.length} snapshot, ${acceptedCount} known, ${ignoredCount} not gated (recommended / optional / needs-human).`)];
}

/**
 * The result lines ([{ role, text, gap?, view? }], see output.mjs) of a verdict. context: groups and flows (the state groups and the walk's results),
 * snapshots ({ results, orphans, dir, update }), knownFailuresPath, walked (a browser walk ran), knownFailures, baseRef,
 * baseKnown, configFlows, seedOpts (for a SEED verdict) and newEntriesPath (where the paste-ready entries are written).
 * The paste-ready line goes before the closing sentence, only when the verdict has new findings and a path is given.
 * @param {import('./verdict.mjs').Verdict} v @param {Context} context @returns {ResultLine[]}
 */
export function resultText(v, context) {
  switch (v.kind) {
    case VERDICT_KINDS.REFUSED: return [
      fail(`Not seeding: ${v.file} already has ${plural(v.entries, 'entry', 'entries')}. Use --force to overwrite them (their reasons and tickets are lost).`),
      fail(`COULD NOT FINISH: not seeding, nothing was written (${plural(v.entries, 'existing entry', 'existing entries')}).`)];
    case VERDICT_KINDS.CONFIRM_FAILED: return [...groupSection(context.groups, context.flows),
      ...couldNotFinish(`Gate could not finish: the second walk (${v.ids.join(', ')}) failed.`, v.problems, `COULD NOT FINISH: the second walk failed (${plural(v.problems.length, 'problem')}).`)];
    case VERDICT_KINDS.SEED: return seedText(v, /** @type {Context & { seedOpts: import('./verdict.mjs').SeedOpts }} */ (context)); // a SEED verdict only exists when seeding
    case VERDICT_KINDS.REPORT: return reportText(v, context);
    case VERDICT_KINDS.JUDGED: return judgedText(v, context);
    default: throw new Error(`unknown verdict kind ${/** @type {{ kind: string }} */ (v).kind}`);
  }
}
