// Turns config steps (see schema/a11y.config.schema.json) into Playwright actions.
import { waitForUrl } from '../http.mjs';
import { UNSTABLE_ID } from '../findings.mjs';
import { fenced } from '../needs-human.mjs';
import { DEV_OVERLAY_SELECTOR } from './dev-overlays.mjs';
import { DIALOG_SEL, startFocusLog, markFocusLog } from './focus-log.mjs';

const LOCATOR_KEYS = ['role', 'label', 'text', 'testId', 'css'];
/** The step actions that take a locator, and the locator fields that hold an accessible name or text (role's `name`, `label`, `text`). */
export const LOCATOR_ACTIONS = Object.freeze(['click', 'check', 'uncheck', 'select', 'fill', 'waitFor', 'ariaSnapshot']);
export const LOCATOR_TEXT_KEYS = Object.freeze(['name', 'label', 'text']);
/** The actions that can leave the page (a click, or a select that submits on change; `check` cannot, since Playwright re-reads the checkbox on the page it ends on). */
const CAN_NAVIGATE = Object.freeze(['click', 'select']);
const ACTIONS = Object.freeze(['goto', ...LOCATOR_ACTIONS, 'press', 'scan']);
/** How long the walk waits for the page to settle, and for a `select` option that loads late. */
const GAP_MS = 100;
const SETTLE_MS = 5000;
/** A finished animation starting again counts as a restart only when it starts at least this long after the previous start of the same path + name: a staggered reveal (tens to hundreds of ms apart) is not a carousel. */
const RESTART_MIN_MS = 1000;
/** How long the DOM must stay unchanged before a scan, and the most the walk waits for that (a page that never stops changing is scanned at the bound, with no warning). */
const QUIET_MS = 300;
const QUIET_MAX_MS = 2000;
/** How long after a select to look for the navigation its change handler may start (counted from when the select returns). */
const NAVIGATION_START_MS = 500;

/** Pure: the locator of a step, `{ action, spec }`, or undefined for a step without one (goto, press, scan). */
export function locatorOf(step) {
  const action = LOCATOR_ACTIONS.find((a) => step[a] !== undefined);
  return action ? { action, spec: step[action] } : undefined;
}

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
  if (action === 'select') return { action, text: `select ${JSON.stringify(arg)} option ${JSON.stringify(step.option)}` };
  return { action, text: `${action} ${typeof arg === 'string' ? arg : JSON.stringify(arg)}` };
}

/** Playwright's library default action timeout; `run.mjs` sets none. */
const ACTION_MS = 30000;
/** The most of a matched element's markup kept in a failure line; the `aka <locator>` part that tells the elements apart is kept whole. */
const PREVIEW_MAX = 100;
const STRICT = /strict mode violation/;

/**
 * `waitFor`: the page's `load` first, then the element. Right after a redirect the page is still loading with no stylesheets, so a link that CSS hides at this width
 * (side rail and top bar) matches twice and Playwright throws at once. A click does not wait for the navigation it starts, so `load` can be the previous page's.
 * A strict-mode error while the document is not `complete` (or cannot be read: mid-navigation) therefore waits for `load` again and retries, within one `ms` (the action timeout, which `load` and the element share).
 * Once the document is complete, two matches are a real duplicate and fail at once (after one last try, in case it completed between the error and the check).
 */
async function waitForElement(page, locator, ms) {
  const deadline = Date.now() + ms;
  const left = () => Math.max(1, deadline - Date.now());
  for (let last = false; ; ) {
    await page.waitForLoadState('load', { timeout: left() });
    try { return await locator.waitFor({ timeout: left() }); } catch (e) {
      if (last || !STRICT.test(String(e.message))) throw e;
      const complete = await page.evaluate(() => document.readyState === 'complete').catch(() => false);
      if (complete) last = true;
      else if (Date.now() >= deadline) throw e;
      else await new Promise((r) => setTimeout(r, GAP_MS));
    }
  }
}

