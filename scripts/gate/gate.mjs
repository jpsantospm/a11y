#!/usr/bin/env node
// Failure-baseline gate. Usage: see README.md in this folder.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compare, seed, addedSince, confirm as confirmDiff, flowsToConfirm, pairUp, volatileWarnings } from './ratchet.mjs';
import { SOURCE } from '../findings.mjs';
import { lintReportProblem, readLintReport } from './lint-readers.mjs';
import { FULL_SHA, expandKit } from '../kit.mjs';
import { managedStack, walkPerState } from './stack.mjs';
import { anchored } from '../clock.mjs';
import { isSnapshotFinding, SNAPSHOT_RULES, SNAPSHOT_STATUS, ciRefusal, snapshotSummary } from '../walk/snapshot.mjs';

// Heuristic checks (focus visibility, contrast estimates, order, reflow...) are too noisy for a gate.
export const GATE_SOURCES = [SOURCE.AXE, SOURCE.DIALOG, SOURCE.RENDERED_HTML, SOURCE.LINT];

/** Count by rule, most frequent first: what a person reads before seeding for real. */
export function seedSummary(entries) {
  const counts = new Map();
  for (const e of entries) counts.set(e.rule, (counts.get(e.rule) ?? 0) + 1);
  const rows = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([rule, n]) => `  ${String(n).padStart(4)}  ${rule}`);
  const flows = new Map();
  for (const e of entries) flows.set(e.flow, (flows.get(e.flow) ?? 0) + 1);
  const flowRow = [...flows].sort((a, b) => a[0].localeCompare(b[0])).map(([flow, n]) => `${flow} ${n}`).join(', ');
  return `Seed summary: ${entries.length} required finding(s) in ${counts.size} rule(s)\n${rows.join('\n')}${rows.length ? '\n' : ''}Flows: ${flowRow || 'none'}\n`;
}

/** Exit-2 reason when the config says the project lints but no report was given. */
export function lintMissing(config, lintPaths) {
  const tool = config.stack?.lint?.tool;
  if (!tool || tool === 'none' || lintPaths.length) return null;
  const command = config.stack.lint.command ?? tool;
  const shown = FULL_SHA.test(config.kit?.commit ?? '') ? expandKit(command, config.kit.commit) : command; // `<a11y>` becomes the pinned command
  return `the config says the project lints with ${tool} but no --lint <report> was given (run \`${shown}\` to produce one)`;
}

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
/** Snapshot differences gate on their own: a snapshot is accepted by updating the file, never by a known-failures entry. */
const findingsOf = (results) => results.flatMap((r) => (Array.isArray(r.findings) ? r.findings : []));
const snapshotsOf = (results) => findingsOf(results).filter(isSnapshotFinding);
const gatedOf = (results) => findingsOf(results).filter((f) => GATE_SOURCES.includes(f.source));
/** A missing file is a failure at once: a second walk could not change it. Only a difference is confirmed. */
const isDifference = (f) => f.rule === SNAPSHOT_RULES.CHANGED;

/** One line per state group: its flows with their gated finding counts, and an error line when the group failed. */
export function groupLines(groups, results) {
  const byFlow = new Map(results.map((r) => [r.flow, gatedOf([r]).length]));
  return groups.flatMap((g) => [
    `State ${stateLabel(g)}: ${g.flows.map((id) => `${id} (${byFlow.has(id) ? byFlow.get(id) : 'not walked'})`).join(', ')}`,
    ...(g.error ? [`  error: ${g.error}`] : []),
  ]);
}

/** Problems of one walk: a failed group, a flow with errors, no findings list or no scan checkpoint. */
function walkProblems({ results, groups }) {
  const problems = groups.filter((g) => g.error).map((g) => g.error);
  if (!Array.isArray(results) || (!results.length && !problems.length)) throw new Error('the walk returned no flows');
  for (const r of results) {
    if (r.errors?.length) problems.push(...r.errors.map((e) => `${r.flow}: ${e}`));
    else if (!Array.isArray(r.findings)) problems.push(`the walk of "${r.flow}" returned no findings list`);
    else if (!r.checkpoints?.length) problems.push(`the walk of "${r.flow}" reached no scan checkpoint`);
  }
  return problems;
}

