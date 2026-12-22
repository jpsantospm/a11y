// Where focus went between the click that may open a dialog and the end of the dialog check, so a dialog focus finding can say what happened
// (an app or the kit moving focus to body some seconds after it had landed inside the dialog). The recorder lives in the page and is reset by a navigation.

export const DIALOG_SEL = '[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]';

/** One short description of an element, for a finding's message (not for any state compared). Runs in the page, so it is self-contained: it is passed to `evaluate` as source, never imported there. `short` (the others in a list) leaves out role, aria-modal, the shadow host / iframe note and (when there is a name) the id and class, and clips the name at 20; tokens (tag, id, class) are clipped at 30. */
export function describeEl(e, short = false) {
  const nameMax = short ? 20 : 40;
  if (!e) return 'nothing';
  if (e === document.body) return 'body';
  const squash = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const label = squash((e.getAttribute('aria-labelledby') || '').split(/\s+/).map((i) => document.getElementById(i)?.textContent).filter(Boolean).join(' ')) || squash(e.getAttribute('aria-label')) || squash(e.textContent);
  const token = (t) => (t.length > 30 ? `${t.slice(0, 29)}…` : t);
  const attrs = [!short && e.getAttribute('role') && `role=${e.getAttribute('role')}`, !short && e.getAttribute('aria-modal') && `aria-modal=${e.getAttribute('aria-modal')}`, (!short || !label) && e.id && `#${token(e.id)}`, (!short || !label) && !e.id && typeof e.className === 'string' && e.className.trim() && `.${token(e.className.trim().split(/\s+/)[0])}`].filter(Boolean);
  const kind = short ? '' : e.shadowRoot ? ' [shadow host]' : /^iframe$/i.test(e.tagName) ? ' [iframe]' : '';
  return `<${token(e.tagName.toLowerCase())}${attrs.length ? ' ' + attrs.join(' ') : ''}${label ? ` "${label.length > nameMax ? label.slice(0, nameMax) + '…' : label}"` : ''}${kind}>`;
}

/**
 * Runs `fn(arg, describeEl)` in the page. A source string, not a function, so `describeEl` travels with it.
 * `describeEl` and `fn` are sent as their source text (`Function#toString`): they must stay untransformed (a coverage tool or a minifier that rewrites them, or a helper they call that is not in the page, breaks them). A test evaluates `describeEl` in a blank page.
 */
export const evaluateWithDescribe = (page, fn, arg) => page.evaluate(`(${fn})(${JSON.stringify(arg)}, ${describeEl})`);

const MAX_EVENTS = 50;

// The log is kept on `window` under a key a page cannot guess (and so cannot already own): `window.__a11yFocusLog` could be a page's own variable. A random suffix per run of the kit.
const KEY = `a11y-kit:focus-log:${Math.random().toString(36).slice(2)}`;

// In the page (sent as source, see above). `reset`: a new click starts a new log. Capture-phase listeners on `window` come before any on the document or below, so a page's `stopImmediatePropagation` there cannot hide a focus change
// (only a listener registered on `window` in the capture phase before ours can: that cannot be beaten).
// Times are absolute `performance.now()` values here; `readFocusLog` makes them relative to the click (`clickAt`, from the first pointerdown/click after the start; the log's start if none fires).
function install([sel, reset, max, key], describe) {
  const w = window;
  const k = Symbol.for(key);
  const fresh = () => ({ active: true, t0: performance.now(), clickAt: null, since: null, events: [], marks: [], lastIn: null });
  if (!w[k]) {
    const log = fresh();
    Object.defineProperty(w, k, { value: log, enumerable: false, configurable: true });
    const inside = (n) => !!n && !!n.closest && !!n.closest(sel);
    const rec = (type) => (ev) => {
      if (!log.active) return;
      const t = ev.target, r = ev.relatedTarget;
      const landed = type === 'in' && inside(t);
      log.events.push({ t: performance.now(), type, target: t === document || t === window ? 'document' : describe(t, true), rel: r ? describe(r, true) : null, inside: inside(t), relInside: inside(r) });
      if (log.events.length > max) log.events.shift();
      // every landing inside a dialog updates the element (so a later removal is seen); the time stays that of the entry from outside
      if (landed) log.lastIn = { ref: new WeakRef(t), target: describe(t, true), t: !inside(r) || !log.lastIn ? performance.now() : log.lastIn.t };
    };
    w.addEventListener('focusin', rec('in'), true);
    w.addEventListener('focusout', rec('out'), true);
    const click = () => { if (log.active && log.clickAt === null) log.clickAt = performance.now(); };
    w.addEventListener('pointerdown', click, true);
    w.addEventListener('click', click, true);
  } else if (reset) {
    Object.assign(w[k], fresh());
  }
}

/** Start (or restart) the log: call just before a click that may open a dialog. Never throws. */
export async function startFocusLog(page, dialogSelector) {
  try { await evaluateWithDescribe(page, install, [dialogSelector, true, MAX_EVENTS, KEY]); } catch { /* a page that cannot be read has no history */ }
}