/** Why a step failed, for the log, `summary.md` and the gate: the first line of the error. A strict-mode violation (a locator that matches several elements) keeps Playwright's list of matched elements too, up to 5 lines, each with its markup clipped to `PREVIEW_MAX` characters and its `aka` locator whole, since the list says which elements to tell apart. */
export function failureReason(e) {
  const lines = String(e.message).split('\n');
  if (!STRICT.test(lines[0])) return lines[0];
  const clip = (l) => { const at = l.indexOf(' aka '); const head = at < 0 ? l : l.slice(0, at); return head.length > PREVIEW_MAX && at >= 0 ? `${head.slice(0, PREVIEW_MAX)}…${l.slice(at)}` : l; };
  return [lines[0], ...lines.slice(1).filter((l) => /^\s*\d+\) /.test(l)).slice(0, 5).map(clip)].join('\n');
}

/** A reason as the walk prints it (log line, `summary.md`, gate problem list): fenced, because page markup can be in it; a list of matched elements gets 700 characters, anything else 300. */
export function failureText(reason) {
  return fenced(reason, String(reason).includes('\n') ? 700 : 300);
}

/** Playwright's `locator.click: ` / `page.goto: ` / `keyboard.press: ` prefix, and the `Error: ` it sometimes adds. Only Playwright's own class names: a message that starts `summary.md: ` or `config.json: ` is not one and stays whole. */
export const PW_PREFIX = /^(?:locator|page|frame|keyboard|mouse|elementHandle|jsHandle|browserContext)\.\w+: (Error: )?/;

/** A failure with Playwright's prefix dropped; the original error stays as `cause`. */
function namedError(e) {
  return new Error(String(e.message).replace(PW_PREFIX, ''), { cause: e });
}

/**
 * Any failure of step number `index` (0-based; shown 1-based) of a flow, restated with the step first:
 * `step 3 (waitFor {"text":"Done"}): Timeout 30000ms exceeded.`. Playwright's prefix is dropped; the original error stays as `cause`
 * and `partial` is carried over. If the step cannot be described, an Error is kept as it is and a non-Error is wrapped in a new Error (with the original as `cause`); a non-Error from a describable step is named like any other failure.
 */
export function stepFailure(index, step, e) {
  try {
    const named = new Error(`step ${index + 1} (${describeStep(step).text}): ${String(e?.message ?? e).replace(PW_PREFIX, '')}`, { cause: e });
    if (e?.partial) named.partial = e.partial;
    return named;
  } catch { return e instanceof Error ? e : new Error(String(e?.message ?? e), { cause: e }); }
}

const LABEL_MS = 2000;
/** How often the hit test is repeated while something covers a hidden input. */
const COVER_POLL_MS = 50;

/**
 * `check` / `uncheck` of a control. A visually hidden native input inside (or tied to) its `<label>`, such as the screen-reader-only
 * radio or checkbox react-aria draws, makes Playwright's click fail until the timeout with "label intercepts pointer events",
 * because the label covers the 1px input. When, at the input's own position, the element hit is that input's label (or inside it),
 * the step clicks the label there, as a person does, and waits up to LABEL_MS for the state. Otherwise (an overlay, a banner, a
 * plain control) it is Playwright's own `setChecked` with the normal timeout and error. Never `force`.
 */
async function setChecked(locator, checked, actionMs) {
  // One budget for the whole step (waiting for the element, every probe, the fallback, the label click and the state wait).
  const deadline = Date.now() + actionMs, left = () => Math.max(1, deadline - Date.now());
  await locator.waitFor({ state: 'attached', timeout: left() });
  // What Playwright itself reports or skips stays its job: an input already in the wanted state is left alone, a radio cannot be unchecked and a disabled input is waited for.
  const { native, disabled, radio, on } = await locator.evaluate((el) => ({ native: el instanceof HTMLInputElement && ['checkbox', 'radio'].includes(el.type), disabled: el.disabled, radio: el.type === 'radio', on: el.checked }), undefined, { timeout: left() });
  if (native && on === checked) return;
  if (native && (disabled || (radio && !checked))) return locator.setChecked(checked, { timeout: left() });
  // Something else covering the input (a side sheet or modal still fading out after a Close) may be gone in a moment: the hit test is repeated
  // until the input or its label is hit. If it never clears, Playwright's `setChecked` reports what intercepts, with the last part of the budget.
  const lastMs = Math.min(1000, actionMs / 2), coverDeadline = deadline - lastMs;
  let hit;
  for (;;) {
    hit = await probe(locator, left());
    if (!hit?.covering || Date.now() >= coverDeadline) break;
    await new Promise((r) => setTimeout(r, COVER_POLL_MS));
  }
  if (!hit || hit.covering) return locator.setChecked(checked, { timeout: left() });
  await clickThroughLabel(locator, checked, hit, deadline);
}