/**
 * Pure core. walk() -> [{ flow, findings, checkpoints }] (omit for a lint-only gate); lint() -> findings[] (omit when lint
 * was not asked for). Returns { code, output, findings }: 0 pass, 1 a new `required` finding or a stale entry, 2 a tool
 * produced no valid result (a flow failed, a state's stack failed, a report is missing or invalid). walk() may also return
 * { results, groups }. confirm(flowIds) walks just those flows again, to confirm differences before they fail (see README).
 */
export async function runGate({ walk, confirm, lint, knownFailures = [], seed: seedOpts, baseRef, baseKnown, configFlows, updateSnapshots = false }) {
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
  const groupText = groups.length ? groupLines(groups, flows).join('\n') + '\n' : '';
  if (problems.length) {
    const partial = [...gatedOf(flows), ...lintFindings.filter((f) => GATE_SOURCES.includes(f.source)), ...snapshotsOf(flows)];
    return { code: 2, findings: partial, output: `${groupText}Gate could not finish: ${problems.length} problem(s).\n${problems.map((p) => `  - ${p}`).join('\n')}\nKnown failures were not compared, because of the problems above.\nNo valid result, so the gate fails. It never passes silently.\n` };
  }
  const findings = [...gatedOf(flows), ...lintFindings.filter((f) => GATE_SOURCES.includes(f.source))];
  const scope = new Set(flows.map((r) => r.flow));
  if (lint) scope.add('static'); // a partial run can only judge the entries of the flows it walked (and static, when lint ran)
  let snapshotFails = snapshotsOf(flows);
  const snapshotResults = flows.flatMap((r) => r.snapshots ?? []);
  const orphans = flows.flatMap((r) => r.orphans ?? []);
  let { newFailures, stale, accepted, ignored } = compare(findings, knownFailures.filter((e) => scope.has(e.flow)));
  if (seedOpts && knownFailures.length && !seedOpts.force && !seedOpts.dryRun) { // refuse before a second walk starts stacks for nothing
    return { code: 2, findings: [...findings, ...snapshotFails], output: `Not seeding: ${seedOpts.file} already has ${knownFailures.length} entr${knownFailures.length === 1 ? 'y' : 'ies'}. Use --force to overwrite them (their reasons and tickets are lost).\n` };
  }
  let unstable = [], confirmed = [];
  if (confirm && (!seedOpts || knownFailures.length) && (newFailures.length || stale.length || snapshotFails.some(isDifference))) {
    const ids = [...new Set([...flowsToConfirm({ newFailures, stale }), ...snapshotFails.filter(isDifference).map((x) => x.flow)])];
    if (ids.length) {
      let second;
      try {
        second = asWalk(await confirm(ids));
        const again = walkProblems(second);
        const got = new Set((second.results ?? []).map((r) => r.flow));
        for (const id of ids) if (!got.has(id)) again.push(`the second walk returned no result for flow "${id}"`);
        if (again.length) throw Object.assign(new Error(again.join('; ')), { problems: again });
      } catch (e) {
        return { code: 2, findings: [...findings, ...snapshotFails], output: `${groupText}Gate could not finish: the second walk (${ids.join(', ')}) failed.\n${(e.problems ?? [e.message]).map((p) => `  - ${p}`).join('\n')}\nNo valid result, so the gate fails. It never passes silently.\n` };
      }
      confirmed = ids;
      const inIds = (e) => ids.includes(e.flow);
      const c = confirmDiff(
        { newFailures: newFailures.filter(inIds), stale: stale.filter(inIds) },
        compare(gatedOf(second.results), knownFailures.filter(inIds)),
      );
      newFailures = [...newFailures.filter((e) => !inIds(e)), ...c.newFailures];
      stale = [...stale.filter((e) => !inIds(e)), ...c.stale];
      unstable = c.unstable;
      const sc = confirmDiff({ newFailures: snapshotFails.filter((e) => inIds(e) && isDifference(e)), stale: [] }, { newFailures: snapshotsOf(second.results).filter((e) => inIds(e) && isDifference(e)), stale: [] });
      snapshotFails = [...snapshotFails.filter((e) => !inIds(e) || !isDifference(e)), ...sc.newFailures];
      unstable.push(...sc.unstable);
    }
  }
  if (seedOpts) {
    const flaky = unstable.filter((u) => u.kind === 'new').map((u) => u.entry);
    const flakyAt = pairUp(findings, flaky);
    const entries = seed(findings.filter((_, i) => flakyAt[i] < 0), seedOpts, seedOpts.force ? knownFailures : []);
    for (const u of unstable) if (u.kind === 'stale' && pairUp([u.entry], entries)[0] < 0) entries.push(u.entry); // found by one walk only: keep it, it is not new next run
    if (seedOpts.dryRun) return { code: 0, findings: [...findings, ...snapshotFails], output: `${groupText}${seedSummary(entries)}${warnLines(entries)}${unstableLines(unstable)}Dry run: nothing written. ${seedOpts.file} is unchanged.\n` };
    mkdirSync(dirname(resolve(seedOpts.file)), { recursive: true });
    writeFileSync(seedOpts.file, JSON.stringify(entries, null, 2) + '\n');
    return { code: 0, findings: [...findings, ...snapshotFails], output: `${groupText}${seedSummary(entries)}${warnLines(entries)}${unstableLines(unstable)}Seeded ${entries.length} known failure(s) into ${seedOpts.file}. Give each a reason and a ticket.\n${snapshotFails.length ? `${snapshotFails.length} ARIA snapshot difference(s) were not seeded: accept them with --update-snapshots.\n` : ''}` };
  }
  const out = groupText ? groupText.trimEnd().split('\n') : [];
  if (confirmed.length) out.push(`Confirmed by a second walk of: ${confirmed.join(', ')}.`);
  if (newFailures.length) out.push(`New required failures (${newFailures.length}): fix them, or add to known-failures with a reason and ticket.`, ...newFailures.map(lineWithId));
  if (snapshotFails.length) out.push(`ARIA snapshot differences (${snapshotFails.length}): not known failures. Fix the page, or accept the change with --update-snapshots and review the file in the PR.`, ...snapshotFails.map((x) => `  - ${x.checkpoint} at ${x.flow} (${x.target}):\n${x.message.split('\n').map((l) => `    ${l}`).join('\n')}`));
  for (const x of snapshotResults.filter((s) => s.status !== SNAPSHOT_STATUS.SAME)) out.push(`Snapshot ${x.status}: ${x.file}`);
  if (updateSnapshots && snapshotResults.length) out.push(snapshotSummary(snapshotResults));
  if (orphans.length) out.push(`Orphan snapshot files (${orphans.length}): no step produces them, not failing. Delete them, or run with --update-snapshots --prune-snapshots.`, ...orphans.map((f) => `  - ${f}`));
  if (stale.length) out.push(`Stale entries (${stale.length}): no longer found. Remove them from known-failures.`, ...stale.map(line));
  if (unstable.length) out.push(...unstableLines(unstable).trimEnd().split('\n'));
  out.push(...volatileWarnings(knownFailures.filter((e) => scope.has(e.flow))));
  const bad = newFailures.length + stale.length + snapshotFails.length;
  const skipped = knownFailures.filter((e) => !scope.has(e.flow));
  if (skipped.length) {
    const inConfig = (e) => !configFlows || e.flow === 'static' || configFlows.includes(e.flow);
    const a = skipped.filter(inConfig).length;
    out.push(`Not judged in this run: ${skipped.length} entries (${a} from flows not walked, ${skipped.length - a} from flows not in the config).`);
  }
  if (baseRef && baseKnown === 'failed') out.push(`Couldn't compare known failures with ${baseRef}.`);
  else if (baseRef && baseKnown !== undefined) {
    const added = addedSince(knownFailures, baseKnown);
    if (added.length) out.push(`Added to known failures since ${baseRef}: ${added.length}`, ...added.map((e) => `  - ${e.id}: ${e.reason || '(no reason)'}`));
  }
  out.push(`${bad ? 'FAIL' : 'PASS'}: ${newFailures.length} new, ${stale.length} stale, ${snapshotFails.length} snapshot, ${accepted.length} known, ${ignored.length} not gated (recommended / optional / needs-human).`);
  if (!walk) out.push('Lint only: the browser walk was not run.');
  out.push('Automated checks cover only part of the problem; this gate is not proof of accessibility.');
  return { code: bad ? 1 : 0, findings: [...findings, ...snapshotFails], newEntries: newEntries(newFailures), output: out.join('\n') + '\n' };
}

