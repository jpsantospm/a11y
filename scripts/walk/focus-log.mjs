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

// In the page (sent as source, see above). `reset`: a new click starts a new log. Capture-phase listeners see every focus change, whatever stops propagation.
// Times are absolute `performance.now()` values here; `readFocusLog` makes them relative to the click (`clickAt`, from the first pointerdown/click after the start; the log's start if none fires).
function install([sel, reset, max], describe) {
  const w = window;
  if (!w.__a11yFocusLog) {
    const log = { active: true, t0: performance.now(), clickAt: null, events: [], marks: [], lastIn: null };
    w.__a11yFocusLog = log;
    const inside = (n) => !!n && !!n.closest && !!n.closest(sel);
    const rec = (type) => (ev) => {
      if (!log.active) return;
      const t = ev.target, r = ev.relatedTarget;
      const entered = type === 'in' && inside(t) && !inside(r);
      log.events.push({ t: performance.now(), type, target: t === document || t === window ? 'document' : describe(t, true), rel: r ? describe(r, true) : null, inside: inside(t), relInside: inside(r) });
      if (log.events.length > max) log.events.shift();
      if (entered) log.lastIn = { ref: new WeakRef(t), target: describe(t, true), t: performance.now() };
    };
    document.addEventListener('focusin', rec('in'), true);
    document.addEventListener('focusout', rec('out'), true);
    const click = () => { if (log.active && log.clickAt === null) log.clickAt = performance.now(); };
    document.addEventListener('pointerdown', click, true);
    document.addEventListener('click', click, true);
  } else if (reset) {
    Object.assign(w.__a11yFocusLog, { active: true, t0: performance.now(), clickAt: null, events: [], marks: [], lastIn: null });
  }
}

/** Start (or restart) the log: call just before a click that may open a dialog. Never throws. */
export async function startFocusLog(page, dialogSelector) {
  try { await evaluateWithDescribe(page, install, [dialogSelector, true, MAX_EVENTS]); } catch { /* a page that cannot be read has no history */ }
}

/** Stop recording (the dialog check is over): a later check with no click in between must not read the earlier Tab walk or Esc. Never throws. */
export async function endFocusLog(page) {
  try { await page.evaluate(() => { if (window.__a11yFocusLog) window.__a11yFocusLog.active = false; }); } catch { /* as above */ }
}

/** Say what runs now (`step 3 ariaSnapshot`), so a move can be placed. Does nothing when no log is recording. Never throws. */
export async function markFocusLog(page, label) {
  try { await page.evaluate(([l, max]) => { const g = window.__a11yFocusLog; if (g && g.active) { g.marks.push({ t: performance.now(), label: l }); if (g.marks.length > max) g.marks.shift(); } }, [label, MAX_EVENTS]); } catch { /* as above */ }
}

/** The log with times in ms from the click, plus the last element focus entered a dialog on: is it still in the page. Null when no log is recording. */
export const readFocusLog = async (page) => {
  try {
    return await page.evaluate(() => {
      const g = window.__a11yFocusLog;
      if (!g || !g.active) return null; // never started, or stopped with the dialog check
      const base = g.clickAt ?? g.t0;
      const rel = (x) => ({ ...x, t: x.t - base });
      const el = g.lastIn?.ref.deref();
      return { events: g.events.map(rel), marks: g.marks.map(rel), lastIn: g.lastIn ? { target: g.lastIn.target, t: g.lastIn.t - base, connected: !!el && el.isConnected } : null };
    });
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
 * @param {{ events: any[], marks: any[], lastIn?: { target: string, t: number, connected: boolean } | null } | null} log
 */
export function focusHistory(log, max = 130) {
  if (!log) return null;
  const clip = (s) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  const since = log.marks.length ? ` since ${log.marks[0].label}` : ' since the click';
  let leave = -1;
  log.events.forEach((e, i) => { if (e.type === 'out' && e.inside && !e.relInside) leave = i; });
  const lastIn = log.lastIn ?? null;
  const unseen = lastIn && (leave < 0 || log.events[leave].t < lastIn.t); // entered after the last recorded leave (or never left): no event says how it ended
  if (unseen) return clip(`focus was inside ${lastIn.target} from ${at(lastIn.t)}; ${lastIn.connected ? 'it left without a focus event' : 'that element was removed (no focusout)'}`);
  if (leave < 0) return clip(`no focus move into a dialog${since}`);
  const out = log.events[leave];
  let entered = null;
  for (let i = leave - 1; i >= 0; i--) { const e = log.events[i]; if (e.type === 'in' && e.inside && !e.relInside) { entered = e; break; } }
  const mark = [...log.marks].reverse().find((m) => m.t <= out.t);
  return clip(`focus was inside ${out.target}${entered ? ` from ${at(entered.t)}` : ''}, moved to ${out.rel ?? 'body'} at ${at(out.t)}${mark ? ` (during ${mark.label})` : ''}`);
}