/** One hit test at a hidden input's own position. `null`: no label, or the input itself is hit (Playwright's `setChecked` handles it); `{ covering: true }`: another element is on top of it; else the label to click and where. */
function probe(locator, timeout) {
  return locator.evaluate((el) => {
    const labels = [...(el.labels ?? [])];
    if (!labels.length) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return { index: 0, point: null }; // no box at all: only the label can be clicked
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const index = labels.findIndex((l) => top && top !== el && l.contains(top));
    if (index < 0) return top && top !== el ? { covering: true } : null;
    const label = labels[index], box = label.getBoundingClientRect();
    // A click that would activate something else inside the label (a link: "I accept the <a>terms</a>") is no click on the label.
    const plain = (px, py) => {
      const t = document.elementFromPoint(px, py), other = t?.closest('a[href], button, select, textarea, input, summary, [role="link"], [role="button"]');
      return t && label.contains(t) && !(other && label.contains(other) && other !== label && other !== el);
    };
    const spots = [[x, y]];
    for (const fy of [0.5, 0, 0.25, 0.75, 1]) for (const fx of [0, 0.5, 1, 0.25, 0.75]) spots.push([box.left + 1 + fx * Math.max(box.width - 2, 0), box.top + 1 + fy * Math.max(box.height - 2, 0)]);
    const spot = spots.find(([px, py]) => plain(px, py));
    return spot ? { index, point: { x: spot[0] - box.left, y: spot[1] - box.top } } : { index, point: undefined, covered: true };
  }, undefined, { timeout });
}

