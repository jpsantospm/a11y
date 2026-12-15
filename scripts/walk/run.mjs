#!/usr/bin/env node
// Walk config flows in a real browser. Usage: see README.md in this folder.
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { newContext, anchored } from '../clock.mjs';
import { runChecks, checkTitles, planChecks, GATE_CHECKS, CHECK_NAMES } from './checks.mjs';
import { SEVERITIES, DEFAULT_TARGET } from '../findings.mjs';
import { afterChain } from '../flows.mjs';
import { runStep, describeStep, describeLocator, resolveLocator } from './steps.mjs';
import { compareSnapshot, snapshotFinding, snapshotPath, orphanSnapshots, ciRefusal, snapshotSummary, SNAPSHOT_STATUS, DEFAULT_SNAPSHOTS_DIR } from './snapshot.mjs';

export const DEFAULT_WIDTHS = [320, 1280];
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
export async function walkFlow(page, flow, { baseUrl = '', width, target, evidence = 'browser', env = process.env, plan, only, scan = true, errorText = [], snapshotsDir = DEFAULT_SNAPSHOTS_DIR, updateSnapshots = false, widest, log = () => {} } = {}) {
  if (width) await page.setViewportSize(viewportFor(width));
  const w = page.viewportSize().width;
  const state = {};
  // The app's own error page can look fine to a waitFor (it has an h1): a main document answered ≥ 400 is an error.
  // The listener is async, so the check below runs after the page has settled. A client-side route change has no HTTP status.
  page.on('response', (res) => {
    if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) state.response = { status: res.status(), url: res.url() };
  });
  const findings = [], checkpoints = [], html = [], scanned = [], snapshots = [], ran = new Set(), skipped = new Set();
  try {
    for (const [index, step] of flow.steps.entries()) {
      if (!runsAt(step, w)) continue;
      if (step.ariaSnapshot !== undefined) {
        if (!scan || (!step.widths && widest !== undefined && w !== widest)) continue;
        log(`  ${describeStep(step).text} as ${step.name}`);
        await settle(page);
        const target = describeLocator(step.ariaSnapshot);
        const locator = resolveLocator(page, step.ariaSnapshot);
        const matches = await locator.count(); // not left to ariaSnapshot(): a miss would wait 30 s, a double match throws a raw strict-mode error
        if (matches !== 1) throw new Error(`ariaSnapshot \`${step.name}\`: ${matches} elements match ${target}`);
        const actual = await locator.ariaSnapshot();
        if (!actual.trim()) throw new Error(`ariaSnapshot \`${step.name}\`: region not visible at ${w}px; set \`widths\``);
        const checkpoint = step.widths ? `${step.name}-${w}` : step.name; // the file's name: the width is part of the finding's id
        const file = snapshotPath(snapshotsDir, flow.id, step.name, step.widths ? w : null);
        const r = compareSnapshot(file, actual, { update: updateSnapshots });
        if (r.status === SNAPSHOT_STATUS.CHANGED || r.status === SNAPSHOT_STATUS.MISSING) {
          findings.push(snapshotFinding({ flow: flow.id, checkpoint, width: w, evidence, target, url: page.url().replace(/^https?:\/\/[^/]+/, '') }, { name: step.name, target, file, ...r }));
        } else snapshots.push({ file, status: r.status });
        continue;
      }
      log(`  ${describeStep(step).text}`);
      if (step.goto !== undefined || step.click !== undefined) { state.response = undefined; state.expectStatus = step.expectStatus; }
      const hit = await runStep(page, step, { baseUrl, env, state, log });
      const checkpoint = hit || step.waitFor !== undefined;
      if (checkpoint) await settle(page);
      checkResponse(state);
      if (checkpoint && state.expectStatus === undefined) {
        const seen = await errorTextVisible(page, errorText);
        if (seen) throw new Error(`landed on the app's error page (saw "${seen}"): the app or its backend is not in the state this flow needs`);
      }
      if (step.goto !== undefined) state.requested = new URL(step.goto, baseUrl || undefined).href;
      else if (step.click !== undefined) state.requested = undefined;
      if (!hit || !scan) continue;
      const url = page.url();
      const requestedAt = state.requested;
      scanned.push({ step: index, checkpoint: hit.scan, url, title: await page.title(), ...(state.requested && state.requested !== url ? { from: state.requested } : {}) });
      state.requested = undefined;
      const requestedUrl = requestedAt?.replace(/^https?:\/\/[^/]+/, '');
      const ctx = { flow: flow.id, checkpoint: hit.scan, width: w, evidence, target, ...(requestedUrl ? { requestedUrl } : {}) };
      const r = await runChecks(page, ctx, { dialog: !!hit.dialog, opener: state.lastClick, plan, only });
      findings.push(...r.findings);
      checkpoints.push(hit.scan);
      if (r.html !== undefined) html.push({ name: `${slug(hit.scan)}-${w}.html`, content: r.html });
      r.ran.forEach((x) => ran.add(x));
      r.skipped.forEach((x) => skipped.add(x));
    }
  } catch (e) {
    e.partial = { findings, checkpoints, scanned, snapshots, ran: [...ran], skipped: [...skipped], html };
    throw e;
  }
  return { findings, checkpoints, scanned, snapshots, ran: [...ran], skipped: [...skipped], html };
}

