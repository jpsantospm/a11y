// @ts-check
// Content that appears only on scroll (IntersectionObserver reveals, `whileInView`, lazy sections) is not on the page until something scrolls it into view, and axe skips it. Before a scan the walk scrolls through the page and back.
import { DEV_OVERLAY_SELECTOR } from './dev-overlays.mjs';
import { DIALOG_SEL } from './focus-log.mjs';
import { installScroll } from './reveal-page.mjs';
import { SCROLL_NOTE } from './scroll-notes.mjs';
import { settle } from './steps.mjs';

/** The most scroll positions of one scan, each half a viewport after the last (30 screens), and the most time spent on them: an endless feed never ends. */
const MAX_STEPS = 60;
const MAX_MS = 5000;
/** A scroll container that is not the window is scrolled when it shows over at least this share of the viewport. */
const MAIN_SHARE = 0.5;
/** How many more times the walk scrolls on when the page got longer. A count, not a time, so a feed loads the same however fast it answers. */
const GROWTH_ROUNDS = 2;
/** After each round: the quiet time with no request starting or ending, and the most the walk waits for that. */
const QUIET_MS = 300;
const REQUESTS_MAX_MS = 2000;
/** Requests not waited for: connections that stay open, and pings, which bring nothing to the page. */
const NOT_WAITED = Object.freeze(['eventsource', 'media', 'ping', 'websocket']);
const NAVIGATED = 'the page navigated while it was being scrolled';

/** Follows the requests that start from now on. `idle` waits until none is pending and none has started or ended for QUIET_MS; false when one was still pending at the bound. */
function followRequests(/** @type {import('playwright').Page} */ page) {
  const pending = new Map();
  let last = 0;
  const started = (/** @type {import('playwright').Request} */ r) => { if (!NOT_WAITED.includes(r.resourceType())) pending.set(r, last = Date.now()); };
  const ended = (/** @type {import('playwright').Request} */ r) => { if (pending.delete(r)) last = Date.now(); };
  page.on('request', started).on('requestfinished', ended).on('requestfailed', ended);
  return {
    async idle() {
      const t0 = last = Date.now();
      while (Date.now() - t0 < REQUESTS_MAX_MS) {
        if (!pending.size && Date.now() - last >= QUIET_MS) return true;
        await page.waitForTimeout(50);
      }
      return ![...pending.values()].some((at) => at < t0 + QUIET_MS); // only one that was waited for all along: a page that polls is never quiet
    },
    stop() { page.off('request', started).off('requestfinished', ended).off('requestfailed', ended); },
  };
}

/** One step of `installScroll`'s object. A page that navigated has lost it, or its context. */
async function call(/** @type {import('playwright').Page} */ page, /** @type {string} */ step) {
  const r = await page.evaluate(async (name) => {
    const s = /** @type {any} */ (globalThis).__a11yScroll;
    return s ? { value: await s[name]() } : null;
  }, step).catch((e) => { throw /context was destroyed|because of a navigation/.test(e.message) ? new Error(NAVIGATED, { cause: e }) : e; });
  if (!r) throw new Error(NAVIGATED);
  return r.value;
}

/**
 * Scrolls the window and the main scroll container through to the end, puts their positions and the focus back, and waits (the settle of steps.mjs) for what appeared.
 * Nothing is scrolled while a modal dialog, a menu or a popover is open (scrolling closes some), when nothing can scroll, or with `dialog` (the step says a dialog is open).
 * The page is never clicked or typed into: what the scroll opens stays open.
 * `notes`: what may be missing from the scan (scroll-notes.mjs). `opened`: the scroll opened a dialog, menu or popover, so the focus is the page's.
 * @param {import('playwright').Page} page
 * @param {{ dialog?: boolean, maxMs?: number }} [options] `maxMs`: for tests, so that the step limit is what ends the scroll
 * @returns {Promise<{ notes: { kind: keyof typeof SCROLL_NOTE, count?: number }[], opened: boolean }>}
 */
export async function revealByScrolling(page, { dialog = false, maxMs = MAX_MS } = {}) {
  /** @type {{ kind: keyof typeof SCROLL_NOTE, count?: number }[]} */
  const notes = [];
  if (dialog) return { notes, opened: false };
  try {
    await page.evaluate(installScroll, { overlay: DEV_OVERLAY_SELECTOR, dialogs: DIALOG_SEL, share: MAIN_SHARE, maxSteps: MAX_STEPS, maxMs });
    const start = await call(page, 'start');
    if (start.open) notes.push({ kind: start.open });
    if (!start.targets) return { notes, opened: false };
    const requests = followRequests(page);
    let loading = false;
    try {
      for (let growth = 0; ; growth++) {
        const { cut } = await call(page, 'round');
        if (!await requests.idle()) loading = true;
        if (cut || growth === GROWTH_ROUNDS || !await call(page, 'grown')) break;
      }
    } finally {
      requests.stop();
      await call(page, 'back').catch(() => {}); // the error that is on its way says more
    }
    await settle(page, { watchRestarts: false, networkIdle: false });
    const after = await call(page, 'inspect');
    if (after.opened) notes.push({ kind: SCROLL_NOTE.opened });
    if (after.short) notes.push({ kind: SCROLL_NOTE.end });
    if (loading) notes.push({ kind: SCROLL_NOTE.loading });
    if (after.hidden) notes.push({ kind: SCROLL_NOTE.hidden, count: after.hidden });
    if (after.clipped) notes.push({ kind: SCROLL_NOTE.clipped });
    return { notes, opened: after.opened };
  } finally {
    await page.evaluate(() => { delete (/** @type {any} */ (globalThis)).__a11yScroll; }).catch(() => {});
  }
}