/** Clicks the label `hit` names and waits for the state, all within `deadline` (the step's budget, ms since epoch). */
async function clickThroughLabel(locator, checked, hit, deadline) {
  const left = () => Math.max(1, deadline - Date.now());
  const what = `${checked ? 'check' : 'uncheck'} the visually hidden input through its label`;
  if (hit.covered) throw new Error(`could not ${what}: every spot of the label is a link or a control`);
  const handle = await locator.evaluateHandle((el, i) => el.labels[i], hit.index);
  try {
    // The input's own position, so a link inside the label ("I accept the <a>terms</a>") is not followed; the label's centre only when the input has no box.
    await handle.asElement().click({ timeout: Math.min(LABEL_MS, left()), ...(hit.point ? { position: hit.point } : {}) });
  } catch (e) {
    throw new Error(`could not ${what}: ${String(e.message).replace(PW_PREFIX, '').split('\n')[0]}`, { cause: e });
  } finally { await handle.dispose(); }
  const stateDeadline = Math.min(Date.now() + LABEL_MS, deadline);
  while (await locator.isChecked({ timeout: left() }) !== checked) {
    if (Date.now() > stateDeadline) throw new Error(`could not ${what}: clicked the label but the input is still ${checked ? 'not checked' : 'checked'}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/**
 * Runs `act`, then lets the answer to a main-frame navigation it started arrive. A click needs no such wait, because Playwright's
 * click already waits for the navigations it starts; `selectOption` does not, so a select that submits on change would return
 * before its 5xx. The window for a navigation to start opens when `act` resolves (a slow action does not eat it); one that started
 * during `act` counts. Failing to get an answer is not an error here: the step's own checks decide.
 */
async function untilNavigationAnswered(page, act) {
  let seen, wake;
  const onRequest = (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) { seen = r; wake?.(); } };
  page.on('request', onRequest);
  try {
    await act();
    if (!seen) {
      let timer;
      await new Promise((resolve) => { wake = resolve; timer = setTimeout(resolve, NAVIGATION_START_MS); });
      clearTimeout(timer);
    }
    await seen?.response().catch(() => {});
  } finally { page.off('request', onRequest); }
}

/** The labels of a native select's options (as Playwright matches them), re-read for up to SETTLE_MS until `wanted` is among them; null when the element is not a select. */
async function optionLabels(locator, wanted) {
  const read = () => locator.evaluate((el) => (el instanceof HTMLSelectElement ? Array.from(el.options, (o) => o.label) : null));
  const deadline = Date.now() + SETTLE_MS;
  for (let labels = await read(); ; labels = await read()) {
    if (!labels || labels.includes(wanted) || Date.now() >= deadline) return labels;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * The stepper owns a step's whole life in one browser page (create one per flow × width): the action, the navigation
 * (with its retry), the expected-status and error-page checks, the settle, and the browser side of an `ariaSnapshot`.
 * Its state (the last navigation answer, the URL asked for, the last click) is private. `run(step)` returns what the
 * walk needs from the step: `{ kind: 'scan', checkpoint, dialog, url, title, requested, opener, running }` (`requested` is the
 * URL the last `goto` asked for, `opener` the last clicked locator, `running` the finite animations still running or restarting at the settle's 5 s bound, a restarted one flagged `restarted: true`), `{ kind: 'snapshot', name, target, actual, url }`
 * or `{ kind: 'none' }`. A step that fails throws.
 */
export function stepperFor(page, { baseUrl = '', env = process.env, errorText = [], log = () => {}, waitForServer = waitForApp, actionMs = ACTION_MS } = {}) {
  let response, expectStatus, requested, lastClick, gotoRunning = [], gotoPage;
  const pageUrl = () => { const u = new URL(page.url()); u.hash = ''; return u.href; }; // a hash change is the same page
  // The app's own error page can look fine to a waitFor (it has an h1): a main document answered ≥ 400 is an error.
  // The listener is async, so the check runs after the page has settled. A client-side route change has no HTTP status.
  page.on('response', (res) => {
    if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) response = { status: res.status(), url: res.url() };
  });

  async function snapshot(step) {
    log(`  ${describeStep(step).text} as ${step.name}`);
    await settle(page);
    const target = describeLocator(step.ariaSnapshot);
    const locator = resolveLocator(page, step.ariaSnapshot);
    const matches = await locator.count(); // not left to ariaSnapshot(): a miss would wait 30 s, a double match throws a raw strict-mode error
    if (matches !== 1) throw new Error(`snapshot \`${step.name}\`: ${matches} elements match ${target}`);
    const actual = await locator.ariaSnapshot();
    if (!actual.trim()) throw new Error(`snapshot \`${step.name}\`: region not visible at ${page.viewportSize().width}px; set \`widths\``);
    return { kind: 'snapshot', name: step.name, target, actual, url: page.url() };
  }

  async function act(step, action, label) {
    const arg = step[action];
    if (action === 'goto') await gotoWithRetry(page, new URL(arg, baseUrl || undefined).toString(), { baseUrl, expectStatus: step.expectStatus, log, waitForServer });
    else if (action === 'press') await page.keyboard.press(arg);
    else if (action === 'waitFor') await waitForElement(page, resolveLocator(page, arg), actionMs);
    else if (action === 'click') { const l = resolveLocator(page, arg); await startFocusLog(page, DIALOG_SEL); await markFocusLog(page, label); await l.click(); lastClick = l; }
    else if (action === 'check') await setChecked(resolveLocator(page, arg), true, actionMs).catch((e) => { throw namedError(e); });
    else if (action === 'uncheck') await setChecked(resolveLocator(page, arg), false, actionMs).catch((e) => { throw namedError(e); });
    else if (action === 'select') {
      if (typeof step.option !== 'string' || step.option === '') throw new Error('select needs a non-empty `option` (the visible label of the option)');
      const l = resolveLocator(page, arg);
      // Looked up first: selectOption would wait its whole timeout for an option that is not there. Options that an API fills in after mount are waited for.
      const labels = await optionLabels(l, step.option).catch((e) => { throw namedError(e); });
      if (!labels) throw new Error(`${describeLocator(arg)} is not a <select>`);
      if (!labels.includes(step.option)) throw new Error(`no option labelled ${JSON.stringify(step.option)} in ${describeLocator(arg)} (options: ${labels.map((x) => JSON.stringify(x)).join(', ')})`);
      await untilNavigationAnswered(page, () => l.selectOption({ label: step.option }).catch((e) => { throw namedError(e); }));
    } else if (action === 'fill') {
      let value = step.value;
      if (step.valueEnv !== undefined) {
        value = env[step.valueEnv];
        if (value === undefined || value === '') throw new Error(`Environment variable ${step.valueEnv} is not set (needed by a fill step)`);
      }
      await resolveLocator(page, arg).fill(String(value ?? ''));
    }
  }

  return {
    async run(step, index) {
      const { action, text } = describeStep(step);
      const label = index === undefined ? action : `step ${index + 1} ${action}`; // for the focus log: where a focus move happened
      await markFocusLog(page, label);
      if (action === 'ariaSnapshot') return snapshot(step); // returns before the carry is read: it survives a snapshot step on purpose
      log(`  ${text}`);
      // A control that submits on change (an auto-submitting select) can navigate too: its answer is checked like a click's.
      if (action === 'goto' || CAN_NAVIGATE.includes(action)) { response = undefined; expectStatus = step.expectStatus; }
      await act(step, action, label);
      const isScan = action === 'scan';
      const checkpoint = isScan || action === 'waitFor';
      // A goto settles too (an SSR page answers before it hydrates, so the next click could find no handler). It logs nothing itself; what it saw still moving is kept for the next checkpoint (scan or waitFor), however many steps come between, as long as the page URL (hash apart) is the one the goto settled on,
      // because that settle starts after the watch and would miss a carousel the goto already watched.
      // The carry stays until a checkpoint uses it or a new goto replaces it: a click or a key press in between does not drop it.
      // It belongs to the page the goto settled on: a click or key press that went to another URL (a navigation, or a client-side route change) leaves it behind.
      // Compared after the settle: a click that navigates late (a route change after a fetch) still shows the goto's URL until then.
      const carried = gotoRunning;
      if (checkpoint) gotoRunning = [];
      let running = checkpoint ? await settle(page) : [];
      if (action === 'goto') { gotoRunning = await settle(page); gotoPage = pageUrl(); }
      else if (checkpoint && gotoPage === pageUrl()) running = [...running, ...carried.filter((c) => !running.some((r) => r.path === c.path && r.name === c.name))];
      if (running.length) log(`  warning: animations still running or restarting at the ${SETTLE_MS / 1000} s settle bound at ${step.scan ?? text}: ${describeRunning(running)}; the scan may measure mid-animation`);
      checkResponse(response, expectStatus);
      if (checkpoint && expectStatus === undefined) {
        const seen = await errorTextVisible(page, errorText);
        if (seen) throw new Error(`landed on the app's error page (saw "${seen}"): the app or its backend is not in the state this flow needs`);
      }
      if (action === 'goto') requested = new URL(step.goto, baseUrl || undefined).href;
      else if (CAN_NAVIGATE.includes(action)) requested = undefined;
      if (!isScan) return { kind: 'none' };
      const asked = requested;
      requested = undefined;
      return { kind: 'scan', checkpoint: step.scan, dialog: !!step.dialog, url: page.url(), title: await page.title(), requested: asked, opener: lastClick, running };
    },
  };
}

