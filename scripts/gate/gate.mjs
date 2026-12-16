#!/usr/bin/env node
// Failure-baseline gate. Usage: see README.md in this folder.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { runIfMain } from '../cli.mjs';
import { seed, addedSince, volatileEntries } from './ratchet.mjs';
import { GATE_SOURCES, VERDICT_KINDS, gatedOf, gatedFindings, snapshotsOf, verdict } from './verdict.mjs';
import { readLintReportFiles } from './lint-readers.mjs';
import { FULL_SHA, expandKit, kitSource } from '../kit.mjs';
import { managedStack, walkPerState } from './stack.mjs';
import { anchored } from '../clock.mjs';
import { plural, reporter, styler, useColor, LEVEL, LEVEL_OPTIONS, levelOf, ROLES, resultLine, section, colorLines, linesText } from '../output.mjs';
import { stackProgress } from './progress.mjs';
import { loadConfig, selectFlows, lintEnabled } from '../config.mjs';
import { SNAPSHOT_STATUS, ciRefusal, snapshotSummary } from '../walk/snapshot.mjs';

export { GATE_SOURCES };

/** Count by rule, most frequent first: what a person reads before seeding for real. */
export function seedSummary(entries) {
  const counts = new Map();
  for (const e of entries) counts.set(e.rule, (counts.get(e.rule) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([rule, n]) => `  ${String(n).padStart(4)}  ${rule}`);
  const flows = new Map();
  for (const e of entries) flows.set(e.flow, (flows.get(e.flow) ?? 0) + 1);
  const flowRow = [...flows].sort((a, b) => a[0].localeCompare(b[0])).map(([flow, n]) => `${flow} ${n}`).join(', ');
  return `Seed summary: ${plural(entries.length, 'required finding')} in ${plural(counts.size, 'rule')}\n${rows.join('\n')}${rows.length ? '\n' : ''}Flows: ${flowRow || 'none'}\n`;
}

/** Exit-2 reason when the config says the project lints but no report was given. `config` is a loaded one (see config.mjs). */
export function lintMissing(config, lintPaths) {
  if (!lintEnabled(config) || lintPaths.length) return null;
  const { tool, command } = config.stack.lint;
  const shown = FULL_SHA.test(config.kit?.commit ?? '') ? expandKit(command, config.kit.commit, kitSource(config)) : command; // `<a11y>` becomes the pinned command
  return `the config says the project lints with ${tool} but no --lint <report> was given (run \`${shown}\` to produce one)`;
}

const outcome = (code, findings, lines, extra) => ({ code, findings, ...extra, lines, output: linesText(lines) }); // output: the full detail, as in result.txt

const line = (f) => `  - ${f.rule} at ${f.flow} / ${f.checkpoint}: ${f.target}`;
const lineWithId = (f) => `${line(f)} (id ${f.id})`;

/** Paste-ready known-failure entries for findings, with an empty reason. */
export const newEntries = (findings, today = new Date().toISOString().slice(0, 10)) => seed(findings, { reason: '', ticket: '', today });

/** known-failures at a git ref: array, null when the file is absent there, or 'failed' for any other git error. */
export function knownFailuresAt(ref, path, git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) {
  try { return JSON.parse(git(['show', `${ref}:${path}`])); } catch (e) {
    const msg = String(e.stderr ?? e.message);
    return /exists on disk, but not in|does not exist in|path .* does not exist|Path '.*' does not exist/i.test(msg) ? null : 'failed';
  }
}

/** A walk returns the results (unmanaged) or { results, groups } (managed, per data state). */
const asWalk = (w) => (Array.isArray(w) ? { results: w, groups: [] } : { results: w?.results, groups: w?.groups ?? [] });
const stateLabel = (g) => g.state ?? 'base';

/** One heading per state group: its flows with their gated finding counts (one line when none was walked), and an error line when the group failed. */
export function groupLines(groups, results) {
  const byFlow = new Map(results.map((r) => [r.flow, gatedOf([r]).length]));
  return groups.flatMap((g) => [
    resultLine(ROLES.HEADING, g.flows.some((id) => byFlow.has(id))
      ? `State ${stateLabel(g)}: ${g.flows.map((id) => `${id} (${byFlow.has(id) ? byFlow.get(id) : 'not walked'})`).join(', ')}`
      : `State ${stateLabel(g)}: not walked, ${plural(g.flows.length, 'flow')}`),
    ...(g.error ? [resultLine(ROLES.FAIL, `  error: ${g.error}`)] : []),
  ]);
}

/** Problems of one walk: a failed group, a flow with errors, no findings list or no scan checkpoint. */
function walkProblems({ results, groups }) {
  const problems = groups.filter((g) => g.error).map((g) => g.error);
  if (!Array.isArray(results) || (!results.length && !problems.length)) throw new Error('the walk returned no flows');
  for (const r of results) {
    const look = `run \`a11y walk --flow ${r.flow}\` and open its summary.md in the evidence folder to see the step`;
    if (r.errors?.length) problems.push(...r.errors.map((e, i) => `${r.flow}: ${e}${i ? '' : `\n    ${look}`}`));
    else if (!Array.isArray(r.findings)) problems.push(`the walk of "${r.flow}" returned no findings list`);
    else if (!r.checkpoints?.length) problems.push(`the walk of "${r.flow}" reached no scan checkpoint: ${look}`);
  }
  return problems;
}

/**
 * Pure core: validates the walks, asks verdict() for the decision, renders the text. No file is written.
 * walk() -> [{ flow, findings, checkpoints }] (omit for a lint-only gate); lint() -> findings[] (omit when lint was not asked
 * for). walk() may also return { results, groups }. confirm(flowIds) walks just those flows again, to confirm differences
 * before they fail (see README).
 * Returns { code, findings, output, lines, newEntries?, seedEntries? }; `lines` is the result as [{ role, text, gap?, view? }] (ROLES in output.mjs; `view` marks lines of one detail level only),
 * `output` its full detail as text: code 0 pass, 1 a new `required` finding or a stale entry,
 * 2 a tool produced no valid result (a flow failed, a state's stack failed, a report is missing or invalid, a seed refused).
 * knownFailures null (no file on disk) and no --seed: report mode, nothing is compared (REPORT in verdict.mjs).
 * newEntries: paste-ready entries for new findings. seedEntries: only on a real seed; the caller writes the seed file
 * (a dry run returns none).
 */
export async function runGate({ walk, confirm, lint, knownFailures = [], seed: seedOpts, baseRef, baseKnown, configFlows, updateSnapshots = false, snapshotsDir = 'docs.snapshots', knownFailuresPath }) {
  let flows = [], groups = [], lintFindings = [];
  const problems = [];
  if (!walk && !lint) problems.push('nothing to check: no walk and no lint report');
  if (walk) {
    try {
      const w = asWalk(await walk());
      flows = Array.isArray(w.results) ? w.results : [];
      groups = w.groups;
      problems.push(...walkProblems(w));
    } catch (e) { flows = []; problems.push(e.message); }
  }
  if (lint) { // always runs: a failed walk must not hide a broken lint report
    try {
      lintFindings = lint();
      if (!Array.isArray(lintFindings)) throw new Error('the lint report has no findings list');
    } catch (e) { lintFindings = []; problems.push(...(e.problems ?? [e.message])); }
  }
  const groupText = groups.length ? section(groupLines(groups, flows)) : [];
  if (problems.length) {
    const partial = [...gatedFindings(flows, lintFindings), ...snapshotsOf(flows)];
    return outcome(2, partial, [...groupText,
      ...section([resultLine(ROLES.FAIL, `Gate could not finish: ${plural(problems.length, 'problem')}.`), ...problems.map((p) => resultLine(ROLES.PLAIN, `  - ${p}`))]),
      ...section([resultLine(ROLES.PLAIN, 'Known failures were not compared, because of the problems above.'),
        resultLine(ROLES.PLAIN, 'No valid result, so the gate fails. It never passes silently.'),
        resultLine(ROLES.FAIL, `COULD NOT FINISH: ${plural(problems.length, 'problem')}.`)])]);
  }
  const snapshotResults = flows.flatMap((r) => r.snapshots ?? []);
  const orphans = flows.flatMap((r) => r.orphans ?? []);
  const noSnapshots = snapshotResults.some((s) => s.status === SNAPSHOT_STATUS.SKIPPED);
  const skippedLine = noSnapshots ? section([resultLine(ROLES.DIM, `No ARIA snapshots in ${snapshotsDir}: snapshot compare skipped (write them with --update-snapshots)`)]) : [];
  const secondWalk = confirm && (async (ids) => { // the verdict only sees valid results: any problem is thrown
    const second = asWalk(await confirm(ids));
    const secondProblems = walkProblems(second);
    const got = new Set((second.results ?? []).map((r) => r.flow));
    for (const id of ids) if (!got.has(id)) secondProblems.push(`the second walk returned no result for flow "${id}"`);
    if (secondProblems.length) throw Object.assign(new Error(secondProblems.join('; ')), { problems: secondProblems });
    return second.results;
  });
  const result = await verdict({ flows, lintFindings, linted: Boolean(lint), knownFailures, seed: seedOpts, confirm: secondWalk });
  const { kind, code, findings } = result;
  if (kind === VERDICT_KINDS.REFUSED) {
    return outcome(code, findings, [
      resultLine(ROLES.FAIL, `Not seeding: ${result.file} already has ${plural(result.entries, 'entry', 'entries')}. Use --force to overwrite them (their reasons and tickets are lost).`),
      resultLine(ROLES.FAIL, `COULD NOT FINISH: not seeding, nothing was written (${plural(result.entries, 'existing entry', 'existing entries')}).`)]);
  }
  if (kind === VERDICT_KINDS.CONFIRM_FAILED) {
    const { ids, problems: secondProblems } = result;
    return outcome(code, findings, [...groupText,
      ...section([resultLine(ROLES.FAIL, `Gate could not finish: the second walk (${ids.join(', ')}) failed.`), ...secondProblems.map((p) => resultLine(ROLES.PLAIN, `  - ${p}`))]),
      ...section([resultLine(ROLES.PLAIN, 'No valid result, so the gate fails. It never passes silently.'),
        resultLine(ROLES.FAIL, `COULD NOT FINISH: the second walk failed (${plural(secondProblems.length, 'problem')}).`)])]);
  }
  if (kind === VERDICT_KINDS.SEED) {
    const { seedEntries: entries, unstable, snapshotFails } = result;
    const [title, ...rest] = seedSummary(entries).trimEnd().split('\n');
    const head = [...groupText, ...section([resultLine(ROLES.HEADING, title), resultLine(ROLES.PLAIN, rest.join('\n'))]), ...volatileLines(entries), ...unstableLines(unstable)];
    const known = plural(entries.length, 'known failure');
    if (seedOpts.dryRun) return outcome(code, findings, [...head, ...section([resultLine(ROLES.PASS, `DRY RUN: ${known} would be seeded, nothing written. ${seedOpts.file} is unchanged.`)])]);
    return outcome(code, findings, [...head,
      ...section([resultLine(ROLES.PLAIN, `Seeded ${known} into ${seedOpts.file}. Give each a reason and a ticket.`),
        ...(snapshotFails.length ? [resultLine(ROLES.WARN, `${plural(snapshotFails.length, 'ARIA snapshot difference')} ${snapshotFails.length === 1 ? 'was' : 'were'} not seeded: accept them with --update-snapshots.`)] : []),
        resultLine(ROLES.PASS, `SEEDED: ${known}.`)])], { seedEntries: entries });
  }
  if (kind === VERDICT_KINDS.REPORT) return reportOutcome({ result, groupText, skippedLine, snapshotResults, orphans, knownFailuresPath: knownFailuresPath ?? 'the known-failures file', walked: Boolean(walk) });
  if (kind !== VERDICT_KINDS.JUDGED) throw new Error(`unknown verdict kind ${kind}`);
  const { newFailures, stale, snapshotFails, unstable, confirmed, skipped, judged, acceptedCount, ignoredCount } = result;
  const out = [...groupText];
  if (confirmed.length) out.push(...section([resultLine(ROLES.PLAIN, `Confirmed by a second walk of: ${confirmed.join(', ')}.`)]));
  if (newFailures.length) out.push(...section([resultLine(ROLES.FAIL, `New required failures (${newFailures.length}): fix them, or add to known-failures with a reason and ticket.`), ...newFailures.map((f) => resultLine(ROLES.PLAIN, lineWithId(f)))]));
  if (snapshotFails.length) out.push(...section([resultLine(ROLES.FAIL, `ARIA snapshot differences (${snapshotFails.length}): not known failures. Fix the page, or accept the change with --update-snapshots and review the file in the PR.`), ...snapshotFails.map((x) => resultLine(ROLES.PLAIN, `  - ${x.checkpoint} at ${x.flow} (${x.target}):\n${x.message.split('\n').map((l) => `    ${l}`).join('\n')}`))]));
  const written = [...snapshotResults.filter((s) => ![SNAPSHOT_STATUS.SAME, SNAPSHOT_STATUS.SKIPPED].includes(s.status)).map((x) => resultLine(ROLES.PLAIN, `Snapshot ${x.status}: ${x.file}`)),
    ...(updateSnapshots && snapshotResults.length ? [resultLine(ROLES.PLAIN, snapshotSummary(snapshotResults))] : [])];
  out.push(...section(written), ...skippedLine);
  if (orphans.length) out.push(...section([resultLine(ROLES.WARN, `Orphan snapshot files (${orphans.length}): no step produces them, not failing. Delete them, or run with --update-snapshots --prune-snapshots.`), ...orphans.map((f) => resultLine(ROLES.PLAIN, `  - ${f}`))]));
  if (stale.length) out.push(...section([resultLine(ROLES.FAIL, `Stale entries (${stale.length}): no longer found. Remove them from known-failures.`), ...stale.map((f) => resultLine(ROLES.PLAIN, line(f)))]));
  out.push(...unstableLines(unstable), ...volatileLines(judged));
  if (skipped.length) {
    const inConfig = (e) => !configFlows || e.flow === 'static' || configFlows.includes(e.flow);
    const a = skipped.filter(inConfig).length;
    out.push(...section([resultLine(ROLES.DIM, `Not judged in this run: ${plural(skipped.length, 'entry', 'entries')} (${a} from flows not walked, ${skipped.length - a} from flows not in the config).`)]));
  }
  if (baseRef && baseKnown === 'failed') out.push(...section([resultLine(ROLES.WARN, `Couldn't compare known failures with ${baseRef}.`)]));
  else if (baseRef && baseKnown !== undefined) {
    const added = addedSince(knownFailures, baseKnown);
    if (added.length) out.push(...section([resultLine(ROLES.PLAIN, `Added to known failures since ${baseRef}: ${added.length}`), ...added.map((e) => resultLine(ROLES.PLAIN, `  - ${e.id}: ${e.reason || '(no reason)'}`))]));
  }
  if (!walk) out.push(...section([resultLine(ROLES.DIM, 'Lint only: the browser walk was not run.')]));
  out.push(...section([resultLine(ROLES.DIM, 'Automated checks cover only part of the problem; this gate is not proof of accessibility.'),
    resultLine(code ? ROLES.FAIL : ROLES.PASS, `${code ? 'FAILED' : 'PASSED'}: ${newFailures.length} new, ${stale.length} stale, ${snapshotFails.length} snapshot, ${acceptedCount} known, ${ignoredCount} not gated (recommended / optional / needs-human).`)]));
  return outcome(code, findings, out, { newEntries: newEntries(newFailures) });
}

/** Entries seen in only one of the two walks: listed, never failing. The selector shows only in the full detail. */
export function unstableLines(unstable) {
  if (!unstable.length) return [];
  return section([resultLine(ROLES.WARN, `Unstable (${unstable.length}): seen in only one of two walks, so not failing. Look again if they keep coming back.`),
    ...unstable.flatMap(({ kind, entry: e }) => {
      const text = `  - ${kind === 'new' ? 'new' : 'stale'} ${e.rule} at ${e.flow} / ${e.checkpoint}`;
      return [resultLine(ROLES.PLAIN, text, { view: 'brief' }), resultLine(ROLES.PLAIN, `${text}: ${e.target}`, { view: 'full' })];
    })]);
}

/** Entries by rule, one row per rule (most first) with the count and where it occurs; each entry's id and selector in the full detail. */
function ruleRows(entries) {
  const byRule = new Map();
  for (const e of entries) byRule.set(e.rule, [...(byRule.get(e.rule) ?? []), e]);
  const distinct = (es, pick) => [...new Set(es.map(pick))].sort();
  const where = (es) => { const spots = distinct(es, (e) => `${e.flow} / ${e.checkpoint}`); return (spots.length === 1 ? spots : distinct(es, (e) => e.flow)).join(', '); };
  return [...byRule].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).flatMap(([rule, es]) => [
    resultLine(ROLES.PLAIN, `  - ${rule}: ${es.length} (${where(es)})`),
    ...es.map((e) => resultLine(ROLES.PLAIN, `      ${e.id} at ${e.flow} / ${e.checkpoint}: ${e.target}`, { view: 'full' })),
  ]);
}

