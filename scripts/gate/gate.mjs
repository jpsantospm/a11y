#!/usr/bin/env node
// Failure-baseline gate. Usage: see README.md in this folder.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { runIfMain } from '../cli.mjs';
import { seed } from './ratchet.mjs';
import { GATE_SOURCES, VERDICT_KINDS, gatedFindings, snapshotsOf, verdict } from './verdict.mjs';
import { problemLines, resultText } from './result-text.mjs';
import { readLintReportFiles } from './lint-readers.mjs';
import { FULL_SHA, expandKit, kitSource } from '../kit.mjs';
import { managedStack, walkPerState } from './stack.mjs';
import { anchored } from '../clock.mjs';
import { reporter, styler, useColor, LEVEL, LEVEL_OPTIONS, levelOf, section, colorLines, linesText } from '../output.mjs';
import { stackProgress } from './progress.mjs';
import { loadConfig, selectFlows, lintEnabled } from '../config.mjs';
import { ciRefusal } from '../walk/snapshot.mjs';

export { GATE_SOURCES };

/** Exit-2 reason when the config says the project lints but no report was given. `config` is a loaded one (see config.mjs). */
export function lintMissing(config, lintPaths) {
  if (!lintEnabled(config) || lintPaths.length) return null;
  const { tool, command } = config.stack.lint;
  const shown = FULL_SHA.test(config.kit?.commit ?? '') ? expandKit(command, config.kit.commit, kitSource(config)) : command; // `<a11y>` becomes the pinned command
  return `the config says the project lints with ${tool} but no --lint <report> was given (run \`${shown}\` to produce one)`;
}

const outcome = (code, findings, lines, extra) => ({ code, findings, ...extra, lines, output: linesText(lines) }); // output: the full detail, as in result.txt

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

/** What a verdict adds to the outcome besides the lines: the seed entries to write (none on a dry run), the paste-ready entries of the new findings. */
const EXTRA = {
  [VERDICT_KINDS.SEED]: (v, seedOpts) => (seedOpts.dryRun ? undefined : { seedEntries: v.seedEntries }),
  [VERDICT_KINDS.JUDGED]: (v) => ({ newEntries: newEntries(v.newFailures) }),
};

/**
 * Pure core: validates the walks, asks verdict() for the decision, renders the text. No file is written.
 * walk() -> [{ flow, findings, checkpoints }] (omit for a lint-only gate); lint() -> findings[] (omit when lint was not asked
 * for). walk() may also return { results, groups }. confirm(flowIds) walks just those flows again, to confirm differences
 * before they fail (see README).
 * Returns { code, findings, output, lines, newEntries?, seedEntries? }; `lines` is the result as [{ role, text, gap?, view? }] (ROLES in output.mjs; `view` marks lines of one detail level only),
 * `output` its full detail as text: code 0 pass, 1 a new `required` finding or a stale entry,
 * 2 a tool produced no valid result (a flow failed, a state's stack failed, a report is missing or invalid, a seed refused).
 * knownFailures null (no file on disk) and no --seed: report mode, nothing is compared (REPORT in verdict.mjs).
 * newEntries: paste-ready entries for new findings; with newEntriesPath the result says where they are written. seedEntries: only on a real seed; the caller writes the seed file
 * (a dry run returns none).
 */
export async function runGate({ walk, confirm, lint, knownFailures = [], seed: seedOpts, baseRef, baseKnown, configFlows, updateSnapshots = false, snapshotsDir = 'docs.snapshots', knownFailuresPath, newEntriesPath }) {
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
  if (problems.length) {
    const partial = [...gatedFindings(flows, lintFindings), ...snapshotsOf(flows)];
    return outcome(2, partial, problemLines(groups, flows, problems));
  }
  const snapshotResults = flows.flatMap((r) => r.snapshots ?? []);
  const orphans = flows.flatMap((r) => r.orphans ?? []);
  const secondWalk = confirm && (async (ids) => { // the verdict only sees valid results: any problem is thrown
    const second = asWalk(await confirm(ids));
    const secondProblems = walkProblems(second);
    const got = new Set((second.results ?? []).map((r) => r.flow));
    for (const id of ids) if (!got.has(id)) secondProblems.push(`the second walk returned no result for flow "${id}"`);
    if (secondProblems.length) throw Object.assign(new Error(secondProblems.join('; ')), { problems: secondProblems });
    return second.results;
  });
  const result = await verdict({ flows, lintFindings, linted: Boolean(lint), knownFailures, seed: seedOpts, confirm: secondWalk });
  const lines = resultText(result, { groups, flows, snapshots: { results: snapshotResults, orphans, dir: snapshotsDir, update: updateSnapshots }, knownFailuresPath: knownFailuresPath ?? 'the known-failures file', walked: Boolean(walk), knownFailures, baseRef, baseKnown, configFlows, seedOpts, newEntriesPath });
  return outcome(result.code, result.findings, lines, EXTRA[result.kind]?.(result, seedOpts));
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
  const newEntriesPath = join(dir, 'new-entries.json');
  let walked = [];
  const res = await runGate({
    walk: lintOnly ? undefined : async () => { const w = await walkIn(flows); walked = asWalk(w).results ?? []; return w; },
    confirm: lintOnly ? undefined : (ids) => { report.info(`Walking again to confirm: ${ids.join(', ')}`); return walkIn(flows.filter((f) => ids.includes(f.id)), 'confirm'); },
    lint: values.lint.length ? () => readLintReportFiles(values.lint) : undefined,
    knownFailures, knownFailuresPath: kfPath, snapshotsDir: config.docs.snapshots, updateSnapshots, baseRef: values['base-ref'], configFlows: (config.flows ?? []).map((f) => f.id),
    newEntriesPath, baseKnown: values['base-ref'] ? knownFailuresAt(values['base-ref'], kfPath) : undefined,
    seed: values.seed ? { file: kfPath, force: values.force, dryRun: values['dry-run'], reason: 'Seeded from the first audit', ticket: '', today: new Date().toISOString().slice(0, 10) } : undefined,
  });
  if (res.seedEntries) { // runGate returns entries only for a real seed: the file is written here
    mkdirSync(dirname(resolve(kfPath)), { recursive: true });
    writeFileSync(kfPath, JSON.stringify(res.seedEntries, null, 2) + '\n');
  }
  stdout.write(colorLines(res.lines, styler(useColor(stdout, env)), level === LEVEL.VERBOSE ? 'full' : 'brief'));
  if (values['dry-run']) { rmSync(logDir, { recursive: true, force: true }); return res.code; } // a dry run writes nothing, not even the CI artifact
  // Leave something for the CI artifact: the findings, the verdict and the rendered HTML.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'findings.json'), JSON.stringify(res.findings, null, 2) + '\n');
  writeFileSync(join(dir, 'result.txt'), `exit code ${res.code}\n${linesText(res.lines)}`);
  if (res.newEntries?.length) writeFileSync(newEntriesPath, JSON.stringify(res.newEntries, null, 2) + '\n');
  if (walked.some((r) => r.html?.length)) {
    const { writeRenderedHtml } = await import('../walk/run.mjs');
    for (const r of walked) writeRenderedHtml(join(dir, 'html', r.flow), r.html);
  }
  return res.code;
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'Gate could not run: ' });