/** Wait for the page to load and its requests to go quiet (best effort: a page that never idles is scanned after 2 s). */
async function settle(page) {
  await page.waitForLoadState('load');
  await page.waitForLoadState('networkidle', { timeout: 2000 }).catch(() => {});
}

/** Throws when the last main-document answer is not the one this step expects (≥ 400 unless `expectStatus` says otherwise). */
function checkResponse({ response, expectStatus }) {
  if (!response) {
    if (expectStatus !== undefined) throw new Error('expectStatus set but the step made no document request');
    return;
  }
  const { status, url } = response;
  if (expectStatus !== undefined) {
    if (status !== expectStatus) throw new Error(`${url} responded ${status}, but this step expects ${expectStatus} (expectStatus)`);
  } else if (status >= 400) throw new Error(`${url} responded ${status}: the app returned an error, not the page this flow expects`);
}

/** The first of `texts` that is the whole text of a visible element, else undefined. */
export async function errorTextVisible(page, texts = []) {
  for (const t of texts) if (await page.getByText(t, { exact: true }).filter({ visible: true }).count() > 0) return t;
  return undefined;
}

/** The mock backend must answer before the walk, with a 2xx or 3xx (point `ready` at a health or readiness URL). A refusal, a timeout or any other status stops the walk. */
export async function probeReady(url, { timeoutMs = 5000 } = {}) {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new Error(`Mock backend is not answering at ${url} (${e.cause?.code ?? e.message}). Start it (stack.mockBackend.start) with the right data state, then walk again.`); }
  if (res.status < 200 || res.status >= 400) throw new Error(`Mock backend answered ${res.status} at ${url}: it is up but not healthy. Check it, then walk again.`);
}

/** One finding per id; the first seen wins (widths run narrowest first) and `widths` lists every width it occurs at. */
export function dedupe(findings) {
  const seen = new Map();
  for (const f of findings) {
    const have = seen.get(f.id);
    if (!have) seen.set(f.id, { ...f, widths: f.width == null ? [] : [f.width] });
    else if (f.width != null && !have.widths.includes(f.width)) have.widths.push(f.width);
  }
  return [...seen.values()].map((f) => ({ ...f, widths: f.widths.sort((a, b) => a - b) }));
}

