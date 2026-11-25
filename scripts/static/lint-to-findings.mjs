#!/usr/bin/env node
// Converts `eslint -f json` output into a11y findings (docs/decisions.md shape).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

// Rule -> WCAG criteria. Empty list = best practice, not a cited A/AA criterion.
export const RULE_CRITERIA = {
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

export function lintToFindings(results, { cwd = process.cwd() } = {}) {
  const out = [];
  for (const file of results) {
    const rel = isAbsolute(file.filePath) ? relative(cwd, file.filePath) : file.filePath;
    for (const m of file.messages ?? []) {
      if (!m.ruleId?.startsWith('jsx-a11y/')) continue;
      const wcag = RULE_CRITERIA[m.ruleId] ?? [];
      const target = `${rel}:${m.line}:${m.column}`;
      out.push({
        id: createHash('sha1').update(['static', rel, m.ruleId, target].join('|')).digest('hex'),
        flow: 'static',
        checkpoint: rel,
        width: null,
        source: 'lint',
        rule: m.ruleId,
        wcag,
        // "required" only when a WCAG criterion is cited (criteria, not conventions)
        severity: wcag.length ? 'required' : 'recommended',
        impact: null,
        target,
        message: m.message,
        evidence: 'code',
        url: null,
      });
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const input = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : readFileSync(0, 'utf8');
  console.log(JSON.stringify(lintToFindings(JSON.parse(input)), null, 2));
}
