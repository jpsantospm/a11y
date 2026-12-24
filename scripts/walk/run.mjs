#!/usr/bin/env node
// Walk config flows in a real browser. Usage: see README.md in this folder.
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { runIfMain } from '../cli.mjs';
import { newContext, anchored } from '../clock.mjs';
import { scrollLines } from './scroll-notes.mjs';
import { runChecks, stripOrigin, checkTitles, planChecks, GATE_CHECKS, CHECK_NAMES } from './checks.mjs';
import { SEVERITIES, DEFAULT_TARGET, SUMMARY_MESSAGE_MAX, measuredText } from '../findings.mjs';
import { needsHumanSection, fenced, plain, clip } from '../needs-human.mjs';
import { withSetups, localeContext, localizedFlows } from '../flows.mjs';
import { stepperFor, stepFailure, failureReason, failureText } from './steps.mjs';
import { compareSnapshot, snapshotFinding, snapshotPath, orphanSnapshots, snapshotFlagsRefusal, snapshotSummary, hasSnapshotFiles, missingSnapshotsNote, LISTED_SNAPSHOT_STATUSES, SNAPSHOT_STATUS } from './snapshot.mjs';
import { plural, LEVEL_OPTIONS, openOutput, ROLES, resultLine } from '../output.mjs';
import { writeFlowKit, runningKit, kitMismatch } from '../kit.mjs';
import { loadConfig, selectFlows, withDefaults, missingEnv, missingEnvMessage, walkedFlows } from '../config.mjs';
import { walkPerState, managedStack } from '../gate/stack.mjs';
import { stackProgress } from '../gate/progress.mjs';

export const viewportFor = (width) => ({ width, height: width <= 390 ? 800 : 900 });

const NEVER_CHECKED = [
  'What a screen reader announces, and whether the order makes sense when read aloud (manual pass, see references/manual/)',
  'Voice-control and switch use',
  'Whether alt text, link text and error messages are good, not just present',
  'Captions, transcripts and audio descriptions',
  'Plain-language and cognitive load',
  'Anything behind a step this walk did not reach',
];

const slug = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'scan';
const runsAt = (item, width) => !item.widths || item.widths.includes(width);

/**
 * Walk one flow at one width. Steps whose `widths` exclude this width are skipped. `only` limits the checks (see
 * runChecks). `ariaSnapshot` steps without `widths` run at `widest` only (all widths when it is not given); they compare with
 * the files in `snapshotsDir`, or write them with `updateSnapshots`. Returns { findings, checkpoints, ran, skipped, html: [{ name, content }], snapshots: [{ file, status }] (every file that matched or was written; a difference is a finding). A failing step throws an
 * error that carries what was found so far in `partial`.
 */
export async function walkFlow(page, flow, { baseUrl = '', width, target, evidence = 'browser', env = process.env, plan, only, scan = true, errorText = [], snapshotsDir, updateSnapshots = false, skipMissing = false, widest, log = () => {}, actionMs } = {}) {
  if (width) await page.setViewportSize(viewportFor(width));
  const w = page.viewportSize().width;
  const stepper = stepperFor(page, { baseUrl, env, errorText, log, ...(actionMs ? { actionMs } : {}) });
  const findings = [], checkpoints = [], html = [], scanned = [], snapshots = [], notes = [], ran = new Set(), skipped = new Set();
  let current;
  try {
    for (const [index, step] of flow.steps.entries()) {
      current = [index, step];
      if (!runsAt(step, w)) continue;
      if (step.ariaSnapshot !== undefined && (!scan || (!step.widths && widest !== undefined && w !== widest))) continue;
      const ev = await stepper.run(step, index);
      if (ev.kind === 'snapshot') {
        const checkpoint = step.widths ? `${ev.name}-${w}` : ev.name; // the file's name: the width is part of the finding's id
        const file = snapshotPath(snapshotsDir, flow.id, ev.name, step.widths ? w : null);
        const r = compareSnapshot(file, ev.actual, { update: updateSnapshots });
        if (r.status === SNAPSHOT_STATUS.MISSING && skipMissing) snapshots.push({ file, status: SNAPSHOT_STATUS.SKIPPED });
        else if (r.status === SNAPSHOT_STATUS.CHANGED) {
          findings.push(snapshotFinding({ flow: flow.id, checkpoint, width: w, evidence, target: ev.target, url: stripOrigin(ev.url) }, { name: ev.name, target: ev.target, file, ...r }));
        } else snapshots.push({ file, status: r.status });
        continue;
      }
      if (ev.kind !== 'scan' || !scan) continue;
      scanned.push({ step: index, checkpoint: ev.checkpoint, url: ev.url, title: ev.title, ...(ev.requested && ev.requested !== ev.url ? { from: ev.requested } : {}) });
      const requestedUrl = ev.requested == null ? undefined : stripOrigin(ev.requested);
      const ctx = { flow: flow.id, checkpoint: ev.checkpoint, width: w, evidence, target, ...(requestedUrl ? { requestedUrl } : {}) };
      const r = await runChecks(page, ctx, { dialog: ev.dialog, opener: ev.opener, plan, only, moving: ev.running });
      findings.push(...r.findings);
      r.warnings.forEach((m) => log(`  ${m}`));
      notes.push(...r.notes); // one line per kind for the whole run, at its end
      checkpoints.push(ev.checkpoint);
      if (r.html !== undefined) html.push({ name: `${slug(ev.checkpoint)}-${w}.html`, content: r.html });
      r.ran.forEach((x) => ran.add(x));
      r.skipped.forEach((x) => skipped.add(x));
    }
  } catch (e) {
    const named = current ? stepFailure(...current, e) : e; // every step failure names the step, whichever action it was
    named.partial = { findings, checkpoints, scanned, snapshots, notes, ran: [...ran], skipped: [...skipped], html };
    throw named;
  }
  return { findings, checkpoints, scanned, snapshots, notes, ran: [...ran], skipped: [...skipped], html };
}

