// The gate's terminal output: stack events become progress steps (stderr), the result text gets colour roles (stdout).
const LABELS = { setup: () => 'run app setup', mock: (s) => `start mock (${s})`, app: (s) => `start app (${s})`, ready: (s) => `stack ready (${s})`, stop: (s) => `stop stack (${s})` };

/** An `onEvent` for stack.mjs that draws each event on `report` (see output.mjs). */
export function stackProgress(report) {
  const open = new Map();
  return ({ step, status, state, url, log, ms }) => {
    const label = LABELS[step](state);
    if (status === 'start') {
      const s = report.step(label);
      if (url) s.verbose(`waiting for ${url}`);
      if (log) s.verbose(`log: ${log}`);
      open.set(step, s);
      return;
    }
    const s = open.get(step) ?? report.step(label);
    open.delete(step);
    if (ms !== undefined) s.verbose(`${ms} ms`);
    s[status === 'ok' ? 'pass' : 'fail']();
  };
}

// First match wins: [pattern, role]. Colour only adds to the words and marks the text already has.
const ROLES = [
  [/^PASSED/, 'pass'],
  [/^(FAILED|COULD NOT FINISH)/, 'fail'],
  [/^(New required failures|Stale entries|ARIA snapshot differences|Gate could not finish|Not seeding)/, 'fail'],
  [/^(Warning|Unstable|Orphan|Couldn't compare)/, 'warn'],
  [/^(State |Seed summary|Seeded )/, 'bold'],
  [/^ /, 'dim'],
];

/** The result text with a role per line, using `style` from output.mjs. A plain `style` returns the text unchanged. */
export const colorResult = (text, style) => text.split('\n').map((l) => { const role = ROLES.find(([re]) => re.test(l))?.[1]; return role ? style[role](l) : l; }).join('\n');
