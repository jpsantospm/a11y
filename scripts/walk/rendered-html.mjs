// html-validate on the rendered DOM of a scan (page.content()): its a11y preset plus heading-level.
import { SOURCE, SEVERITY, severityFor, makeFinding } from '../findings.mjs';
import { wcagFor } from '../wcag-by-rule.mjs';
import { stableSelector } from './checks.mjs';

// html-validate's own `html-validate:a11y` preset (https://html-validate.org/usage/presets.html; it holds the Accessibility
// rules plus no-dup-id, no-redundant-role and unique-landmark), and heading-level from the Document preset as a warning.
// Rules that are not about accessibility are off: the rendered DOM of an app is not the place for them.
// Severity does not come from this config: every error goes through severityFor with the rule's criteria from scripts/wcag-by-rule.mjs.
// `heading-level` is switched on (it is in the Document preset, not this one); the rest of the rules are the preset's own.
// One problem, one finding: a rule axe already checks on the same rendered page is off here (AXE_COVERED), so it is reported once, by axe.
// Each entry: html-validate rule → the axe rule (run with the walk's AXE_TAGS) that checks the same thing on the DOM. Only exact overlaps are listed:
// html-validate's `aria-label-misuse` (axe's `aria-prohibited-attr` may only ask a human), `text-content` and `wcag/h30` (name rules that differ at the edges),
// `dialog-name` (axe's `aria-dialog-name` is not in the walk's tags), `heading-level`, `empty-heading` and `unique-landmark` (axe's are best practices, not run) stay on.
export const AXE_COVERED = Object.freeze({
  'area-alt': { axe: 'area-alt', reason: 'same check: an <area> with href needs a text alternative' },
  'aria-allowed-attr': { axe: 'aria-allowed-attr', reason: 'same check: ARIA attributes allowed for the element\'s role' },
  'aria-hidden-body': { axe: 'aria-hidden-body', reason: 'same check: aria-hidden on <body>' },
  'empty-title': { axe: 'document-title', reason: 'same check: the page has a non-empty <title>' },
  'hidden-focusable': { axe: 'aria-hidden-focus', reason: 'same check: no focusable element inside aria-hidden content' },
  'meta-refresh': { axe: 'meta-refresh', reason: 'same check: no timed <meta http-equiv="refresh">' },
  'no-abstract-role': { axe: 'aria-roles', reason: 'same check: role values must be valid, non-abstract roles' },
  'valid-autocomplete': { axe: 'autocomplete-valid', reason: 'same check: autocomplete tokens must be valid for the input' },
  'wcag/h36': { axe: 'input-image-alt', reason: 'same check: <input type="image"> needs alt text' },
  'wcag/h37': { axe: 'image-alt', reason: 'same check: <img> needs alt text' },
});

export const RENDERED_CONFIG = {
  root: true,
  extends: ['html-validate:a11y'],
  rules: { 'heading-level': 'warn', 'no-implicit-button-type': 'off', 'deprecated-rule': 'off', ...Object.fromEntries(Object.keys(AXE_COVERED).map((r) => [r, 'off'])) },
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
    const wcag = wcagFor(m.ruleId);
    out.push(makeFinding({ ...ctx, evidence: ctx.evidence ?? 'browser' }, {
      source: SOURCE.RENDERED_HTML, rule: m.ruleId, wcag,
      severity: m.severity >= 2 ? severityFor(wcag, ctx.target) : SEVERITY.RECOMMENDED, target, idTarget: n ? `${stable}#${n}` : stable, message: m.message,
    }));
  }
  return out;
}