/** The mock backend must answer before the walk, with a 2xx or 3xx (point `ready` at a health or readiness URL). A refusal, a timeout or any other status stops the walk. */
export async function probeReady(url, { timeoutMs = 5000 } = {}) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new Error(`Mock backend is not answering at ${url} (${e.cause?.code ?? e.message}). Start it (stack.mockBackend.start) with the right data state, then walk again.`); }
  if (res.status < 200 || res.status >= 400) throw new Error(`Mock backend answered ${res.status} at ${url}: it is up but not healthy. Check it, then walk again.`);
}

/** A browser context for a flow x width: the clock, the viewport, the setup's storage state and, for a localized run, its Accept-Language and cookie. */
async function openContext(browser, { width, storageState, locale, baseUrl, clock }) {
  const { options, cookies } = localeContext(locale, baseUrl);
  const context = await newContext(browser, { viewport: viewportFor(width), ...options, ...(storageState ? { storageState } : {}) }, clock);
  if (cookies.length) await context.addCookies(cookies);
  return context;
}

/** One finding per id: the most severe one seen (the first of those; widths run narrowest first), where the first was; `widths` lists every width the id occurs at. */
export function dedupe(findings) {
  const rank = (f) => SEVERITIES.indexOf(f.severity);
  const seen = new Map();
  for (const f of findings) {
    const have = seen.get(f.id);
    const widths = have?.widths ?? [];
    if (f.width != null && !widths.includes(f.width)) widths.push(f.width);
    seen.set(f.id, { ...(have && rank(have) <= rank(f) ? have : f), widths });
  }
  return [...seen.values()].map((f) => ({ ...f, widths: f.widths.sort((a, b) => a - b) }));
}

export function countBySeverity(findings) {
  return Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
}

