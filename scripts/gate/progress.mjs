// The gate's terminal output: stack events become progress steps (stderr), the result is coloured in output.mjs (stdout).
import { STACK_STEP, STACK_STATUS } from './stack.mjs';

const LABELS = { [STACK_STEP.setup]: () => 'run app setup', [STACK_STEP.mock]: (s) => `start mock (${s})`, [STACK_STEP.app]: (s) => `start app (${s})`, [STACK_STEP.ready]: (s) => `stack ready (${s})`, [STACK_STEP.stop]: (s) => `stop stack (${s})` };

/**
 * An `onEvent` for stack.mjs that draws each event on `report` (see output.mjs). An unknown step is ignored.
 * When the stop begins, any step still open (a signal arrived mid-start) is failed first, so no spinner stays half drawn;
 * the late event of such a step is then dropped.
 */
export function stackProgress(report) {
  const open = new Map();
  return ({ step, status, state, url, log, ms, message }) => {
    if (step === STACK_STEP.env) { if (status === STACK_STATUS.warn) report.info(`${report.style.warn('!')} ${message}`); return; }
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
