// @ts-check
// Where the kit overrides what html-validate says about a rule: one place, read by the rendered-HTML check and the lint reader.
import { SEVERITY } from './findings.mjs';

/** html-validate's `wcag/h32` (a <form> needs a submit button). H32 is a sufficient technique for 3.2.2, not a failure condition, so a hit is never `required`. */
export const H32_RULE = 'wcag/h32';
const H32_MESSAGE = 'No submit button was found for this <form> in this markup. H32 is only one way to meet 3.2.2: if the form has a field a person can change, confirm that changing it does not change the context on its own; if it has no field a person can change, ignore this. A submit button may sit outside the form and point to it with form="<id>" (another step, an embedded payment frame).';

/**
 * The kit's own severity and message for a rule html-validate reports, or undefined when html-validate's stand (warning → recommended, error → `severityFor`).
 * @param {string} ruleId @returns {{ severity: string, message: string } | undefined}
 */
export function htmlValidateVerdict(ruleId) {
  return ruleId === H32_RULE ? { severity: SEVERITY.NEEDS_HUMAN, message: H32_MESSAGE } : undefined;
}

/**
 * The WCAG criteria an html-validate message cites. `text-content` is three checks in one rule (`context.textContent`): only "accessible" (an element with no accessible text, e.g. an empty
 * `<button>`) is 4.1.2; "none" (an `<option>` with a label and text) and "required" (a custom element whose metadata asks for text; no built-in element does) are HTML validity, which no criterion covers (4.1.1 Parsing is obsolete in WCAG 2.2).
 * With no `context` (a report that does not carry it) the rule's own criteria stand.
 * @param {string} ruleId @param {{ textContent?: string } | undefined} context @param {readonly string[]} criteria @returns {readonly string[]}
 */
export function htmlValidateCriteria(ruleId, context, criteria) {
  return ruleId === 'text-content' && context?.textContent && context.textContent !== 'accessible' ? [] : criteria;
}
