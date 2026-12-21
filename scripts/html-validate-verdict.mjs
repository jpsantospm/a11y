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
