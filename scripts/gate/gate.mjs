#!/usr/bin/env node
// Failure-baseline gate. Usage: see README.md in this folder.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compare, seed } from './ratchet.mjs';

// Heuristic checks (focus visibility, contrast estimates, order, reflow...) are too noisy for a gate.
export const GATE_SOURCES = ['axe', 'dialog', 'lint', 'aria-snapshot'];

const line = (f) => `  - ${f.rule} at ${f.flow} / ${f.checkpoint}: ${f.target}`;

/**
 * Pure core. walk() -> [{ flow, findings, checkpoints }]; lint() -> findings[] (omit when lint was not asked for).
 * Returns { code, output }: 0 pass, 1 new/stale failures, 2 a tool produced no valid result.
 */
export async function runGate({ walk, lint, knownFailures = [], seed: seedOpts }) {
  let flows, lintFindings = [];
  try {
    flows = await walk();
    if (!Array.isArray(flows) || !flows.length) throw new Error('the walk returned no flows');
    for (const r of flows) {
      if (!Array.isArray(r.findings)) throw new Error(`the walk of "${r.flow}" returned no findings list`);
      if (!r.checkpoints?.length) throw new Error(`the walk of "${r.flow}" reached no scan checkpoint`);
    }
    if (lint) {
      lintFindings = lint();
      if (!Array.isArray(lintFindings)) throw new Error('the lint report has no findings list');
    }
  } catch (e) {
    return { code: 2, output: `Gate could not run: ${e.message}\nNo valid result, so the gate fails. It never passes silently.\n` };
  }
  const findings = [...flows.flatMap((r) => r.findings), ...lintFindings].filter((f) => GATE_SOURCES.includes(f.source));
  if (seedOpts) {
    const entries = seed(findings, seedOpts);
    mkdirSync(dirname(resolve(seedOpts.file)), { recursive: true });
    writeFileSync(seedOpts.file, JSON.stringify(entries, null, 2) + '\n');
    return { code: 0, output: `Seeded ${entries.length} known failure(s) into ${seedOpts.file}. Give each a reason and a ticket.\n` };
  }
  // A partial run can only judge the entries of the flows it walked (and static, when lint ran).
  const scope = new Set(flows.map((r) => r.flow));
  if (lint) scope.add('static');
  const { newFailures, stale, accepted, ignored } = compare(findings, knownFailures.filter((e) => scope.has(e.flow)));
  const out = [];
  if (newFailures.length) out.push(`New failures (${newFailures.length}): fix them, or add to known-failures with a reason and ticket.`, ...newFailures.map(line));
  if (stale.length) out.push(`Stale entries (${stale.length}): no longer found. Remove them from known-failures.`, ...stale.map(line));
  const bad = newFailures.length + stale.length;
  out.push(`${bad ? 'FAIL' : 'PASS'}: ${newFailures.length} new, ${stale.length} stale, ${accepted.length} known, ${ignored.length} not gated (optional / needs-human).`);
  out.push('Automated checks cover only part of the problem; this gate is not proof of accessibility.');
  return { code: bad ? 1 : 0, output: out.join('\n') + '\n' };
}

/** Real walk: Chromium, every width, narrowest first. Partial aria snapshots compared only if a file exists. */
export async function browserWalk(config, flows, { baseUrl, widths, snapshotsDir }) {
  const { chromium, expect } = await import('@playwright/test');
  const { walkFlow } = await import('../walk/run.mjs');
  const browser = await chromium.launch();
  try {
    const results = [];
    for (const flow of flows) {
      const findings = [], checkpoints = new Set();
      for (const width of widths) {
        const context = await browser.newContext({ viewport: { width, height: width <= 390 ? 800 : 900 } });
        const page = await context.newPage();
        try {
          const r = await walkFlow(page, flow, { baseUrl, width });
          findings.push(...r.findings); r.checkpoints.forEach((c) => checkpoints.add(c));
          const file = join(snapshotsDir, `${flow.id}.aria.yml`);
          if (width === widths[widths.length - 1] && existsSync(file)) {
            try { await expect(page.locator('body')).toMatchAriaSnapshot(readFileSync(file, 'utf8')); }
            catch (e) {
              findings.push({ id: `aria-snapshot|${flow.id}`, flow: flow.id, checkpoint: 'end of flow', width, source: 'aria-snapshot', rule: 'aria-snapshot', wcag: ['1.3.1'], severity: 'required', impact: null, target: file, message: String(e.message).split('\n')[0], evidence: 'browser', url: null });
            }
          }
        } finally { await context.close(); }
      }
      results.push({ flow: flow.id, findings, checkpoints: [...checkpoints] });
    }
    return results;
  } finally { await browser.close(); }
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string', default: 'a11y.config.json' }, flows: { type: 'string', default: 'main' }, lint: { type: 'string' }, seed: { type: 'boolean', default: false } } });
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  const sel = values.flows;
  const flows = sel === 'all' ? config.flows : sel === 'main' ? config.flows.filter((f) => (f.priority ?? 'main') === 'main') : sel.split(',').map((id) => config.flows.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${values.config}`); })());
  const kfPath = config.gate?.knownFailures ?? 'docs/accessibility/known-failures.json';
  const knownFailures = existsSync(kfPath) ? JSON.parse(readFileSync(kfPath, 'utf8')) : [];
  const widths = [...(config.widths ?? [320, 390, 1280])].sort((a, b) => a - b);
  const { lintToFindings } = await import('../static/lint-to-findings.mjs');
  const res = await runGate({
    walk: () => browserWalk(config, flows, { baseUrl: config.stack?.app?.baseUrl ?? '', widths, snapshotsDir: join(dirname(kfPath), 'aria') }),
    lint: values.lint ? () => lintToFindings(JSON.parse(readFileSync(values.lint, 'utf8'))) : undefined,
    knownFailures,
    seed: values.seed ? { file: kfPath, reason: 'Seeded from the first audit', ticket: '', today: new Date().toISOString().slice(0, 10) } : undefined,
  });
  process.stdout.write(res.output);
  return res.code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => process.exit(c), (e) => { console.error(`Gate could not run: ${e.message}`); process.exit(2); });
}