/** Wait until the page has settled: loaded, network idle (best effort, 5 s), then every finite animation and transition finished (fade-ins, same 5 s bound), then the DOM unchanged for 300 ms (bounded at 2 s, silently: a ticker or carousel never stops), then one animation frame. Once an animation has finished, the wait keeps watching up to the same bound (a page with no finite animation still returns at once): the same element path + animation name starting again, at least `RESTART_MIN_MS` (1 s) after its previous start, counts as still moving; only an animation that played to its end (`finished`, not cancelled or interrupted) counts as finished. Returns what runs at the bound plus what restarted, deduped by path + name, as `{ target, path, name, duration, iterations }` (empty: settled; `target` the short form for the warning, `path` the element's own selector; animations inside a dev overlay are left out). After the scroll before a scan (reveal.mjs, which waits for the requests itself), `watchRestarts: false` stops as soon as nothing finite runs and `networkIdle: false` skips that wait: a page that polls never gets there. */
export async function settle(page, { watchRestarts = true, networkIdle = true } = {}) {
  await page.waitForLoadState('load');
  if (networkIdle) await page.waitForLoadState('networkidle', { timeout: SETTLE_MS }).catch(() => {});
  const running = await page.evaluate(async ({ limit, gap, overlay, restartMin, unstableId, watch }) => {
    // Re-read until nothing finite is left: a finished fade can start the next one. Endless animations (spinners) are left running.
    // Dev overlays are not the app (decisions, 2026-12-18): their animations neither hold the wait nor get listed. `closest` stops at a shadow root, so climb out through its host.
    const inOverlay = (el) => { for (let n = el; n; n = n.getRootNode().host) if (n.closest(overlay)) return true; return false; };
    const finite = () => all().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime) && !(a.effect.target && inOverlay(a.effect.target)));
    // The element's selector path, stable across runs: from the nearest ancestor with a stable id, else from the root, each ancestor step tag + :nth-of-type when it has same-tag siblings; the animating element's own step never has it (a rotation moves between identical siblings, so they share `parent > tag`). No class names (CSS-module hashes change per build). Inside a shadow root the path continues from the host, joined with ' >>> '. `localName` keeps SVG camelCase (`linearGradient`).
    const pathOf = (el) => {
      const id = new RegExp(unstableId.source, unstableId.flags);
      const chunks = [];
      let own = true;
      for (let start = el; start;) {
        const root = start.getRootNode();
        const parts = [];
        for (let n = start; n && n.nodeType === 1; n = n.parentElement) {
          if (n.id && !id.test(n.id) && root.getElementById?.(n.id) === n) { parts.unshift('#' + CSS.escape(n.id)); own = false; break; }
          const same = n.parentElement ? [...n.parentElement.children].filter((x) => x.localName === n.localName) : [];
          parts.unshift(n.localName + (!own && same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
          own = false;
        }
        chunks.unshift(parts.join(' > '));
        start = root.host ?? null;
      }
      return chunks.join(' >>> ');
    };
    // document.getAnimations() leaves out animations inside shadow roots (web components): read each open root too.
    const roots = (node = document) => [node, ...[...node.querySelectorAll('*')].flatMap((e) => (e.shadowRoot ? roots(e.shadowRoot) : []))];
    const all = () => [...new Set(roots().flatMap((r) => r.getAnimations()))]; // a Set: a browser whose document.getAnimations() includes shadow-root animations must not list them twice
    const describe = (a) => {
      const e = a.effect?.target;
      const t = a.effect?.getTiming();
      const cls = typeof e?.className === 'string' ? e.className.trim().split(/\s+/)[0] : '';
      return {
        path: e ? pathOf(e) : 'document',
        target: e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : cls ? '.' + cls : '') : 'document',
        name: a.animationName ? a.animationName : a.transitionProperty ? 'transition ' + a.transitionProperty : a.id || 'script',
        duration: Math.round(Number(t?.duration) || 0),
        iterations: t?.iterations ?? 1,
      };
    };
    const keyOf = (d) => `${d.path}\n${d.name}`;
    const deadline = performance.now() + limit;
    // Once something has finished the wait runs to the bound (a carousel's timer fires seconds after the last slide ended): the same path + name starting again is "restarted", a different animation object each time, so matched by key, not identity. Nothing finished and nothing running: break after the gap.
    const tracked = new Map(); // animation -> its description, read while it ran (its target may be gone later)
    const finished = new Set();
    const restarted = new Map();
    const lastStart = new Map(); // key -> when it was last first seen running
    const sample = () => {
      // Only a run that played to its end counts as finished: an interrupted or cancelled one ends `idle`.
      for (const [a, d] of tracked) if (a.playState === 'finished' && !finished.has(keyOf(d))) finished.add(keyOf(d));
      const now = finite();
      for (const a of now) {
        if (tracked.has(a)) continue;
        const d = describe(a);
        tracked.set(a, d);
        const at = performance.now();
        if (finished.has(keyOf(d)) && !restarted.has(keyOf(d)) && at - (lastStart.get(keyOf(d)) ?? -Infinity) >= restartMin) restarted.set(keyOf(d), { ...d, restarted: true });
        lastStart.set(keyOf(d), at);
      }
      return now;
    };
    for (let a = sample(); performance.now() < deadline; a = sample()) {
      if (a.length) await Promise.race([Promise.allSettled(a.map((x) => x.finished)), new Promise((r) => setTimeout(r, 250))]);
      else if (watch && finished.size) await new Promise((r) => setTimeout(r, gap));
      else { await new Promise((r) => setTimeout(r, gap)); if (!sample().length && !(watch && finished.size)) break; }
    }
    const out = new Map();
    for (const a of sample()) { const d = describe(a); if (!out.has(keyOf(d))) out.set(keyOf(d), restarted.get(keyOf(d)) ?? d); }
    for (const [k, d] of restarted) if (!out.has(k)) out.set(k, d);
    return [...out.values()];
  }, { limit: SETTLE_MS, gap: GAP_MS, overlay: DEV_OVERLAY_SELECTOR, watch: watchRestarts, restartMin: RESTART_MIN_MS, unstableId: { source: UNSTABLE_ID.source, flags: UNSTABLE_ID.flags } }).catch(() => []);
  // A re-render after a server action can leave the page briefly without its <title> or text: wait until nothing in the document, <head> included, has changed for QUIET_MS.
  await page.evaluate(({ quiet, max }) => new Promise((resolve) => {
    let timer;
    const done = () => { observer.disconnect(); clearTimeout(timer); clearTimeout(cap); resolve(undefined); };
    const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, quiet); });
    const cap = setTimeout(done, max);
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    timer = setTimeout(done, quiet);
  }), { quiet: QUIET_MS, max: QUIET_MAX_MS }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r()))).catch(() => {});
  return running;
}

