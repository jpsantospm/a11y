// html-validate on the rendered DOM of a scan (page.content()): its a11y preset plus heading-level.
import { SOURCE, SEVERITY, severityFor, makeFinding } from '../findings.mjs';
import { WCAG_BY_RULE } from '../gate/lint-readers.mjs';
import { stableSelector } from './checks.mjs';

// html-validate's own `html-validate:a11y` preset (https://html-validate.org/usage/presets.html; it holds the Accessibility
// rules plus no-dup-id, no-redundant-role and unique-landmark), and heading-level from the Document preset as a warning.
// Rules that are not about accessibility are off: the rendered DOM of an app is not the place for them.
// Rules whose docs page (https://html-validate.org/rules/<rule>.html) shows no WCAG level or criterion are set to
// "warn", so they come out as `recommended`; the others keep their preset severity (an error is `required` only if it cites a criterion within the target, through severityFor).
export const RENDERED_CONFIG = {
  root: true,
  extends: ['html-validate:a11y'],
  rules: {
    'heading-level': 'warn', 'no-implicit-button-type': 'off', 'deprecated-rule': 'off',
    'no-abstract-role': 'warn', 'no-dup-id': 'warn', 'no-redundant-aria-label': 'warn', 'no-redundant-for': 'warn',
    'no-redundant-role': 'warn', 'prefer-native-element': 'warn', 'unique-landmark': 'warn', 'valid-autocomplete': 'warn',
  },
};

let validator;
async function getValidator() {
  if (!validator) {
    const { HtmlValidate } = await import('html-validate');
    validator = new HtmlValidate(RENDERED_CONFIG);
  }
  return validator;
}

/** Findings for one HTML string. `ctx` = { flow, checkpoint, width, evidence, url }. Error → severityFor (required when a cited criterion is in the target, else recommended); warning → recommended. */
export async function checkRenderedHtml(html, ctx) {
  const report = await (await getValidator()).validateString(html);
  const out = [];
  const seen = new Map();
  for (const m of report.results.flatMap((r) => r.messages)) {
    if (!m.ruleId) continue; // parse errors have no rule
    const target = m.selector ?? `line ${m.line}:${m.column}`;
    const stable = m.selector ? stableSelector(m.selector) : 'document';
    const key = `${m.ruleId}|${stable}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const wcag = WCAG_BY_RULE[m.ruleId] ?? [];
    out.push(makeFinding({ ...ctx, evidence: ctx.evidence ?? 'browser' }, {
      source: SOURCE.RENDERED_HTML, rule: m.ruleId, wcag,
      severity: m.severity >= 2 ? severityFor(wcag, ctx.target) : SEVERITY.RECOMMENDED, target, idTarget: n ? `${stable}#${n}` : stable, message: m.message,
    }));
  }
  return out;
}
