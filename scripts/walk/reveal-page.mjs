// @ts-check
// The page side of the scroll before a scan (see reveal.mjs).

/**
 * Runs in the page, so it is self-contained: puts `window.__a11yScroll` there, with the steps reveal.mjs calls in turn. reveal.mjs deletes it.
 * @param {{ overlay: string, dialogs: string, share: number, maxSteps: number, maxMs: number }} limits
 */
export function installScroll({ overlay, dialogs, share, maxSteps, maxMs }) {
  const g = /** @type {any} */ (globalThis); // the repo's tsc has no DOM lib
  const doc = g.document;
  const style = (/** @type {any} */ el) => g.getComputedStyle(el);
  const clips = (/** @type {any} */ el) => /hidden|clip/.test(style(el).overflowY);
  const root = doc.documentElement, body = doc.body;
  const view = doc.scrollingElement ?? root;

  const rendered = (/** @type {any} */ el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const inView = (/** @type {any} */ r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < g.innerWidth && r.top < g.innerHeight;
  // a wrapper with no box of its own (only fixed children) is as open as what is in it
  const shown = (/** @type {any} */ el) => {
    if (el.closest(overlay) || !rendered(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return inView(r);
    return [...el.querySelectorAll('*')].some((c) => rendered(c) && inView(c.getBoundingClientRect()));
  };
  const any = (/** @type {string} */ sel) => [...doc.querySelectorAll(sel)].some(shown);

  // An accordion is `aria-expanded` too, but its panel is in the flow: only a panel laid over the page counts as a menu.
  // A tall narrow one is a sidebar that stays; a tall wide one is a drawer.
  const isMenuPanel = (/** @type {any} */ panel) => {
    if (!shown(panel) || !/absolute|fixed/.test(style(panel).position)) return false;
    const r = panel.getBoundingClientRect();
    return !(r.height >= g.innerHeight * 0.8 && r.width < g.innerWidth / 2);
  };
  const openKind = () => {
    if (any('[aria-modal=true], dialog:modal')) return 'modal';
    const laidOver = [...doc.querySelectorAll('[aria-expanded=true][aria-controls]')].some((e) => shown(e)
      && e.getAttribute('aria-controls').split(/\s+/).some((/** @type {string} */ id) => { const p = doc.getElementById(id); return !!p && isMenuPanel(p); }));
    return laidOver || any(':popover-open, [aria-haspopup]:not([aria-haspopup=false])[aria-expanded=true], [role=combobox][aria-expanded=true]') ? 'popup' : null;
  };

  // Dialogs with no modal mark: one that was not there before the scroll was opened by it.
  const dialogsShown = () => [...doc.querySelectorAll(dialogs)].filter(shown);
  let before = new Set();
  const opened = () => !!openKind() || dialogsShown().some((d) => !before.has(d));

  // How far an element can scroll and has, as a distance from where its content starts: `column-reverse` starts at the bottom and scrollTop goes negative.
  const reversed = (/** @type {any} */ el) => style(el).display.includes('flex') && style(el).flexDirection === 'column-reverse';
  const max = (/** @type {any} */ el) => el.scrollHeight - el.clientHeight;

  const findTargets = () => {
    const found = [];
    // body's overflow applies to the viewport while html's is visible
    if (max(view) > 1 && !clips(root) && !(style(root).overflowY === 'visible' && body && clips(body))) found.push(view);
    let /** @type {any} */ main, mainArea = g.innerWidth * g.innerHeight * share;
    for (const el of doc.querySelectorAll('body, body *')) {
      if (max(el) <= 1 || el === view || el.closest(overlay)) continue;
      if (el === body && style(root).overflowY === 'visible') continue;
      if (!/auto|scroll|overlay/.test(style(el).overflowY)) continue;
      const r = el.getBoundingClientRect();
      const area = Math.max(0, Math.min(r.right, g.innerWidth) - Math.max(r.left, 0)) * Math.min(r.height, g.innerHeight);
      if (area >= mainArea) { main = el; mainArea = area; }
    }
    if (main) found.push(main);
    return found.map((el) => ({ el, main: el === main, sign: reversed(el) ? -1 : 1, top: el.scrollTop, left: el.scrollLeft, reached: -1 }));
  };

  // two frames: IntersectionObserver reports in the first, a page's handler draws in the second (the timer: a page that gets no frames)
  const frames = () => Promise.race([new Promise((r) => g.requestAnimationFrame(() => g.requestAnimationFrame(r))), new Promise((r) => setTimeout(r, 100))]);

  /** @type {ReturnType<typeof findTargets>} */
  let targets = [];
  let /** @type {any} */ focused, steps = 0, spent = 0, cut = false;

  /** Elements with their own text that were scrolled past and are hidden by opacity 0 or visibility: not sr-only, not positioned (closed menus, tooltips, slides), not hidden from assistive tech on purpose. */
  const hiddenText = () => {
    const passed = (/** @type {any} */ el) => targets.some((t) => {
      if (!t.el.contains(el)) return false;
      const from = t.el === view ? 0 : t.el.getBoundingClientRect().top;
      return t.sign < 0 || el.getBoundingClientRect().top - from + t.el.scrollTop <= t.reached + t.el.clientHeight;
    });
    // A positioned box counts as on purpose only while it is the hidden one: an app root or a fixed `main` is positioned too.
    const onPurpose = (/** @type {any} */ el) => {
      for (let n = el; n && n !== body; n = n.parentElement) {
        const s = style(n);
        if (n.inert || n.getAttribute('aria-hidden') === 'true') return true;
        if (/absolute|fixed/.test(s.position) && (s.opacity === '0' || s.visibility === 'hidden')) return true;
        if (clips(n) && n.getBoundingClientRect().height <= 1) return true; // a closed accordion
      }
      return false;
    };
    return [...doc.querySelectorAll('body *')].filter((el) => {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
      if (rendered(el) || !el.checkVisibility() || el.closest(overlay)) return false; // shown, or not laid out at all (display: none)
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.right > 0 && r.left < g.innerWidth && passed(el) && !onPurpose(el);
    }).length;
  };

  // a wrapper that clips around the main container: axe takes what is below its box for hidden
  const clipped = () => targets.some((t) => {
    if (!t.main) return false;
    for (let n = t.el.parentElement; n; n = n.parentElement) if (style(n).overflow === 'hidden') return true; // axe's own test
    return false;
  });

  g.__a11yScroll = {
    start() {
      targets = findTargets();
      // Said even when a modal's scroll lock leaves nothing to scroll, if there is more than a screen of content behind it.
      const open = openKind();
      if (open && (targets.length || Math.max(view.scrollHeight, body?.scrollHeight ?? 0) > view.clientHeight + 1)) return { open };
      if (!targets.length) return { targets: 0 };
      before = new Set(dialogsShown());
      focused = doc.activeElement;
      return { targets: targets.length };
    },
    /** Scrolls each target on from where it got to, to the end it has now: what it grows by meanwhile is for the next round. */
    async round() {
      const t0 = g.performance.now();
      for (const t of targets) {
        const end = max(t.el), half = t.el.clientHeight / 2;
        for (let at = t.reached < 0 ? 0 : Math.min(t.reached + half, end); ; at = Math.min(at + half, end)) {
          if (steps >= maxSteps || spent + g.performance.now() - t0 >= maxMs) { cut = true; break; }
          t.el.scrollTo({ top: t.sign * at, left: t.left, behavior: 'instant' }); // `instant` also beats `scroll-behavior: smooth`
          steps++;
          await frames();
          t.reached = at;
          if (at >= end - 1) break;
        }
      }
      spent += g.performance.now() - t0;
      return { cut };
    },
    grown: () => targets.some((t) => max(t.el) - Math.max(t.reached, 0) > 1),
    /** Positions back, and the focus too unless the scroll opened something that may hold it now. */
    back() {
      for (const t of targets) t.el.scrollTo({ top: t.top, left: t.left, behavior: 'instant' });
      if (opened() || doc.activeElement === focused) return;
      if (focused && focused !== body && focused.isConnected) focused.focus({ preventScroll: true });
      else doc.activeElement?.blur?.();
    },
    inspect: () => ({
      opened: opened(),
      short: cut || targets.some((t) => max(t.el) - Math.max(t.reached, 0) > t.el.clientHeight / 2),
      hidden: hiddenText(),
      clipped: clipped(),
    }),
  };
}
