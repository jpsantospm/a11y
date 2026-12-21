// Lint report readers for the gate: ESLint JSON (`eslint -f json`) and html-validate JSON (`html-validate -f json`).
// The format is detected from the content. A lint warning is `recommended`; an error is `required` only when a cited criterion is within the project's target (`severityFor`).
// The gate reads every message of the report: the report comes from the gate-only lint config (references/stacks.md), which
// holds only accessibility rules. Each rule's WCAG criteria come from `scripts/wcag-by-rule.mjs`.
import { readFileSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { htmlValidateVerdict, htmlValidateCriteria } from '../html-validate-verdict.mjs';
import { SOURCE, SEVERITY, DEFAULT_TARGET, severityFor, makeFinding } from '../findings.mjs';
import { wcagFor } from '../wcag-by-rule.mjs';

// Accessibility rules of the stacks the kit lints (the gate-only config loads only these).
// A missing plugin makes all its rule ids missing, so the plugin name is enough.
export const isA11yRule = (id = '') => /^(jsx-a11y\/|vuejs-accessibility\/|svelte\/|@angular-eslint\/template\/)/.test(id);

const missingRuleId = (m) => /Definition for rule '([^']+)'/.exec(m.message ?? '')?.[1] ?? null;
/** "Definition for rule 'x' was not found" on a rule of an accessibility plugin: that plugin is not loaded. */
const isA11yMissingRule = (m) => { const id = missingRuleId(m); return id !== null && isA11yRule(id); };
/** The same message on any other plugin: a disable comment for a plugin the gate-only config doesn't load. */
const isForeignMissingRule = (m) => { const id = missingRuleId(m); return id !== null && !isA11yRule(id); };
/** The plugin of a rule id: everything before the last `/` (`react-hooks/refs` -> `react-hooks`, `@next/next/x` -> `@next/next`). A core rule has none. */
const pluginOf = (id) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : null);

const messagesOf = (report) => report.flatMap((f) => f.messages ?? []);

/** 'html-validate' when messages carry its ruleUrl/selector or `wcag/` rule ids; otherwise 'eslint'. */
export function detectFormat(report) {
  const hv = messagesOf(report).some((m) => 'ruleUrl' in m || 'selector' in m || /^wcag\/h\d+$/.test(m.ruleId ?? ''));
  return hv ? 'html-validate' : 'eslint';
}

/**
 * A report we can trust: a list of per-file results with filePath and messages. An empty list `[]` is valid and clean:
 * html-validate prints it when nothing is wrong, and ESLint fails by itself when no file matches. For ESLint, a
 * "Definition for rule" error on an accessibility rule means its plugin is missing; on any other rule it is ignored.
 * Returns an error message, or null when the report is usable.
 */
export function lintReportProblem(report) {
  if (!Array.isArray(report)) return 'the lint report is not a list of file results (expected `eslint -f json` or `html-validate -f json` output)';
  if (report.some((f) => typeof f?.filePath !== 'string' || !Array.isArray(f.messages))) return 'the lint report is not ESLint or html-validate JSON (file results need filePath and messages)';
  for (const f of report) {
    const fatal = f.messages.find((m) => m.fatal === true);
    if (fatal) return `${f.filePath}: ${fatal.message ?? 'parse error'} (the file could not be linted)`;
  }
  const missing = messagesOf(report).find(isA11yMissingRule);
  if (missing) return `a lint plugin is not loaded in the eslint config (${missing.message})`;
  return null;
}

/**
 * @typedef {{ count: number, plugins: string[] }} LintSkipped  Messages dropped as "Definition for rule … was not found" on a plugin the config doesn't load: how many, and which plugins (unique, sorted).
 * @typedef {{ findings: import('../findings.mjs').Finding[], skipped: LintSkipped }} LintRead
 */

/** Adds up skips: the counts, and the plugins (unique, sorted).
 * @param {LintSkipped[]} list @returns {LintSkipped} */
const mergeSkipped = (list) => ({ count: list.reduce((n, x) => n + x.count, 0), plugins: [...new Set(list.flatMap((x) => x.plugins))].sort() });

/** One finding per message. A warning is recommended; an error goes through `severityFor`: required only when a cited WCAG criterion of the rule is within `target`, else recommended. The id is file + rule + occurrence. `skipped` counts the dropped foreign-plugin messages.
 * @returns {LintRead} */
export function readLintReport(report, { cwd = process.cwd(), target = DEFAULT_TARGET } = {}) {
  const out = [];
  let count = 0;
  const plugins = new Set();
  for (const file of report) {
    const rel = isAbsolute(file.filePath) ? relative(cwd, file.filePath) : file.filePath;
    const counts = new Map();
    for (const m of file.messages) {
      if (isForeignMissingRule(m)) { // a disable comment naming a plugin the gate-only config doesn't load
        count++;
        const plugin = pluginOf(/** @type {string} */ (missingRuleId(m)));
        if (plugin) plugins.add(plugin);
        continue;
      }
      if (!m.ruleId) continue; // parse errors and the like have no rule
      const n = counts.get(m.ruleId) ?? 0;
      counts.set(m.ruleId, n + 1);
      const wcag = htmlValidateCriteria(m.ruleId, m.context, wcagFor(m.ruleId, m.message));
      const verdict = htmlValidateVerdict(m.ruleId);
      out.push(makeFinding(
        { flow: 'static', checkpoint: rel, width: null, evidence: 'code' },
        { source: SOURCE.LINT, rule: m.ruleId, wcag, severity: verdict?.severity ?? (m.severity >= 2 ? severityFor(wcag, target) : SEVERITY.RECOMMENDED), target: `${rel}:${m.line}:${m.column}`, idTarget: `#${n}`, message: verdict?.message ?? m.message },
      ));
    }
  }
  return { findings: out, skipped: mergeSkipped([{ count, plugins: [...plugins] }]) };
}

/**
 * Findings of every report file. Collects all problems (unreadable file, bad JSON, wrong shape) before failing: throws one
 * Error whose `problems` array has one `<path>: <reason>` entry per failing file. `skipped` adds up the files' skips.
 * @returns {LintRead}
 */
export function readLintReportFiles(paths, { target } = {}) {
  const problems = [], findings = [];
  const skips = [];
  for (const path of paths) {
    try {
      const report = JSON.parse(readFileSync(path, 'utf8'));
      const problem = lintReportProblem(report);
      if (problem) problems.push(`${path}: ${problem}`);
      else {
        const read = readLintReport(report, { target });
        findings.push(...read.findings);
        skips.push(read.skipped);
      }
    } catch (e) { problems.push(`${path}: ${e.message}`); }
  }
  if (problems.length) throw Object.assign(new Error(problems.join('; ')), { problems });
  return { findings, skipped: mergeSkipped(skips) };
}