/** `266 findings: 18 required, 27 recommended, 221 needs-human`: the total, then the non-zero counts of `countBySeverity` (the numbers summary.md lists). */
export function findingsCountText(findings) {
  const counts = countBySeverity(findings);
  const by = SEVERITIES.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`);
  return `${plural(findings.length, 'finding')}${by.length ? `: ${by.join(', ')}` : ''}`;
}

/** Axe `incomplete` items of one rule collapse into one needs-human line; the rest sort by severity (SEVERITIES order, stable). At most 10. */
function topItems(findings) {
  const incompleteOf = (f) => f.source === 'axe' && f.severity === 'needs-human';
  const byRule = new Map();
  for (const f of findings) if (incompleteOf(f)) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  const done = new Set();
  const items = [];
  for (const f of findings) {
    const n = byRule.get(f.rule);
    if (!incompleteOf(f) || n < 2) { items.push(f); continue; }
    if (done.has(f.rule)) continue;
    done.add(f.rule);
    items.push({ grouped: true, severity: 'needs-human', line: `- **needs-human** ${n} ${f.rule} items axe could not decide: check by hand (see findings.json)` });
  }
  const order = (f) => { const i = SEVERITIES.indexOf(f.severity); return i < 0 ? SEVERITIES.length : i; }; // unknown severities last
  return items.sort((a, b) => order(a) - order(b)).slice(0, 10);
}

export function summarize(findings, { flow, date, widths, checkpoints = [], skipped = [], evidence = 'browser', errors = [], ran = [], scanned = [], snapshots = [], notes = [] }) {
  const scrolling = scrollLines([{ flow, notes }]);
  const counts = countBySeverity(findings);
  const top = topItems(findings);
  const lines = [
    `# Walk: ${flow} (${date})`,
    '',
    `Widths: ${widths.join(', ')} px. Checkpoints: ${checkpoints.join('; ') || 'none'}. Evidence: ${evidence}${evidence === 'mock-data' ? ' (recheck on real data)' : ''}.`,
    '',
    `Checks run: ${ran.join(', ') || 'none'}`,
    `Not run: ${CHECK_NAMES.filter((n) => !ran.includes(n)).join(', ') || 'none'}`,
    ...scanned.map((p) => `Scanned: "${p.checkpoint}" ${fenced(p.url)}${p.title ? ` (title: ${fenced(p.title)})` : ''}${p.from ? ` (redirected from ${fenced(p.from)})` : ''}${p.queryVaries ? ' (query varies)' : ''}`),
    '',
    ...(missingSnapshotsNote(snapshots) ? [missingSnapshotsNote(snapshots), ''] : []),
    ...(errors.length ? ['## Errors', '', 'The flow did not finish. What was found before the error is kept below.', '', ...errors.map((e) => `- ${failureText(e)}`), ''] : []),
    ...(scrolling.length ? ['## Scrolling before the scans', '', ...scrolling.map((l) => `- ${l}`), ''] : []),
    '## Counts',
    '',
    ...SEVERITIES.map((s) => `- ${s}: ${counts[s]}`),
    '',
    '## Top items',
    '',
    ...(top.length ? top.map((f) => f.grouped ? f.line : `- **${f.severity}** ${f.rule} at "${f.checkpoint}" (${(f.widths?.length ? f.widths : [f.width]).join(', ')}px): ${plain(clip(f.message, SUMMARY_MESSAGE_MAX))}${f.measured ? ` (${measuredText(f.measured)})` : ''} — ${fenced(f.target)}${f.wcag.length ? ` [WCAG ${f.wcag.join(', ')}]` : ''}`) : ['- Nothing found by the automated checks. That is not the same as accessible.']),
    '',
    ...needsHumanSection(findings),
    '## What was NOT checked',
    '',
    ...skipped.map((s) => `- Skipped in this run: ${s}`),
    ...NEVER_CHECKED.map((s) => `- ${s}`),
    '',
    'Automated checks cover only part of the problem: see references/findings.md (limits of automation).',
    '',
  ];
  return lines.join('\n');
}

const noQuery = (u) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return u; } };

/**
 * Add a scan to `scanned` (a Map). The same scan step seen at another width is listed once; when its URL differs only in
 * the query string (a per-run PKCE `code_challenge`, `state` or `nonce`), it shows origin + path and `queryVaries`.
 */
export function noteScanned(scanned, p) {
  const key = `${p.step}|${p.checkpoint}|${noQuery(p.url)}|${p.from ? noQuery(p.from) : ''}`;
  const have = scanned.get(key);
  if (!have) scanned.set(key, p);
  else if (have.url !== p.url || (have.from ?? '') !== (p.from ?? '')) scanned.set(key, { ...have, url: noQuery(have.url), ...(have.from ? { from: noQuery(have.from) } : {}), queryVaries: true });
}

/**
 * Walk flows at every width, narrowest first, one fresh browser context per flow x width. A flow with `after` starts
 * from the Playwright storageState of that setup flow, run once per width. `widths` on a flow or step limits where it runs.
 * `report` (a reporter from scripts/output.mjs) shows one step per flow x width; without it, `log` gets the plain lines.
 * A flow that fails records its error and keeps its findings; the run goes on.
 * `snapshotsOptional` (the gate): when no snapshot file exists under docs.snapshots, a missing file is `skipped`, not a finding.
 * Returns [{ flow, findings (one per id), checkpoints, skipped, widths, html, errors }]. `skipped` = skipped at every width.
 * @param {import('../config.mjs').Config} config
 * @param {import('../config.mjs').Flow[]} flows
 * @param {{ widths?: number[], baseUrl?: string, evidence?: string, env?: NodeJS.ProcessEnv, log?: (message: string) => void, report?: import('../output.mjs').Output['report'], only?: string[], updateSnapshots?: boolean, pruneSnapshots?: boolean, snapshotsOptional?: boolean }} [options]
 */