export function countBySeverity(findings) {
  return Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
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

export function summarize(findings, { flow, date, widths, checkpoints = [], skipped = [], evidence = 'browser', errors = [], ran = [], scanned = [] }) {
  const counts = countBySeverity(findings);
  const top = topItems(findings);
  const lines = [
    `# Walk: ${flow} (${date})`,
    '',
    `Widths: ${widths.join(', ')} px. Checkpoints: ${checkpoints.join('; ') || 'none'}. Evidence: ${evidence}${evidence === 'mock-data' ? ' (recheck on real data)' : ''}.`,
    '',
    `Checks run: ${ran.join(', ') || 'none'}`,
    `Not run: ${CHECK_NAMES.filter((n) => !ran.includes(n)).join(', ') || 'none'}`,
    ...scanned.map((p) => `Scanned: "${p.checkpoint}" ${p.url}${p.title ? ` (title: ${p.title})` : ''}${p.from ? ` (redirected from ${p.from})` : ''}${p.queryVaries ? ' (query varies)' : ''}`),
    '',
    ...(errors.length ? ['## Errors', '', 'The flow did not finish. What was found before the error is kept below.', '', ...errors.map((e) => `- ${e}`), ''] : []),
    '## Counts',
    '',
    ...SEVERITIES.map((s) => `- ${s}: ${counts[s]}`),
    '',
    '## Top items',
    '',
    ...(top.length ? top.map((f) => f.grouped ? f.line : `- **${f.severity}** ${f.rule} at "${f.checkpoint}" (${(f.widths?.length ? f.widths : [f.width]).join(', ')}px): ${f.message} — \`${f.target}\`${f.wcag.length ? ` [WCAG ${f.wcag.join(', ')}]` : ''}`) : ['- Nothing found by the automated checks. That is not the same as accessible.']),
    '',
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

/** Names of the environment variables the flows' fill steps need (`valueEnv`) that are not set. Names only, never values. An empty value counts as unset. */
export function missingEnv(flows, env = process.env) {
  const names = new Set();
  for (const f of flows) {
    for (const s of f.steps) if (s.valueEnv) names.add(s.valueEnv);
  }
  return [...names].filter((n) => !env[n]).sort();
}

/** `flows` plus the setup flows they run `after`, following chains, each once. Throws on an unknown setup flow or a cycle. */
export function withSetups(flows, known) {
  const byId = new Map([...known, ...flows].map((k) => [k.id, k]));
  const out = new Map(flows.map((f) => [f.id, f]));
  for (const flow of flows) {
    for (const id of afterChain(flow.id, byId)) if (!out.has(id)) out.set(id, byId.get(id));
  }
  return [...out.values()];
}

/**
 * Walk flows at every width, narrowest first, one fresh browser context per flow x width. A flow with `after` starts
 * from the Playwright storageState of that setup flow, run once per width. `widths` on a flow or step limits where it runs.
 * A flow that fails records its error and keeps its findings; the run goes on.
 * Returns [{ flow, findings (one per id), checkpoints, skipped, widths, html, errors }]. `skipped` = skipped at every width.
 */
export async function walkFlows(config, flows, { widths, baseUrl, evidence = 'browser', env = process.env, log = () => {}, only, updateSnapshots = false, pruneSnapshots = false } = {}) {
  const defaults = [...(widths ?? config.widths ?? DEFAULT_WIDTHS)].sort((a, b) => a - b);
  baseUrl ??= config.stack?.app?.baseUrl ?? '';
  const known = config.flows ?? flows;
  const setups = new Map();
  const withSetup = withSetups(flows, known);
  for (const f of withSetup) {
    const todo = f.steps.find((st) => st.todo);
    if (todo) throw new Error(`Flow "${f.id}" has a step marked todo: ${todo.todo}. Check it against the real page, fix the step, then walk.`);
  }
  const missing = missingEnv(withSetup, env);
  if (missing.length) throw new Error(`Environment variables not set: ${missing.join(', ')}`);
  const target = config.target ?? DEFAULT_TARGET;
  const clock = anchored(config.stack?.clock); // the gate anchors it at its start; a walk on its own, here
  const errorText = config.stack?.app?.errorText ?? [];
  const snapshotsDir = resolve(config.docs?.snapshots ?? DEFAULT_SNAPSHOTS_DIR);
  if (config.stack?.mockBackend?.ready) await probeReady(config.stack.mockBackend.ready);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  // A setup flow starts from its own setup's storage state, so a chain C after B after A carries A's login into B and B's into C.
  const storageFor = (setupId, width) => {
    const key = `${setupId}@${width}`;
    if (!setups.has(key)) {
      const setup = known.find((k) => k.id === setupId);
      setups.set(key, (async () => {
        const storageState = setup.after ? await storageFor(setup.after, width) : undefined;
        const context = await newContext(browser, { viewport: viewportFor(width), ...(storageState ? { storageState } : {}) }, clock);
        try {
          const page = await context.newPage();
          await walkFlow(page, setup, { baseUrl, width, target, evidence, env, scan: false, errorText, log });
          return await context.storageState();
        } finally { await context.close(); }
      })());
    }
    return setups.get(key);
  };
  try {
    const results = [];
    for (const flow of flows) {
      log(`Flow ${flow.id}`);
      const flowWidths = (flow.widths ?? defaults).slice().sort((a, b) => a - b);
      const plan = planChecks(flowWidths);
      const all = [], html = [], snapshots = [], errors = [], checkpoints = new Set(), ran = new Set(), scanned = new Map();
      let skippedEverywhere = null;
      const merge = (r) => { // what one width found, whether it finished (r) or failed (e.partial)
        all.push(...r.findings); snapshots.push(...r.snapshots); html.push(...r.html);
        r.checkpoints.forEach((c) => checkpoints.add(c)); r.ran.forEach((x) => ran.add(x)); r.scanned.forEach((p) => noteScanned(scanned, p));
      };
      for (const width of flowWidths) {
        log(` ${width}px`);
        let context;
        try {
          const storageState = flow.after ? await storageFor(flow.after, width) : undefined;
          context = await newContext(browser, { viewport: viewportFor(width), ...(storageState ? { storageState } : {}) }, clock);
          const page = await context.newPage();
          const r = await walkFlow(page, flow, { baseUrl, width, target, evidence, env, plan, only, errorText, snapshotsDir, updateSnapshots, widest: flowWidths.at(-1), log });
          merge(r);
          skippedEverywhere = skippedEverywhere ? skippedEverywhere.filter((x) => r.skipped.includes(x)) : r.skipped;
        } catch (e) {
          errors.push(`${width}px: ${String(e.message).split('\n')[0]}`);
          if (e.partial) merge(e.partial);
          log(`  failed: ${String(e.message).split('\n')[0]}`);
        } finally { await context?.close(); }
      }
      const orphans = orphanSnapshots(snapshotsDir, flow);
      if (pruneSnapshots && updateSnapshots) for (const file of orphans) { rmSync(file); snapshots.push({ file, status: SNAPSHOT_STATUS.PRUNED }); }
      const scannedAll = [...scanned.values()];
      all.push(...checkTitles(scannedAll, { flow: flow.id, evidence, target }));
      results.push({ flow: flow.id, findings: dedupe(all), checkpoints: [...checkpoints], skipped: skippedEverywhere ?? [], widths: flowWidths, html, errors, ran: [...ran], scanned: scannedAll, snapshots, orphans: pruneSnapshots && updateSnapshots ? [] : orphans });
    }
    return results;
  } finally { await browser.close(); }
}

export function loadConfig(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** A one-page config for a spot check: one flow, one scan on the URL, the walk's default widths. */
export function spotConfig(url) {
  return { flows: [{ id: 'spot-check', steps: [{ goto: url }, { scan: 'page' }] }] };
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
  const ids = values.flow ? values.flow.split(',') : config.flows.map((f) => f.id);
  const flows = ids.map((id) => config.flows.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${values.config}`); })());
  return { config, flows, only: undefined, raw: resolve(values.out ?? config.docs?.rawOutput ?? '.a11y/'), widths: values.widths ? values.widths.split(',').map(Number) : undefined };
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string' }, url: { type: 'string' }, out: { type: 'string' }, flow: { type: 'string' }, widths: { type: 'string' }, evidence: { type: 'string', default: 'browser' }, 'update-snapshots': { type: 'boolean', default: false }, 'prune-snapshots': { type: 'boolean', default: false } } });
  const refusal = values['update-snapshots'] ? ciRefusal() : values['prune-snapshots'] ? '--prune-snapshots needs --update-snapshots' : null;
  if (refusal) { console.error(refusal); return 2; }
  const { config, flows, only, raw, widths, note } = resolveRun({ ...values, config: values.config ?? 'a11y.config.json', configGiven: values.config !== undefined });
  if (note) console.log(note);
  const date = new Date().toISOString().slice(0, 10);
  const results = await walkFlows(config, flows, { widths, evidence: values.evidence, log: console.log, only, updateSnapshots: values['update-snapshots'], pruneSnapshots: values['prune-snapshots'] });
  for (const r of results) {
    const dir = join(raw, date, r.flow);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'findings.json'), JSON.stringify(r.findings, null, 2) + '\n');
    writeFileSync(join(dir, 'summary.md'), summarize(r.findings, { flow: r.flow, date, widths: r.widths, checkpoints: r.checkpoints, skipped: r.skipped, evidence: values.evidence, errors: r.errors, ran: r.ran, scanned: r.scanned }));
    writeRenderedHtml(dir, r.html);
    for (const x of r.snapshots.filter((s) => s.status !== SNAPSHOT_STATUS.SAME)) console.log(` snapshot ${x.status}: ${x.file}`);
    if (values['update-snapshots']) console.log(` ${snapshotSummary(r.snapshots)}`);
    if (r.orphans.length) console.log(` orphan snapshot file(s), no step produces them (--update-snapshots --prune-snapshots deletes them):\n${r.orphans.map((f) => `   ${f}`).join('\n')}`);
    console.log(` wrote ${dir} (${r.findings.length} findings${r.errors.length ? `, ${r.errors.length} error(s)` : ''})`);
  }
  return results.some((r) => r.errors.length) ? 1 : 0;
}

/** The rendered HTML of each scan, next to findings.json (html-validate findings point into it). */
export function writeRenderedHtml(dir, html = []) {
  if (!html.length) return;
  mkdirSync(join(dir, 'html'), { recursive: true });
  for (const h of html) writeFileSync(join(dir, 'html', h.name), h.content);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => process.exit(c), (e) => { console.error(e.message); process.exit(1); });
}
