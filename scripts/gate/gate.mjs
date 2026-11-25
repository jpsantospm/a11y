#!/usr/bin/env node
// Failure-baseline gate. Usage: see README.md in this folder.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { compare, seed } from './ratchet.mjs';
import { SEVERITY, SOURCE, makeFinding } from '../findings.mjs';

// Heuristic checks (focus visibility, contrast estimates, order, reflow...) are too noisy for a gate.
export const GATE_SOURCES = [SOURCE.AXE, SOURCE.DIALOG, SOURCE.LINT, SOURCE.ARIA_SNAPSHOT];

const line = (f) => `  - ${f.rule} at ${f.flow} / ${f.checkpoint}: ${f.target}`;

/**
 * Pure core. walk() -> [{ flow, findings, checkpoints }] (omit for a lint-only gate); lint() -> findings[] (omit when lint
 * was not asked for). Returns { code, output, findings }: 0 pass, 1 new/stale failures, 2 a tool produced no valid result.
 */
export async function runGate({ walk, lint, knownFailures = [], seed: seedOpts }) {
  let flows = [], lintFindings = [];
  try {
    if (!walk && !lint) throw new Error('nothing to check: no walk and no lint report');
    if (walk) {
      flows = await walk();
      if (!Array.isArray(flows) || !flows.length) throw new Error('the walk returned no flows');
      for (const r of flows) {
        if (!Array.isArray(r.findings)) throw new Error(`the walk of "${r.flow}" returned no findings list`);
        if (!r.checkpoints?.length) throw new Error(`the walk of "${r.flow}" reached no scan checkpoint`);
      }
    }
    if (lint) {
      lintFindings = lint();
      if (!Array.isArray(lintFindings)) throw new Error('the lint report has no findings list');
    }
  } catch (e) {
    return { code: 2, findings: [], output: `Gate could not run: ${e.message}\nNo valid result, so the gate fails. It never passes silently.\n` };
  }
  const findings = [...flows.flatMap((r) => r.findings), ...lintFindings].filter((f) => GATE_SOURCES.includes(f.source));
  if (seedOpts) {
    if (knownFailures.length && !seedOpts.force) {
      return { code: 2, findings, output: `Not seeding: ${seedOpts.file} already has ${knownFailures.length} entr${knownFailures.length === 1 ? 'y' : 'ies'}. Use --force to overwrite them (their reasons and tickets are lost).\n` };
    }
    const entries = seed(findings, seedOpts);
    mkdirSync(dirname(resolve(seedOpts.file)), { recursive: true });
    writeFileSync(seedOpts.file, JSON.stringify(entries, null, 2) + '\n');
    return { code: 0, findings, output: `Seeded ${entries.length} known failure(s) into ${seedOpts.file}. Give each a reason and a ticket.\n` };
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
  if (!walk) out.push('Lint only: the browser walk was not run.');
  out.push('Automated checks cover only part of the problem; this gate is not proof of accessibility.');
  return { code: bad ? 1 : 0, findings, output: out.join('\n') + '\n' };
}

/** The aria snapshot comparison for the end state of a flow, if `<snapshotsDir>/<flow>.aria.yml` exists. */
async function ariaSnapshotFindings(page, { flow, width }, snapshotsDir) {
  const file = join(snapshotsDir, `${flow.id}.aria.yml`);
  if (!existsSync(file)) return [];
  const { expect } = await import('@playwright/test');
  try { await expect(page.locator('body')).toMatchAriaSnapshot(readFileSync(file, 'utf8')); return []; }
  catch (e) {
    return [makeFinding({ flow: flow.id, checkpoint: 'end of flow', width, evidence: 'browser' }, { source: SOURCE.ARIA_SNAPSHOT, rule: 'aria-snapshot', wcag: ['1.3.1'], severity: SEVERITY.REQUIRED, target: file, message: String(e.message).split('\n')[0] })];
  }
}

/** Real walk through the shared walkFlows; the aria snapshot is compared at the widest width. */
export async function browserWalk(config, flows, { snapshotsDir, evidence }) {
  const { walkFlows } = await import('../walk/run.mjs'); // loaded only when walking: a lint-only gate needs none of the kit's dependencies
  return walkFlows(config, flows, {
    evidence,
    afterWalk: (page, { flow, width, isLast }) => (isLast ? ariaSnapshotFindings(page, { flow, width }, snapshotsDir) : []),
  });
}

export async function main(argv = process.argv.slice(2)) {
  const { values } = parseArgs({ args: argv, options: {
    config: { type: 'string', default: 'a11y.config.json' }, flows: { type: 'string', default: 'main' }, lint: { type: 'string' },
    'lint-only': { type: 'boolean', default: false }, 'no-walk': { type: 'boolean', default: false },
    evidence: { type: 'string', default: 'browser' }, seed: { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
  } });
  const lintOnly = values['lint-only'] || values['no-walk'];
  if (lintOnly && !values.lint) { console.error('Gate could not run: --lint-only needs --lint <eslint-report.json>'); return 2; }
  const config = JSON.parse(readFileSync(values.config, 'utf8'));
  let flows = [];
  if (!lintOnly) {
    const sel = values.flows;
    const all = config.flows ?? [];
    flows = sel === 'all' ? all : sel === 'main' ? all.filter((f) => (f.priority ?? 'main') === 'main') : sel.split(',').map((id) => all.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${values.config}`); })());
  }
  const kfPath = config.gate?.knownFailures ?? 'docs/accessibility/known-failures.json';
  const knownFailures = existsSync(kfPath) ? JSON.parse(readFileSync(kfPath, 'utf8')) : [];
  const { lintToFindings, lintReportProblem } = await import('../static/lint-to-findings.mjs');
  const res = await runGate({
    walk: lintOnly ? undefined : () => browserWalk(config, flows, { snapshotsDir: join(dirname(kfPath), 'aria'), evidence: values.evidence }),
    lint: values.lint ? () => {
      const report = JSON.parse(readFileSync(values.lint, 'utf8'));
      const problem = lintReportProblem(report);
      if (problem) throw new Error(problem);
      return lintToFindings(report, { target: config.target });
    } : undefined,
    knownFailures,
    seed: values.seed ? { file: kfPath, force: values.force, reason: 'Seeded from the first audit', ticket: '', today: new Date().toISOString().slice(0, 10) } : undefined,
  });
  process.stdout.write(res.output);
  // Leave something for the CI artifact: the findings and the verdict.
  const dir = join(resolve(config.docs?.rawOutput ?? '.a11y/'), new Date().toISOString().slice(0, 10), 'gate');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'findings.json'), JSON.stringify(res.findings, null, 2) + '\n');
  writeFileSync(join(dir, 'result.txt'), `exit code ${res.code}\n${res.output}`);
  return res.code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((c) => process.exit(c), (e) => { console.error(`Gate could not run: ${e.message}`); process.exit(2); });
}