export async function walkFlows(config, flows, { widths, baseUrl, evidence = 'browser', env = process.env, log = () => {}, report, only, updateSnapshots = false, pruneSnapshots = false, snapshotsOptional = false } = {}) {
  const defaults = [...(widths ?? config.widths)].sort((a, b) => a - b);
  baseUrl ??= config.stack?.app?.baseUrl ?? '';
  const known = config.flows ? localizedFlows(config) : flows; // setup flows too: a localized run may use `<setup>@<locale>`
  if (!baseUrl && flows.some((f) => f.locale?.cookie)) throw new Error('A locale cookie needs the app address: set stack.app.baseUrl');
  const setups = new Map();
  const withSetup = config.flows ? walkedFlows(config, flows) : withSetups(flows, known); // the one rule the gate and CI share
  for (const f of withSetup) {
    const todo = f.steps.find((st) => st.todo);
    if (todo) throw new Error(`Flow "${f.id}" has a step marked todo: ${todo.todo}. Check it against the real page, fix the step, then walk.`);
  }
  const missing = missingEnv(config, withSetup, env);
  if (missing.length) throw new Error(missingEnvMessage(missing));
  const target = config.target ?? DEFAULT_TARGET;
  const clock = anchored(config.stack?.clock); // the gate anchors it at its start; a walk on its own, here
  const errorText = config.stack?.app?.errorText ?? [];
  const snapshotsDir = resolve(config.docs.snapshots);
  const skipMissing = snapshotsOptional && !hasSnapshotFiles(snapshotsDir); // no snapshot at all: nothing to compare with, so no file counts as missing
  if (config.stack?.mockBackend?.ready) await probeReady(config.stack.mockBackend.ready);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  // A setup flow starts from its own setup's storage state, so a chain C after B after A carries A's login into B and B's into C.
  // A localized run walks its setup flows in its own locale (cookie and Accept-Language), so the state is kept per locale.
  const storageFor = (setupId, width, locale) => {
    const key = `${setupId}|${locale?.tag ?? ''}|${width}`;
    if (!setups.has(key)) {
      const setup = known.find((k) => k.id === setupId);
      const own = setup.locale ?? locale; // a localized setup flow carries its locale; a plain one runs in the locale of the flow that needs it
      setups.set(key, (async () => {
        const storageState = setup.after ? await storageFor(setup.after, width, own) : undefined;
        const context = await openContext(browser, { width, storageState, locale: own, baseUrl, clock });
        try {
          const page = await context.newPage();
          // Named, because the step number in the error is the setup flow's, and the error is recorded under the flow that needs it.
          await walkFlow(page, setup, { baseUrl, width, target, evidence, env, scan: false, errorText, log }).catch((e) => { throw new Error(`setup ${setup.id}: ${e.message}`, { cause: e }); });
          return await context.storageState();
        } finally { await context.close(); }
      })());
    }
    return setups.get(key);
  };
  try {
    const results = [];
    for (const flow of flows) {
      if (!report) log(`Flow ${flow.id}`);
      const flowWidths = (flow.widths ?? defaults).slice().sort((a, b) => a - b);
      const plan = planChecks(flowWidths);
      const all = [], html = [], snapshots = [], notes = [], errors = [], checkpoints = new Set(), ran = new Set(), scanned = new Map();
      let skippedEverywhere = null;
      const merge = (r) => { // what one width found, whether it finished (r) or failed (e.partial)
        all.push(...r.findings); snapshots.push(...r.snapshots); html.push(...r.html); notes.push(...r.notes);
        r.checkpoints.forEach((c) => checkpoints.add(c)); r.ran.forEach((x) => ran.add(x)); r.scanned.forEach((p) => noteScanned(scanned, p));
      };
      for (const width of flowWidths) {
        if (!report) log(` ${width}px`);
        const label = `${flow.id} @ ${width}px`;
        const progress = report?.step(label);
        const walkLog = progress ? (m) => (/^\s*warning:/.test(m) ? progress.detail(m.trim()) : progress.verbose(m.trim())) : log; // retries show by default, each step's line only in verbose
        const started = Date.now();
        let context;
        try {
          const storageState = flow.after ? await storageFor(flow.after, width, flow.locale) : undefined;
          context = await openContext(browser, { width, storageState, locale: flow.locale, baseUrl, clock });
          const page = await context.newPage();
          const r = await walkFlow(page, flow, { baseUrl, width, target, evidence, env, plan, only, errorText, snapshotsDir, updateSnapshots, skipMissing, widest: flowWidths.at(-1), log: walkLog });
          merge(r);
          skippedEverywhere = skippedEverywhere ? skippedEverywhere.filter((x) => r.skipped.includes(x)) : r.skipped;
          progress?.verbose(`${Date.now() - started} ms`);
          for (const p of r.scanned) progress?.verbose(`"${p.checkpoint}" ${p.url}`);
          progress?.pass();
        } catch (e) {
          const reason = failureReason(e);
          errors.push(`${width}px: ${reason}`);
          if (e.partial) merge(e.partial);
          if (progress) { progress.verbose(`${Date.now() - started} ms`); progress.fail(`${label}: ${failureText(reason)}`); } else log(`  failed: ${failureText(reason)}`);
        } finally { await context?.close(); }
      }
      const orphans = orphanSnapshots(snapshotsDir, flow);
      if (pruneSnapshots && updateSnapshots) for (const file of orphans) { rmSync(file); snapshots.push({ file, status: SNAPSHOT_STATUS.PRUNED }); }
      const scannedAll = [...scanned.values()];
      all.push(...checkTitles(scannedAll, { flow: flow.id, evidence, target }));
      results.push({ flow: flow.id, findings: dedupe(all), checkpoints: [...checkpoints], skipped: skippedEverywhere ?? [], widths: flowWidths, html, errors, ran: [...ran], scanned: scannedAll, snapshots, notes, orphans: pruneSnapshots && updateSnapshots ? [] : orphans });
    }
    return results;
  } finally { await browser.close(); }
}

