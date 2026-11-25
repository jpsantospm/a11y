// html-validate on the rendered DOM of a scan (page.content()), only the Accessibility and Document rule groups.
import { SOURCE, SEVERITY, makeFinding } from '../findings.mjs';
import { WCAG_BY_RULE } from '../gate/lint-readers.mjs';
import { stableSelector } from './checks.mjs';

// html-validate's rule groups (https://html-validate.org/rules/). Everything else (style, syntax, deprecated) is not a11y.
export const RENDERED_RULES = new Set([
  // Accessibility
  'area-alt', 'aria-hidden-body', 'aria-label-misuse', 'empty-heading', 'empty-title', 'hidden-focusable', 'long-title',
  'multiple-labeled-controls', 'no-abstract-role', 'no-autoplay', 'no-redundant-aria-label', 'no-redundant-for', 'no-redundant-role',
  'prefer-native-element', 'svg-focusable', 'text-content', 'unique-landmark', 'valid-autocomplete', 'valid-for', 'meta-refresh',
  'wcag/h30', 'wcag/h32', 'wcag/h36', 'wcag/h37', 'wcag/h63', 'wcag/h67', 'wcag/h71',
  // Document
  'doctype-html', 'no-dup-id', 'no-multiple-main', 'valid-id', 'form-dup-name', 'map-dup-name', 'map-id-name',
]);

let validator;
async function getValidator() {
  if (!validator) {
    const { HtmlValidate } = await import('html-validate');
    validator = new HtmlValidate({ root: true, extends: ['html-validate:recommended'] });
  }
  return validator;
}

/** Findings for one HTML string. `ctx` = { flow, checkpoint, width, evidence, url }. Error → required, warning → recommended. */
export async function checkRenderedHtml(html, ctx) {
  const report = await (await getValidator()).validateString(html);
  const out = [];
  const seen = new Map();
  for (const m of report.results.flatMap((r) => r.messages)) {
    if (!RENDERED_RULES.has(m.ruleId)) continue;
    const target = m.selector ?? `line ${m.line}:${m.column}`;
    const stable = m.selector ? stableSelector(m.selector) : 'document';
    const key = `${m.ruleId}|${stable}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    out.push(makeFinding({ ...ctx, evidence: ctx.evidence ?? 'browser' }, {
      source: SOURCE.RENDERED_HTML, rule: m.ruleId, wcag: WCAG_BY_RULE[m.ruleId] ?? [],
      severity: m.severity >= 2 ? SEVERITY.REQUIRED : SEVERITY.RECOMMENDED, target, idTarget: n ? `${stable}#${n}` : stable, message: m.message,
    }));
  }
  return out;
}