/** Warnings (never failing) for entries that rely on a position/state selector. */
const warnLines = (entries) => volatileWarnings(entries).map((w) => `${w}\n`).join('');

/** Entries seen in only one of the two walks: listed, never failing. */
export function unstableLines(unstable) {
  if (!unstable.length) return '';
  return `Unstable (${unstable.length}): seen in only one of two walks, so not failing. Look again if they keep coming back.\n${unstable.map((u) => `  - ${u.kind === 'new' ? 'new' : 'stale'}: ${u.entry.rule} at ${u.entry.flow} / ${u.entry.checkpoint}: ${u.entry.target}`).join('\n')}\n`;
}

/** Real walk through the shared walkFlows: only axe, the dialog check and rendered-html run. */
export async function browserWalk(config, flows, { evidence, updateSnapshots = false, pruneSnapshots = false }) {
  const { GATE_CHECKS } = await import('../walk/checks.mjs'); // the gate's checks live with the walk
  const { walkFlows } = await import('../walk/run.mjs'); // loaded only when walking: a lint-only gate needs none of the kit's dependencies
  return walkFlows(config, flows, { evidence, only: GATE_CHECKS, updateSnapshots, pruneSnapshots });
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    config: { type: 'string', default: 'a11y.config.json' }, flows: { type: 'string', default: 'main' }, lint: { type: 'string', multiple: true, default: [] },
    'lint-only': { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false },
    evidence: { type: 'string', default: 'browser' }, 'base-ref': { type: 'string' }, seed: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
    'no-stack': { type: 'boolean', default: false }, 'update-snapshots': { type: 'boolean', default: false }, 'prune-snapshots': { type: 'boolean', default: false },
  } });
  const refusal = values['update-snapshots'] ? ciRefusal() : values['prune-snapshots'] ? '--prune-snapshots needs --update-snapshots' : null;
  if (refusal) { console.error(`Gate could not run: ${refusal}`); return 2; }
  if (values['dry-run'] && !values.seed) { console.error('Gate could not run: --dry-run only works with --seed'); return 2; }
  const lintOnly = values['lint-only'];
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  if (config.stack?.clock) config.stack.clock = anchored(config.stack.clock); // one start time for the mock, the app, restarts and every browser context
  if (lintOnly && !values.lint.length) { console.error('Gate could not run: --lint-only needs --lint <report>'); return 2; }
  const missing = lintMissing(config, values.lint);
  if (missing) { console.error(`Gate could not run: ${missing}`); return 2; }
  let flows = [];
  if (!lintOnly) {
    const sel = values.flows;
    const all = config.flows ?? [];
    flows = sel === 'all' ? all : sel === 'main' ? all.filter((f) => (f.priority ?? 'main') === 'main') : sel.split(',').map((id) => all.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${values.config}`); })());
  }
  const kfPath = config.gate?.knownFailures ?? 'docs/accessibility/known-failures.json';
  const knownFailures = existsSync(kfPath) ? JSON.parse(readFileSync(kfPath, 'utf8')) : [];
  // Managed stack: the gate starts the mock and the app per data state (stack.app.start in the config), unless --no-stack.
  const managed = !lintOnly && managedStack(config, values['no-stack']);
  const dir = join(resolve(config.docs?.rawOutput ?? '.a11y/'), new Date().toISOString().slice(0, 10), 'gate');
  const updateSnapshots = values['update-snapshots']; // computed once; the confirming walk never updates
  const walkFlows = (fl, update = false) => browserWalk(config, fl, { evidence: values.evidence, updateSnapshots: update, pruneSnapshots: update && values['prune-snapshots'] });
  // A dry run writes nothing under the gate folder, not even logs. A real run clears what an earlier run left, so a stale verdict can't be misread.
  const logDir = values['dry-run'] ? mkdtempSync(join(tmpdir(), 'a11y-gate-')) : join(dir, 'logs');
  if (!values['dry-run']) {
    for (const name of ['result.txt', 'findings.json', 'new-entries.json']) rmSync(join(dir, name), { force: true });
    rmSync(join(dir, 'html'), { recursive: true, force: true });
  }
  const walkIn = (fl, sub) => (managed ? walkPerState(config, fl, (g) => walkFlows(g, updateSnapshots && sub !== 'confirm'), { logDir: sub ? join(logDir, sub) : logDir, setup: sub !== 'confirm' }) : walkFlows(fl, updateSnapshots && sub !== 'confirm'));
  let walked = [];
  const res = await runGate({
    walk: lintOnly ? undefined : async () => { const w = await walkIn(flows); walked = asWalk(w).results ?? []; return w; },
    confirm: lintOnly ? undefined : (ids) => walkIn(flows.filter((f) => ids.includes(f.id)), 'confirm'),
    lint: values.lint.length ? () => {
      const problems = [], findings = [];
      for (const path of values.lint) {
        try {
          const report = JSON.parse(readFileSync(path, 'utf8'));
          const problem = lintReportProblem(report);
          if (problem) problems.push(`${path}: ${problem}`);
          else findings.push(...readLintReport(report));
        } catch (e) { problems.push(`${path}: ${e.message}`); }
      }
      if (problems.length) throw Object.assign(new Error(problems.join('; ')), { problems });
      return findings;
    } : undefined,
    knownFailures, updateSnapshots, baseRef: values['base-ref'], configFlows: (config.flows ?? []).map((f) => f.id),
    baseKnown: values['base-ref'] ? knownFailuresAt(values['base-ref'], kfPath) : undefined,
    seed: values.seed ? { file: kfPath, force: values.force, dryRun: values['dry-run'], reason: 'Seeded from the first audit', ticket: '', today: new Date().toISOString().slice(0, 10) } : undefined,
  });
  process.stdout.write(res.output);
  if (values['dry-run']) { rmSync(logDir, { recursive: true, force: true }); return res.code; } // a dry run writes nothing, not even the CI artifact
  // Leave something for the CI artifact: the findings, the verdict and the rendered HTML.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'findings.json'), JSON.stringify(res.findings, null, 2) + '\n');
  writeFileSync(join(dir, 'result.txt'), `exit code ${res.code}\n${res.output}`);
  if (res.newEntries?.length) {
    const p = join(dir, 'new-entries.json');
    writeFileSync(p, JSON.stringify(res.newEntries, null, 2) + '\n');
    console.log(`Paste-ready entries for the new findings (fill in each reason): ${p}`);
  }
  if (walked.some((r) => r.html?.length)) {
    const { writeRenderedHtml } = await import('../walk/run.mjs');
    for (const r of walked) writeRenderedHtml(join(dir, 'html', r.flow), r.html);
  }
  return res.code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => process.exit(c), (e) => { console.error(`Gate could not run: ${e.message}`); process.exit(2); });
}