/** Known failures that match on a position or state selector, one line per rule (most first) and where it occurs; ids and selectors in the full detail. */
export function volatileLines(knownFailures) {
  const entries = volatileEntries(knownFailures);
  if (!entries.length) return [];
  const total = entries.length;
  return section([
    resultLine(ROLES.WARN, `${plural(total, 'known failure')} ${total === 1 ? 'uses' : 'use'} a position or state selector, so a markup change can stop ${total === 1 ? 'it' : 'them'} matching:`),
    ...ruleRows(entries),
    resultLine(ROLES.PLAIN, '  Run with --verbose to see their ids and selectors.', { view: 'brief' }),
  ]);
}

/** Report mode (no known-failures file): the required findings as found, grouped by rule; nothing is compared, so nothing is stale or new. */
function reportOutcome({ result, groupText, skippedLine, snapshotResults, orphans, knownFailuresPath, walked }) {
  const { code, findings, required, others, snapshotFails } = result;
  const out = [...groupText];
  if (required.length) out.push(...section([resultLine(ROLES.HEADING, `Found ${plural(required.length, 'required finding')} in ${plural(new Set(required.map((f) => f.rule)).size, 'rule')}:`), ...ruleRows(required),
    resultLine(ROLES.PLAIN, '  Run with --verbose to see their ids and selectors.', { view: 'brief' })]));
  const counts = Object.entries(others).filter(([, n]) => n).map(([severity, n]) => `${n} ${severity}`);
  out.push(...section([resultLine(ROLES.PLAIN, counts.length ? `Also found: ${counts.join(', ')} (not required).` : 'No recommended, optional or needs-human findings.')]));
  if (snapshotFails.length) out.push(...section([resultLine(ROLES.FAIL, `ARIA snapshot differences (${snapshotFails.length}): fix the page, or accept the change with --update-snapshots and review the file in the PR.`), ...snapshotFails.map((x) => resultLine(ROLES.PLAIN, `  - ${x.checkpoint} at ${x.flow} (${x.target}):\n${x.message.split('\n').map((l) => `    ${l}`).join('\n')}`))]));
  const written = snapshotResults.filter((s) => ![SNAPSHOT_STATUS.SAME, SNAPSHOT_STATUS.SKIPPED].includes(s.status));
  out.push(...section(written.map((x) => resultLine(ROLES.PLAIN, `Snapshot ${x.status}: ${x.file}`))), ...skippedLine);
  if (orphans.length) out.push(...section([resultLine(ROLES.WARN, `Orphan snapshot files (${orphans.length}): no step produces them, not failing.`), ...orphans.map((f) => resultLine(ROLES.PLAIN, `  - ${f}`))]));
  out.push(...section([resultLine(ROLES.PLAIN, `No known-failures file at ${knownFailuresPath}, so nothing was compared. To start a ratchet: preview with --seed --dry-run, then run with --seed.`)]));
  if (!walked) out.push(...section([resultLine(ROLES.DIM, 'Lint only: the browser walk was not run.')]));
  const tally = [`${required.length} required`, ...Object.entries(others).map(([severity, n]) => `${n} ${severity}`), ...(snapshotFails.length ? [`${snapshotFails.length} snapshot`] : [])].join(', ');
  out.push(...section([resultLine(ROLES.DIM, 'Automated checks cover only part of the problem; this gate is not proof of accessibility.'), resultLine(code ? ROLES.FAIL : ROLES.PASS, `FOUND: ${tally}.`)]));
  return outcome(code, findings, out);
}

