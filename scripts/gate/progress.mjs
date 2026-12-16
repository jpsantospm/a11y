// The gate's terminal output: stack events become progress steps (stderr), the result lines carry colour roles (stdout).
import { STACK_STEP, STACK_STATUS } from './stack.mjs';

const LABELS = { [STACK_STEP.setup]: () => 'run app setup', [STACK_STEP.mock]: (s) => `start mock (${s})`, [STACK_STEP.app]: (s) => `start app (${s})`, [STACK_STEP.ready]: (s) => `stack ready (${s})`, [STACK_STEP.stop]: (s) => `stop stack (${s})` };

/**
 * An `onEvent` for stack.mjs that draws each event on `report` (see output.mjs). An unknown step is ignored.
 * When the stop begins, any step still open (a signal arrived mid-start) is failed first, so no spinner stays half drawn;
 * the late event of such a step is then dropped.
 */
export function stackProgress(report) {
  const open = new Map();
  return ({ step, status, state, url, log, ms }) => {
    if (!Object.hasOwn(LABELS, step)) return;
    const label = LABELS[step](state);
    if (status === STACK_STATUS.start) {
      if (step === STACK_STEP.stop) for (const [k, s] of open) { s.fail(); open.delete(k); }
      const s = report.step(label);
      if (url) s.verbose(`waiting for ${url}`);
      if (log) s.verbose(`log: ${log}`);
      open.set(step, s);
      return;
    }
    const s = open.get(step) ?? (step === STACK_STEP.ready ? report.step(label) : null);
    if (!s) return;
    open.delete(step);
    if (ms !== undefined) s.verbose(`${ms} ms`);
    s[status === STACK_STATUS.ok ? 'pass' : 'fail']();
  };
}

/** The role of a result line, set where the line is built (gate.mjs). Colour only adds to the words and marks the text already has. */
export const ROLES = Object.freeze({ PASS: 'pass', FAIL: 'fail', WARN: 'warn', HEADING: 'bold', DIM: 'dim', PLAIN: 'plain' });

/** The result as text, each physical line styled by its role with `style` from output.mjs. A plain `style` returns the plain text. */
export const colorLines = (lines, style) => lines.flatMap(({ role, text }) => text.split('\n').map((l) => (role === ROLES.PLAIN ? l : style[role](l)))).join('\n') + '\n';