/** `p.lead (fadeIn, 800 ms × 12), div.card (transition opacity, 300 ms), +2 more`: up to 3 animations, the iteration count only when it is not 1. */
function describeRunning(running) {
  const one = (r) => `${r.target} (${r.name}, ${r.duration} ms${r.iterations === 1 ? '' : ` × ${r.iterations}`}${r.restarted ? ', restarts' : ''})`;
  const more = running.length - 3;
  return [...running.slice(0, 3).map(one), ...(more > 0 ? [`+${more} more`] : [])].join(', ');
}

/** Throws when the last main-document answer is not the one this step expects (≥ 400 unless `expectStatus` says otherwise). */
function checkResponse(response, expectStatus) {
  if (!response) {
    if (expectStatus !== undefined) throw new Error('expectStatus set but the step made no document request');
    return;
  }
  const { status, url } = response;
  if (expectStatus !== undefined) {
    if (status !== expectStatus) throw new Error(`${url} responded ${status}, but this step expects ${expectStatus} (expectStatus)`);
  } else if (status >= 400) throw new Error(`${url} responded ${status}: the app returned an error, not the page this flow expects`);
}

/** The first of `texts` that is the whole text of a visible element, else undefined. */
async function errorTextVisible(page, texts = []) {
  for (const t of texts) if (await page.getByText(t, { exact: true }).filter({ visible: true }).count() > 0) return t;
  return undefined;
}