/** Stop recording (the dialog check is over): a later check with no click in between must not read the earlier Tab walk or Esc. Never throws. */
export async function endFocusLog(page) {
  try { await page.evaluate((key) => { const g = window[Symbol.for(key)]; if (g) g.active = false; }, KEY); } catch { /* as above */ }
}

/** Say what runs now (`step 3 ariaSnapshot`), so a move can be placed. The first one after the start is the click step: its label is kept apart (`since`), since the marks are capped. Does nothing when no log is recording. Never throws. */
export async function markFocusLog(page, label) {
  try { await page.evaluate(([l, max, key]) => { const g = window[Symbol.for(key)]; if (g && g.active) { if (g.since === null) g.since = l; g.marks.push({ t: performance.now(), label: l }); if (g.marks.length > max) g.marks.shift(); } }, [label, MAX_EVENTS, KEY]); } catch { /* as above */ }
}

/** The log with times in ms from the click, plus the last element focus was on inside a dialog: is it still in the page, does it still have focus, and is it inside `checked` (a handle to the dialog being checked). The top-level document.activeElement is compared, as the recorded target is retargeted to a shadow host. Null when no log is recording. */
export const readFocusLog = async (page, checked = null) => {
  try {
    return await page.evaluate(([key, dialog]) => {
      const g = window[Symbol.for(key)];
      if (!g || !g.active) return null; // never started, or stopped with the dialog check
      const base = g.clickAt ?? g.t0;
      const rel = (x) => ({ ...x, t: x.t - base });
      const el = g.lastIn?.ref.deref();
      // the top-level active element, as `ev.target` was recorded (a listener on `window` sees a shadow tree's element retargeted to its host)
      const active = document.activeElement;
      return { events: g.events.map(rel), marks: g.marks.map(rel), since: g.since, lastIn: g.lastIn ? { target: g.lastIn.target, t: g.lastIn.t - base, connected: !!el && el.isConnected, focused: !!el && el === active, inChecked: !!el && !!dialog && dialog.contains(el) } : null };
    }, [KEY, checked]);
  } catch { return null; }
};

// times are kept exact (a mark and a move in one millisecond must stay in order) and rounded for the text
const at = (ms) => (ms >= 1000 ? `+${(ms / 1000).toFixed(1)} s` : `+${Math.round(ms)} ms`);

/**
 * What happened to focus since the click, as a short sentence for the end of a dialog focus finding (called only when the verdict is that focus is not in the dialog):
 * "focus was inside <section "X"> from +107 ms, moved to body at +6.2 s (during step 3 ariaSnapshot)". A move to nowhere
 * (focusout with no relatedTarget) is "body". Chromium may fire no focusout when the focused element is removed (a re-render): then
 * "…; that element was removed (no focusout)", and for a still-connected element focus left without any event: "left without a focus event".
 * Never entered: say so. Null when no log is recording (none started, or the dialog check it belonged to ended). Clipped at `max` so the rest of the message survives summary.md's 300 characters.
 * Focus still in the element it entered: "focus is still in <x> (another dialog), from +107 ms" when that is not the checked dialog, "focus is in <x>, from +107 ms" when it is (an unsettled check, or a dialog that closed with focus in it).
 * @param {{ events: any[], marks: any[], since?: string | null, lastIn?: { target: string, t: number, connected: boolean, focused?: boolean, inChecked?: boolean } | null } | null} log
 */
export function focusHistory(log, max = 130) {
  if (!log) return null;
  const clip = (s) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  const since = log.since ? ` since ${log.since}` : ' since the click';
  let leave = -1;
  log.events.forEach((e, i) => { if (e.type === 'out' && e.inside && !e.relInside) leave = i; });
  const lastIn = log.lastIn ?? null;
  const unseen = lastIn && (leave < 0 || log.events[leave].t < lastIn.t); // entered after the last recorded leave (or never left): no event says how it ended
  if (unseen && lastIn.connected && lastIn.focused) return clip(lastIn.inChecked ? `focus is in ${lastIn.target}, from ${at(lastIn.t)}` : `focus is still in ${lastIn.target} (another dialog), from ${at(lastIn.t)}`);
  if (unseen) return clip(`focus was inside ${lastIn.target} from ${at(lastIn.t)}; ${lastIn.connected ? 'it left without a focus event' : 'that element was removed (no focusout)'}`);
  if (leave < 0) return clip(`no focus move into a dialog${since}`);
  const out = log.events[leave];
  let entered = null;
  for (let i = leave - 1; i >= 0; i--) { const e = log.events[i]; if (e.type === 'in' && e.inside && !e.relInside) { entered = e; break; } }
  const mark = [...log.marks].reverse().find((m) => m.t <= out.t);
  return clip(`focus was inside ${out.target}${entered ? ` from ${at(entered.t)}` : ''}, moved to ${out.rel ?? 'body'} at ${at(out.t)}${mark ? ` (during ${mark.label})` : ''}`);
}
