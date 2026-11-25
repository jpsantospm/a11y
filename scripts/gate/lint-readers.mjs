// Lint report readers for the gate: ESLint JSON (`eslint -f json`) and html-validate JSON (`html-validate -f json`).
// The format is detected from the content. A lint error is `required`, a warning is `recommended`.
// WCAG criteria are attached only where known (the jsx-a11y map, html-validate's wcag/h* rules).
import { relative, isAbsolute } from 'node:path';
import { SOURCE, SEVERITY, makeFinding } from '../findings.mjs';

// Rule -> WCAG criteria. Empty list = best practice, not a cited A/AA criterion.
export const JSX_A11Y_CRITERIA = {
  'jsx-a11y/alt-text': ['1.1.1'],
  'jsx-a11y/anchor-has-content': ['2.4.4', '4.1.2'],
  'jsx-a11y/anchor-is-valid': ['2.1.1', '4.1.2'],
  'jsx-a11y/aria-activedescendant-has-tabindex': ['2.1.1'],
  'jsx-a11y/aria-props': ['4.1.2'],
  'jsx-a11y/aria-proptypes': ['4.1.2'],
  'jsx-a11y/aria-role': ['4.1.2'],
  'jsx-a11y/aria-unsupported-elements': ['4.1.2'],
  'jsx-a11y/autocomplete-valid': ['1.3.5'],
  'jsx-a11y/click-events-have-key-events': ['2.1.1'],
  'jsx-a11y/control-has-associated-label': ['1.3.1', '4.1.2'],
  'jsx-a11y/heading-has-content': ['2.4.6'],
  'jsx-a11y/html-has-lang': ['3.1.1'],
  'jsx-a11y/iframe-has-title': ['4.1.2'],
  'jsx-a11y/img-redundant-alt': [],
  'jsx-a11y/interactive-supports-focus': ['2.1.1'],
  'jsx-a11y/label-has-associated-control': ['1.3.1', '3.3.2'],
  'jsx-a11y/lang': ['3.1.1'],
  'jsx-a11y/media-has-caption': ['1.2.2'],
  'jsx-a11y/mouse-events-have-key-events': ['2.1.1'],
  'jsx-a11y/no-access-key': [],
  'jsx-a11y/no-autofocus': [],
  'jsx-a11y/no-distracting-elements': ['2.2.2'],
  'jsx-a11y/no-interactive-element-to-noninteractive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-element-interactions': ['2.1.1', '4.1.2'],
  'jsx-a11y/no-noninteractive-element-to-interactive-role': ['4.1.2'],
  'jsx-a11y/no-noninteractive-tabindex': [],
  'jsx-a11y/no-redundant-roles': [],
  'jsx-a11y/no-static-element-interactions': ['2.1.1', '4.1.2'],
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

const messagesOf = (report) => report.flatMap((f) => f.messages ?? []);

/** 'html-validate' when messages carry its ruleUrl/selector or `wcag/` rule ids; otherwise 'eslint'. */
export function detectFormat(report) {
  const hv = messagesOf(report).some((m) => 'ruleUrl' in m || 'selector' in m || /^wcag\/h\d+$/.test(m.ruleId ?? ''));
  return hv ? 'html-validate' : 'eslint';
}

/**
 * A report we can trust: a non-empty list of per-file results with filePath and messages. An empty list means the
 * linter checked nothing (wrong glob or ignores). For ESLint, a "Definition for rule" error means a plugin is missing.
 * Returns an error message, or null when the report is usable.
 */
export function lintReportProblem(report) {
  if (!Array.isArray(report)) return 'the lint report is not a list of file results (expected `eslint -f json` or `html-validate -f json` output)';
  if (!report.length) return 'the lint report is empty: the linter checked no files (check the command and the ignores)';
  if (report.some((f) => typeof f?.filePath !== 'string' || !Array.isArray(f.messages))) return 'the lint report is not ESLint or html-validate JSON (file results need filePath and messages)';
  const missing = messagesOf(report).find((m) => /Definition for rule '/.test(m.message ?? ''));
  if (missing) return `a lint plugin is not loaded in the eslint config (${missing.message})`;
  return null;
}

// ESLint reports every rule of the project's config; keep the accessibility ones. html-validate's config is the project's own.
const isA11yRule = (id) => /a11y|accessib/i.test(id ?? '');

/** One finding per message. Error → required, warning → recommended. The id is file + rule + occurrence. */
export function readLintReport(report, { cwd = process.cwd() } = {}) {
  const format = detectFormat(report);
  const out = [];
  for (const file of report) {
    const rel = isAbsolute(file.filePath) ? relative(cwd, file.filePath) : file.filePath;
    const counts = new Map();
    for (const m of file.messages) {
      if (!m.ruleId) continue; // parse errors and the like have no rule
      if (format === 'eslint' && !isA11yRule(m.ruleId)) continue;
      const n = counts.get(m.ruleId) ?? 0;
      counts.set(m.ruleId, n + 1);
      out.push(makeFinding(
        { flow: 'static', checkpoint: rel, width: null, evidence: 'code' },
        { source: SOURCE.LINT, rule: m.ruleId, wcag: WCAG_BY_RULE[m.ruleId] ?? [], severity: m.severity >= 2 ? SEVERITY.REQUIRED : SEVERITY.RECOMMENDED, target: `${rel}:${m.line}:${m.column}`, idTarget: `#${n}`, message: m.message },
      ));
    }
  }
  return out;
}
