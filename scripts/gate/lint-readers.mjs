// Lint report readers for the gate: ESLint JSON (`eslint -f json`) and html-validate JSON (`html-validate -f json`).
// The format is detected from the content. A lint warning is `recommended`; an error is `required` only when a cited criterion is within the project's target (`severityFor`).
// The gate reads every message of the report: the report comes from the gate-only lint config (references/stacks.md), which
// holds only accessibility rules. WCAG criteria are attached only where known (the jsx-a11y map, html-validate's wcag/h* rules).
import { readFileSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { SOURCE, SEVERITY, DEFAULT_TARGET, severityFor, makeFinding } from '../findings.mjs';

// Rule -> WCAG criteria, as cited on each rule's docs page (eslint-plugin-jsx-a11y 6.10.2). 4.1.1 (cited by `scope`) is dropped: WCAG 2.2 removed it.
// Empty list = best practice, not a cited A/AA criterion.
export const JSX_A11Y_CRITERIA = {
  'jsx-a11y/accessible-emoji': ['1.1.1'], // deprecated in 6.10.2
  'jsx-a11y/alt-text': ['1.1.1'],
  'jsx-a11y/anchor-has-content': ['2.4.4', '4.1.2'],
  'jsx-a11y/anchor-is-valid': ['2.1.1'],
  'jsx-a11y/anchor-ambiguous-text': [],
  'jsx-a11y/aria-activedescendant-has-tabindex': [],
  'jsx-a11y/aria-props': ['4.1.2'],
  'jsx-a11y/aria-proptypes': ['4.1.2'],
  'jsx-a11y/aria-role': ['4.1.2'],
  'jsx-a11y/aria-unsupported-elements': ['4.1.2'],
  'jsx-a11y/autocomplete-valid': ['1.3.5'],
  'jsx-a11y/click-events-have-key-events': ['2.1.1'],
  'jsx-a11y/control-has-associated-label': ['1.3.1', '3.3.2', '4.1.2'],
  'jsx-a11y/heading-has-content': ['2.4.6'],
  'jsx-a11y/html-has-lang': ['3.1.1'],
  'jsx-a11y/iframe-has-title': ['2.4.1', '4.1.2'],
  'jsx-a11y/img-redundant-alt': [],
  'jsx-a11y/interactive-supports-focus': ['2.1.1'],
  'jsx-a11y/label-has-associated-control': ['1.3.1', '3.3.2', '4.1.2'],
  'jsx-a11y/label-has-for': ['1.3.1', '3.3.2', '4.1.2'], // deprecated in 6.10.2
  'jsx-a11y/lang': ['3.1.1'],
  'jsx-a11y/media-has-caption': ['1.2.2', '1.2.3'],
  'jsx-a11y/mouse-events-have-key-events': ['2.1.1'],
  'jsx-a11y/no-access-key': [],
  'jsx-a11y/no-aria-hidden-on-focusable': [],
  'jsx-a11y/no-autofocus': [],
  'jsx-a11y/no-distracting-elements': ['2.2.2'],
  'jsx-a11y/no-interactive-element-to-noninteractive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-element-interactions': ['4.1.2'],
  'jsx-a11y/no-noninteractive-element-to-interactive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-tabindex': ['2.1.1'],
  'jsx-a11y/no-onchange': ['3.2.2'], // deprecated in 6.10.2
  'jsx-a11y/no-redundant-roles': [],
  'jsx-a11y/no-static-element-interactions': ['4.1.2'],
  'jsx-a11y/prefer-tag-over-role': [],
  'jsx-a11y/role-has-required-aria-props': ['4.1.2'],
  'jsx-a11y/role-supports-aria-props': ['4.1.2'],
  'jsx-a11y/scope': ['1.3.1'],
  'jsx-a11y/tabindex-no-positive': ['2.4.3'],
};

// html-validate's WCAG technique rules (H30 etc.).
export const HTML_VALIDATE_CRITERIA = {
  'wcag/h30': ['2.4.4'], 'wcag/h32': ['3.2.2'], 'wcag/h36': ['1.1.1'], 'wcag/h37': ['1.1.1'],
  'wcag/h63': ['1.3.1'], 'wcag/h67': ['1.1.1'], 'wcag/h71': ['1.3.1', '3.3.2'],
};

export const WCAG_BY_RULE = { ...JSX_A11Y_CRITERIA, ...HTML_VALIDATE_CRITERIA };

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
      const wcag = WCAG_BY_RULE[m.ruleId] ?? [];
      out.push(makeFinding(
        { flow: 'static', checkpoint: rel, width: null, evidence: 'code' },
        { source: SOURCE.LINT, rule: m.ruleId, wcag, severity: m.severity >= 2 ? severityFor(wcag, target) : SEVERITY.RECOMMENDED, target: `${rel}:${m.line}:${m.column}`, idTarget: `#${n}`, message: m.message },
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