/** A one-page config for a spot check: one flow, one scan on the URL, the schema's defaults for the rest. It does not go through loadConfig. */
export function spotConfig(url) {
  return withDefaults({ flows: [{ id: 'spot-check', steps: [{ goto: url }, { scan: 'page' }] }] });
}

/**
 * What to walk and where to write it. With `url` (spot check): the in-memory config, the gate's checks, raw output in
 * a temp folder (or `out`); `--url` wins over `--config`, with a note.
 */
export function resolveRun(values) {
  if (values.url) {
    if (!/^https?:\/\/\S+$/.test(values.url)) throw new Error(`--url must be an http(s) address, got "${values.url}"`);
    const config = spotConfig(values.url);
    return {
      config, flows: config.flows, only: GATE_CHECKS, raw: resolve(values.out ?? join(tmpdir(), 'a11y-spot-check')),
      widths: values.widths ? values.widths.split(',').map(Number) : undefined,
      note: values.configGiven ? '--url given: ignoring --config, running a spot check on that page.' : undefined,
    };
  }
  const config = loadConfig(values.config);
  const flows = selectFlows(config, values.flow ? values.flow.split(',') : 'all', values.config);
  return { config, flows, only: undefined, raw: resolve(values.out ?? config.docs.rawOutput), widths: values.widths ? values.widths.split(',').map(Number) : undefined };
}

