// Turns config steps (docs/decisions.md, Config) into Playwright actions.

const LOCATOR_KEYS = ['role', 'label', 'text', 'testId', 'css'];
const ACTIONS = ['goto', 'click', 'fill', 'press', 'waitFor', 'scan'];

/** Pure: a locator spec from the config → { method, args }. Throws on an unusable spec. */
export function locatorSpec(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('Step target must be an object such as { "role": "button", "name": "Save" }');
  const key = LOCATOR_KEYS.find((k) => spec[k] !== undefined);
  if (!key) throw new Error(`Step target needs one of: ${LOCATOR_KEYS.join(', ')}`);
  switch (key) {
    case 'role': {
      const opts = {};
      if (spec.name !== undefined) opts.name = spec.name;
      if (spec.level !== undefined) opts.level = spec.level;
      return { method: 'getByRole', args: Object.keys(opts).length ? [spec.role, opts] : [spec.role] };
    }
    case 'label': return { method: 'getByLabel', args: [spec.label] };
    case 'text': return { method: 'getByText', args: [spec.text] };
    case 'testId': return { method: 'getByTestId', args: [spec.testId] };
    default: return { method: 'locator', args: [spec.css] };
  }
}

export function resolveLocator(page, spec) {
  const { method, args } = locatorSpec(spec);
  return page[method](...args);
}

/** Pure: which action a step is, and its argument. Never includes a secret value. */
export function describeStep(step) {
  const action = ACTIONS.find((a) => step[a] !== undefined);
  if (!action) throw new Error(`Unknown step: ${JSON.stringify(step)}. Actions: ${ACTIONS.join(', ')}`);
  const arg = step[action];
  if (action === 'fill') return { action, text: `fill ${JSON.stringify(arg)} with ${step.valueEnv ? `$${step.valueEnv}` : 'a value'}` };
  return { action, text: `${action} ${typeof arg === 'string' ? arg : JSON.stringify(arg)}` };
}

/**
 * Run one non-scan step. `state.lastClick` keeps the last clicked locator (the dialog check's opener).
 * Returns the `scan` step untouched for the caller to handle.
 */
export async function runStep(page, step, { baseUrl = '', env = process.env, state = {} } = {}) {
  const { action } = describeStep(step);
  if (action === 'scan') return step;
  const arg = step[action];
  if (action === 'goto') await page.goto(new URL(arg, baseUrl || undefined).toString());
  else if (action === 'press') await page.keyboard.press(arg);
  else if (action === 'waitFor') await resolveLocator(page, arg).first().waitFor();
  else if (action === 'click') { const l = resolveLocator(page, arg).first(); await l.click(); state.lastClick = l; }
  else if (action === 'fill') {
    let value = step.value;
    if (step.valueEnv !== undefined) {
      value = env[step.valueEnv];
      if (value === undefined) throw new Error(`Environment variable ${step.valueEnv} is not set (needed by a fill step)`);
    }
    await resolveLocator(page, arg).first().fill(String(value ?? ''));
  }
  return null;
}