const GOTO_RETRIES = 3;
const SERVER_WAIT_MS = 30_000;
// Chromium's error codes (the walk's only browser): the connection was lost, not a page that answered.
const CONNECTION_ERROR = /net::ERR_(CONNECTION_(REFUSED|RESET|CLOSED)|EMPTY_RESPONSE|SOCKET_NOT_CONNECTED)/;

/** Waits for the app the gate already checked (`baseUrl`); a standalone walk has none, so any HTTP answer from the URL's origin will do. */
const waitForApp = (url, { anyStatus } = {}) => waitForUrl(url, { timeoutMs: SERVER_WAIT_MS, anyStatus });

/**
 * `page.goto` that survives a dev server which is briefly down or answering 504 (Vite re-optimizing dependencies on a cold
 * cache): on a connection loss or a 504 (unless the step expects 504), wait for the app to answer again and retry, up to
 * GOTO_RETRIES times, with a warning each time. Any other error or status is returned or thrown as before. After the last
 * retry the original error is thrown, or the last response returned (the walk then reports the 504).
 */
async function gotoWithRetry(page, url, { baseUrl, expectStatus, log, waitForServer }) {
  for (let retry = 0; ; retry++) {
    let res, error, why;
    try {
      res = await page.goto(url);
      if (res?.status() === 504 && expectStatus !== 504) why = `the dev server answered 504 at ${url}`;
    } catch (e) {
      if (!CONNECTION_ERROR.test(e.message)) throw e;
      error = e;
      why = e.message.split('\n')[0];
    }
    if (!why) return res;
    if (retry === GOTO_RETRIES) { if (error) throw error; return res; }
    log(`  warning: ${why}; waiting for the server, retry ${retry + 1} of ${GOTO_RETRIES}`);
    try { await (baseUrl ? waitForServer(baseUrl) : waitForServer(new URL(url).origin, { anyStatus: true })); }
    catch (e) { throw new Error(`${why}; server did not come back: ${e.message}`); }
  }
}