/** `io` is for tests: { stdout, stderr, env, runningKit }. Progress goes to stderr (a spinner on a TTY), the result to stdout, each coloured by its own stream. */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr, env = process.env, runningKit: readRunningKit = runningKit } = {}) {
  const running = readRunningKit(); // before the walk: what is on disk when it ends may be another commit
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string' }, url: { type: 'string' }, out: { type: 'string' }, flow: { type: 'string' }, widths: { type: 'string' }, evidence: { type: 'string', default: 'browser' }, 'update-snapshots': { type: 'boolean', default: false }, 'prune-snapshots': { type: 'boolean', default: false }, stack: { type: 'boolean', default: false }, ...LEVEL_OPTIONS } });
  const { refusal: outputRefusal, report, print } = openOutput(values, { stdout, stderr, env });
  const refusal = outputRefusal ?? snapshotFlagsRefusal(values, env);
  if (refusal) { console.error(refusal); return 1; }
  const out = (...lines) => print(lines);
  let run;
  try { run = resolveRun({ ...values, config: values.config ?? 'a11y.config.json', configGiven: values.config !== undefined }); } catch (e) { console.error(e.message); return 1; }
  const { config, flows, only, raw, widths, note } = run;
  if (note) out(resultLine(ROLES.PLAIN, note));
  const date = new Date().toISOString().slice(0, 10);
  const walkOptions = { widths, evidence: values.evidence, report, only, updateSnapshots: values['update-snapshots'], pruneSnapshots: values['prune-snapshots'] };
  let results, stackErrors = [];
  if (values.stack) {
    const problem = stackRefusal(values, config, flows, env);
    if (problem) { console.error(problem); return 1; }
    if (config.stack.clock) config.stack.clock = anchored(config.stack.clock); // one start time for the mock, the app and every browser context, as in the gate
    const walked = await walkPerState(config, flows, (group) => walkFlows(config, group, walkOptions), { logDir: join(raw, date, 'walk-logs'), onEvent: stackProgress(report) });
    results = walked.results;
    stackErrors = walked.groups.filter((g) => g.error).map((g) => g.error);
    for (const w of walked.warnings) out(resultLine(ROLES.WARN, `warning: ${w}`)); // always shown, also with --quiet
  } else results = await walkFlows(config, flows, walkOptions);
  const mismatch = kitMismatch(config.kit?.commit, running);
  if (mismatch) out(resultLine(ROLES.WARN, mismatch));
  for (const r of results) {
    const dir = join(raw, date, r.flow);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'findings.json'), JSON.stringify(r.findings, null, 2) + '\n');
    writeFlowKit(dir, config.kit?.commit, running);
    writeFileSync(join(dir, 'summary.md'), summarize(r.findings, { flow: r.flow, date, widths: r.widths, checkpoints: r.checkpoints, skipped: r.skipped, evidence: values.evidence, errors: r.errors, ran: r.ran, scanned: r.scanned, snapshots: r.snapshots, notes: r.notes }));
    writeRenderedHtml(dir, r.html);
    for (const x of r.snapshots.filter((s) => LISTED_SNAPSHOT_STATUSES.includes(s.status))) out(resultLine(ROLES.DIM, ` snapshot ${x.status}: ${x.file}`));
    if (values['update-snapshots']) out(resultLine(ROLES.PLAIN, ` ${snapshotSummary(r.snapshots)}`));
    if (r.orphans.length) out(resultLine(ROLES.WARN, ` ${plural(r.orphans.length, 'orphan snapshot file')}, no step produces ${r.orphans.length === 1 ? 'it' : 'them'} (--update-snapshots --prune-snapshots deletes them):`), ...r.orphans.map((f) => resultLine(ROLES.DIM, `   ${f}`)));
    report.verbose(`evidence: ${dir}`);
    out(resultLine(r.errors.length ? ROLES.FAIL : ROLES.PASS, ` wrote ${dir} (${findingsCountText(r.findings)}${r.errors.length ? `, ${plural(r.errors.length, 'error')}` : ''})`),
      ...r.errors.map((e) => resultLine(ROLES.FAIL, `   ✗ ${r.flow} @ ${failureText(e)}`)));
  }
  for (const w of scrollLines(results)) out(resultLine(ROLES.WARN, `warning: ${w}`)); // also with --quiet
  for (const e of stackErrors) out(resultLine(ROLES.FAIL, ` ✗ stack: ${e}`));
  const noBaseline = missingSnapshotsNote(results.flatMap((r) => r.snapshots)); // one line per run, not per flow
  if (noBaseline) out(resultLine(ROLES.DIM, noBaseline));
  return results.some((r) => r.errors.length) || stackErrors.length ? 1 : 0;
}

/** Why `--stack` cannot run, or undefined. Checked before anything starts; the gate's rule: with a managed stack `stack.app.secretEnv` counts too. */
export function stackRefusal(values, config, flows, env) {
  if (values.url) return 'a11y walk: --stack needs a config (it starts what stack.app.start says; the schema requires it in every config that has flows); drop --url';
  if (!managedStack(config)) return 'a11y walk: --stack needs stack.app.start in the config (it starts what that says); drop --stack to walk an app that is already running';
  const unset = missingEnv(config, walkedFlows(config, flows), env, { secrets: true });
  return unset.length ? `a11y walk: ${missingEnvMessage(unset)}` : undefined;
}

/** The rendered HTML of each scan, next to findings.json (html-validate findings point into it). */
export function writeRenderedHtml(dir, html = []) {
  if (!html.length) return;
  mkdirSync(join(dir, 'html'), { recursive: true });
  for (const h of html) writeFileSync(join(dir, 'html', h.name), h.content);
}

runIfMain(import.meta.url, main, { prefix: 'a11y walk: ' });
