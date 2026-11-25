#!/usr/bin/env node
// Walk config flows in a real browser. Usage: see README.md in this folder.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { runChecks, planChecks } from './checks.mjs';
import { SEVERITIES, DEFAULT_TARGET } from '../findings.mjs';
import { runStep, describeStep } from './steps.mjs';

export const DEFAULT_WIDTHS = [320, 390, 1280];
export const viewportFor = (width) => ({ width, height: width <= 390 ? 800 : 900 });

const NEVER_CHECKED = [
  'What a screen reader announces, and whether the order makes sense when read aloud (manual pass, see references/manual/)',
  'Voice-control and switch use',
  'Whether alt text, link text and error messages are good, not just present',
  'Captions, transcripts and audio descriptions',
  'Plain-language and cognitive load',
  'Anything behind a step this walk did not reach',
];

/** Walk one flow at one width. Returns { findings, checkpoints, ran, skipped }. */
export async function walkFlow(page, flow, { baseUrl = '', width, target, evidence = 'browser', env = process.env, plan, log = () => {} } = {}) {
  if (width) await page.setViewportSize(viewportFor(width));
  const w = page.viewportSize().width;
  const state = {};
  const findings = [], checkpoints = [], ran = new Set(), skipped = new Set();
  for (const step of flow.steps) {
    log(`  ${describeStep(step).text}`);
    const scan = await runStep(page, step, { baseUrl, env, state });
    if (!scan) continue;
    const ctx = { flow: flow.id, checkpoint: scan.scan, width: w, evidence, target };
    const r = await runChecks(page, ctx, { dialog: !!scan.dialog, opener: state.lastClick, plan });
    findings.push(...r.findings);
    checkpoints.push(scan.scan);
    r.ran.forEach((x) => ran.add(x));
    r.skipped.forEach((x) => skipped.add(x));
  }
  return { findings, checkpoints, ran: [...ran], skipped: [...skipped] };
}

/** One finding per id; the first seen wins (widths run narrowest first). */
export function dedupe(findings) {
  const seen = new Map();
  for (const f of findings) if (!seen.has(f.id)) seen.set(f.id, f);
  return [...seen.values()];
}

export function countBySeverity(findings) {
  return Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
}

export function summarize(findings, { flow, date, widths, checkpoints = [], skipped = [], evidence = 'browser' }) {
  const counts = countBySeverity(findings);
  const order = (f) => SEVERITIES.indexOf(f.severity);
  const top = [...findings].sort((a, b) => order(a) - order(b)).slice(0, 10);
  const lines = [
    `# Walk: ${flow} (${date})`,
    '',
    `Widths: ${widths.join(', ')} px. Checkpoints: ${checkpoints.join('; ') || 'none'}. Evidence: ${evidence}${evidence === 'mock-data' ? ' (recheck on real data)' : ''}.`,
    '',
    '## Counts',
    '',
    ...SEVERITIES.map((s) => `- ${s}: ${counts[s]}`),
    '',
    '## Top items',
    '',
    ...(top.length ? top.map((f) => `- **${f.severity}** ${f.rule} at "${f.checkpoint}" (${f.width}px): ${f.message} — \`${f.target}\`${f.wcag.length ? ` [WCAG ${f.wcag.join(', ')}]` : ''}`) : ['- Nothing found by the automated checks. That is not the same as accessible.']),
    '',
    '## What was NOT checked',
    '',
    ...skipped.map((s) => `- Skipped in this run: ${s}`),
    ...NEVER_CHECKED.map((s) => `- ${s}`),
    '',
    'Automated checks cover only part of the problem (UK GDS 2017: the best single tool found 41% of known barriers).',
    '',
  ];
  return lines.join('\n');
}

/** Names of the environment variables a flow needs (auth and fill steps) that are not set. Names only, never values. */
export function missingEnv(flows, env = process.env) {
  const names = new Set();
  for (const f of flows) {
    if (f.auth) [f.auth.userEnv, f.auth.passwordEnv].forEach((n) => n && names.add(n));
    for (const s of f.steps) if (s.valueEnv) names.add(s.valueEnv);
  }
  return [...names].filter((n) => env[n] === undefined).sort();
}

/**
 * Walk flows at every width, narrowest first, one fresh browser context per flow x width.
 * `afterWalk(page, { flow, width, isLast })` may return extra findings (the gate's aria snapshot).
 * Returns [{ flow, findings (one per id), checkpoints, skipped, widths }]. `skipped` = skipped at every width.
 */
export async function walkFlows(config, flows, { widths, baseUrl, evidence = 'browser', env = process.env, log = () => {}, afterWalk } = {}) {
  widths = [...(widths ?? config.widths ?? DEFAULT_WIDTHS)].sort((a, b) => a - b);
  baseUrl ??= config.stack?.app?.baseUrl ?? '';
  const missing = missingEnv(flows, env);
  if (missing.length) throw new Error(`Environment variables not set: ${missing.join(', ')}`);
  const target = config.target ?? DEFAULT_TARGET;
  const plan = planChecks(widths);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const flow of flows) {
      log(`Flow ${flow.id}`);
      const all = [], checkpoints = new Set();
      let skippedEverywhere = null;
      for (const width of widths) {
        log(` ${width}px`);
        const context = await browser.newContext({ viewport: viewportFor(width) });
        const page = await context.newPage();
        try {
          const r = await walkFlow(page, flow, { baseUrl, width, target, evidence, env, plan, log });
          all.push(...r.findings); r.checkpoints.forEach((c) => checkpoints.add(c));
          skippedEverywhere = skippedEverywhere ? skippedEverywhere.filter((x) => r.skipped.includes(x)) : r.skipped;
          if (afterWalk) all.push(...await afterWalk(page, { flow, width, isLast: width === widths[widths.length - 1] }) ?? []);
        } finally { await context.close(); }
      }
      results.push({ flow: flow.id, findings: dedupe(all), checkpoints: [...checkpoints], skipped: skippedEverywhere ?? [], widths });
    }
    return results;
  } finally { await browser.close(); }
}

export function loadConfig(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string', default: 'a11y.config.json' }, flow: { type: 'string' }, widths: { type: 'string' }, evidence: { type: 'string', default: 'browser' } } });
  const config = loadConfig(values.config);
  const ids = values.flow ? values.flow.split(',') : config.flows.map((f) => f.id);
  const flows = ids.map((id) => config.flows.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${values.config}`); })());
  const widths = values.widths ? values.widths.split(',').map(Number) : undefined;
  const raw = resolve(config.docs?.rawOutput ?? '.a11y/');
  const date = new Date().toISOString().slice(0, 10);
  const results = await walkFlows(config, flows, { widths, evidence: values.evidence, log: console.log });
  for (const r of results) {
    const dir = join(raw, date, r.flow);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'findings.json'), JSON.stringify(r.findings, null, 2) + '\n');
    writeFileSync(join(dir, 'summary.md'), summarize(r.findings, { flow: r.flow, date, widths: r.widths, checkpoints: r.checkpoints, skipped: r.skipped, evidence: values.evidence }));
    console.log(` wrote ${dir} (${r.findings.length} findings)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
