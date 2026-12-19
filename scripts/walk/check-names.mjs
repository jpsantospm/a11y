// @ts-check
// The walk's check names, with no imports: the gate's result text reads them without loading the walk's dependencies (checks.mjs needs axe).

/** What the gate runs (runChecks `only`). */
export const GATE_CHECKS = ['dialog', 'axe', 'rendered-html']; // a plain array: walkFlows types `only` as string[]

/** Every check `runChecks` knows, in run order. */
export const CHECK_NAMES = Object.freeze(['dialog', 'axe', 'rendered-html', 'structure', 'keyboard', 'labels', 'contrast', 'reflow', 'zoom', 'spacing', 'motion']);
