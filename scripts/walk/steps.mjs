// Turns config steps (see schema/a11y.config.schema.json) into Playwright actions.

const LOCATOR_KEYS = ['role', 'label', 'text', 'testId', 'css'];
const ACTIONS = ['goto', 'click', 'fill', 'press', 'waitFor', 'scan', 'ariaSnapshot'];

/** Pure: a locator spec from the config → { method, args, nth? }. Throws on an unusable spec. */
export function locatorSpec(spec) {
  if (!spec || typeof spec !== 'object') throw new Error('Step target must be an object such as { "role": "button", "name": "Save" }');
  const key = LOCATOR_KEYS.find((k) => spec[k] !== undefined);
  if (!key) throw new Error(`Step target needs one of: ${LOCATOR_KEYS.join(', ')}`);
  // `exact` applies to role, label and text only: the schema rejects it on testId and css.
  if (spec.exact !== undefined && typeof spec.exact !== 'boolean') throw new Error('exact must be true or false');
  const base = baseSpec(key, spec);
  if (spec.nth === undefined) return base;
  if (!Number.isInteger(spec.nth) || spec.nth < 0) throw new Error('nth must be a whole number from 0');
  return { ...base, nth: spec.nth };
}

function baseSpec(key, spec) {
  switch (key) {
    case 'role': {
      const opts = {};
      if (spec.name !== undefined) opts.name = spec.name;
      if (spec.level !== undefined) opts.level = spec.level;
      if (spec.exact === true) opts.exact = true;
      return { method: 'getByRole', args: Object.keys(opts).length ? [spec.role, opts] : [spec.role] };
    }
    case 'label': return { method: 'getByLabel', args: spec.exact === true ? [spec.label, { exact: true }] : [spec.label] };
    case 'text': return { method: 'getByText', args: spec.exact === true ? [spec.text, { exact: true }] : [spec.text] };
    case 'testId': return { method: 'getByTestId', args: [spec.testId] };
    default: return { method: 'locator', args: [spec.css] };
  }
}

/** Strict: Playwright fails when the locator matches several elements. Add `nth` to the spec to pick one on purpose. */
export function resolveLocator(page, spec) {
  const { method, args, nth } = locatorSpec(spec);
  const l = page[method](...args);
  return nth === undefined ? l : l.nth(nth);
}

/** Pure: a short description of a locator spec, for a finding's target. */
export function describeLocator(spec) {
  const { method, args, nth } = locatorSpec(spec);
  return `${method}(${args.map((a) => JSON.stringify(a)).join(', ')})${nth === undefined ? '' : `.nth(${nth})`}`;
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
 * Returns the `scan` and `ariaSnapshot` steps untouched for the caller to handle.
 */
export async function runStep(page, step, { baseUrl = '', env = process.env, state = {} } = {}) {
  const { action } = describeStep(step);
  if (action === 'scan' || action === 'ariaSnapshot') return step;
  const arg = step[action];
  if (action === 'goto') await page.goto(new URL(arg, baseUrl || undefined).toString());
  else if (action === 'press') await page.keyboard.press(arg);
  else if (action === 'waitFor') await resolveLocator(page, arg).waitFor();
  else if (action === 'click') { const l = resolveLocator(page, arg); await l.click(); state.lastClick = l; }
  else if (action === 'fill') {
    let value = step.value;
    if (step.valueEnv !== undefined) {
      value = env[step.valueEnv];
      if (value === undefined || value === '') throw new Error(`Environment variable ${step.valueEnv} is not set (needed by a fill step)`);
    }
    await resolveLocator(page, arg).fill(String(value ?? ''));
  }
  return null;
}