/** Real walk through the shared walkFlows: only axe, the dialog check and rendered-html run. */
export async function browserWalk(config, flows, { evidence, updateSnapshots = false, pruneSnapshots = false, report }) {
  const { GATE_CHECKS } = await import('../walk/checks.mjs'); // the gate's checks live with the walk
  const { walkFlows } = await import('../walk/run.mjs'); // loaded only when walking: a lint-only gate needs none of the kit's dependencies
  return walkFlows(config, flows, { evidence, only: GATE_CHECKS, updateSnapshots, pruneSnapshots, report, snapshotsOptional: true });
}

/** `io` is for tests: { stdout, stderr, env }. Progress goes to stderr, the result to stdout, each coloured by its own stream; result.txt is always plain. */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  const { values } = parseArgs({ args: argv, options: {
    config: { type: 'string', default: 'a11y.config.json' }, flows: { type: 'string', default: 'main' }, lint: { type: 'string', multiple: true, default: [] },
    'lint-only': { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false },
    evidence: { type: 'string', default: 'browser' }, 'base-ref': { type: 'string' }, seed: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
    'no-stack': { type: 'boolean', default: false }, 'update-snapshots': { type: 'boolean', default: false }, 'prune-snapshots': { type: 'boolean', default: false }, ...LEVEL_OPTIONS,
  } });
  const level = levelOf(values);
  if (!level) { console.error('Gate could not run: --quiet and --verbose cannot be used together'); return 2; }
  const report = reporter({ stream: stderr, env, level });
  const refusal = values['update-snapshots'] ? ciRefusal() : values['prune-snapshots'] ? '--prune-snapshots needs --update-snapshots' : null;
  if (refusal) { console.error(`Gate could not run: ${refusal}`); return 2; }
  if (values['dry-run'] && !values.seed) { console.error('Gate could not run: --dry-run only works with --seed'); return 2; }
  const lintOnly = values['lint-only'];
  let config;
  try { config = loadConfig(values.config); } catch (e) { console.error(`Gate could not run: ${e.message}`); return 2; }
  if (config.stack?.clock) config.stack.clock = anchored(config.stack.clock); // one start time for the mock, the app, restarts and every browser context
  if (lintOnly && !values.lint.length) { console.error('Gate could not run: --lint-only needs --lint <report>'); return 2; }
  const missing = lintMissing(config, values.lint);
  if (missing) { console.error(`Gate could not run: ${missing}`); return 2; }
  let flows = [];
  if (!lintOnly) {
    const sel = values.flows;
    flows = selectFlows(config, sel === 'all' || sel === 'main' ? sel : sel.split(','), values.config);
  }
  const kfPath = config.gate.knownFailures;
  const knownFailures = existsSync(kfPath) ? JSON.parse(readFileSync(kfPath, 'utf8')) : null; // null: no file, so the gate reports (see verdict.mjs)
  // Managed stack: the gate starts the mock and the app per data state (stack.app.start in the config), unless --no-stack.
  const managed = !lintOnly && managedStack(config, values['no-stack']);
  const dir = join(resolve(config.docs.rawOutput), new Date().toISOString().slice(0, 10), 'gate');
  const updateSnapshots = values['update-snapshots']; // computed once; the confirming walk never updates
  const walkFlows = (fl, update = false) => browserWalk(config, fl, { evidence: values.evidence, updateSnapshots: update, pruneSnapshots: update && values['prune-snapshots'], report });
  // A dry run writes nothing under the gate folder, not even logs. A real run clears what an earlier run left, so a stale verdict can't be misread.
  const logDir = values['dry-run'] ? mkdtempSync(join(tmpdir(), 'a11y-gate-')) : join(dir, 'logs');
  if (!values['dry-run']) {
    for (const name of ['result.txt', 'findings.json', 'new-entries.json']) rmSync(join(dir, name), { force: true });
    rmSync(join(dir, 'html'), { recursive: true, force: true });
  }
  const walkIn = (fl, sub) => (managed ? walkPerState(config, fl, (g) => walkFlows(g, updateSnapshots && sub !== 'confirm'), { logDir: sub ? join(logDir, sub) : logDir, setup: sub !== 'confirm', onEvent: stackProgress(report) }) : walkFlows(fl, updateSnapshots && sub !== 'confirm'));
  let walked = [];
  const res = await runGate({
    walk: lintOnly ? undefined : async () => { const w = await walkIn(flows); walked = asWalk(w).results ?? []; return w; },
    confirm: lintOnly ? undefined : (ids) => { report.info(`Walking again to confirm: ${ids.join(', ')}`); return walkIn(flows.filter((f) => ids.includes(f.id)), 'confirm'); },
    lint: values.lint.length ? () => readLintReportFiles(values.lint) : undefined,
    knownFailures, knownFailuresPath: kfPath, snapshotsDir: config.docs.snapshots, updateSnapshots, baseRef: values['base-ref'], configFlows: (config.flows ?? []).map((f) => f.id),
    baseKnown: values['base-ref'] ? knownFailuresAt(values['base-ref'], kfPath) : undefined,
    seed: values.seed ? { file: kfPath, force: values.force, dryRun: values['dry-run'], reason: 'Seeded from the first audit', ticket: '', today: new Date().toISOString().slice(0, 10) } : undefined,
  });
  if (res.seedEntries) { // runGate returns entries only for a real seed: the file is written here
    mkdirSync(dirname(resolve(kfPath)), { recursive: true });
    writeFileSync(kfPath, JSON.stringify(res.seedEntries, null, 2) + '\n');
  }
  const newPath = join(dir, 'new-entries.json');
  const lines = res.newEntries?.length ? [...res.lines.slice(0, -2), ...section([resultLine(ROLES.PLAIN, `Paste-ready entries for the new findings (fill in each reason): ${newPath}`)]), ...res.lines.slice(-2)] : res.lines; // the closing sentence and the verdict stay last
  stdout.write(colorLines(lines, styler(useColor(stdout, env)), level === LEVEL.VERBOSE ? 'full' : 'brief'));
  if (values['dry-run']) { rmSync(logDir, { recursive: true, force: true }); return res.code; } // a dry run writes nothing, not even the CI artifact
  // Leave something for the CI artifact: the findings, the verdict and the rendered HTML.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'findings.json'), JSON.stringify(res.findings, null, 2) + '\n');
  writeFileSync(join(dir, 'result.txt'), `exit code ${res.code}\n${linesText(lines)}`);
  if (res.newEntries?.length) writeFileSync(newPath, JSON.stringify(res.newEntries, null, 2) + '\n');
  if (walked.some((r) => r.html?.length)) {
    const { writeRenderedHtml } = await import('../walk/run.mjs');
    for (const r of walked) writeRenderedHtml(join(dir, 'html', r.flow), r.html);
  }
  return res.code;
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'Gate could not run: ' });
