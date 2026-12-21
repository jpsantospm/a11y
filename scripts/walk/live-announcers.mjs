// @ts-check
// A UI library's visually hidden live announcer builds transient nodes of its own (react-aria's `[data-live-announcer]` makes `<div role="img" aria-labelledby=…>` whose ids are gone a moment later). axe still scans them; a hit inside one is needs-human with a note, not the app's markup.

/** The known announcers: a CSS selector for the container and the library it comes from. The one list: add another library's announcer only when a real walk shows one. */
const LIVE_ANNOUNCERS = Object.freeze([Object.freeze({ selector: '[data-live-announcer]', library: 'react-aria' })]);

/** `measured.reason` of a finding inside an announcer; `REASON_LABELS` in `needs-human.mjs` words it. */
export const ANNOUNCER_REASON = 'live-announcer';

/** @param {string} library */
export const announcerNote = (library) => `this node is in the UI library's live announcer (${library}), not the app's markup: confirm whether announcements are heard and report upstream if broken`;
export const GONE_NOTE = 'this node was gone before the kit could check where it sat';

/**
 * Where each axe node sits, read in the page, from the node's `ancestry` (axe's full `html > body > div:nth-child(2) > div` path, asked for with `ancestry: true`; its `target` is only the shortest unique selector, e.g. `div[role="img"]`, which says nothing once the node is gone). Per path: `{ library }` inside an announcer, `'gone'` when the node no longer
 * exists and none of its ancestors (`a > b > c` tried as `a > b`, then `a`; the nearest one that still exists is used) sits inside one (react-aria removes
 * announcements after about 7 s, and axe has finished by then), `null` otherwise (or a target through an iframe, which is not resolved).
 * A shadow step (`[['#host', '#x']]`) is read through `host.shadowRoot`; `closest` runs on every element met, because it does not cross a shadow boundary.
 * @param {import('playwright').Page} page
 * @param {Array<Array<string | string[]>>} ancestries axe node ancestry paths
 * @returns {Promise<Array<{ library: string } | 'gone' | null>>}
 */
export function liveAnnouncerPlacement(page, ancestries) {
  return page.evaluate(([list, announcers]) => {
    /** @param {any} el */
    const libraryOf = (el) => announcers.find((a) => el.closest(a.selector))?.library;
    return list.map((target) => {
      if (target.length !== 1) return null;
      const path = Array.isArray(target[0]) ? target[0] : [target[0]];
      /** @type {any} */
      let root = /** @type {any} */ (globalThis).document; // runs in the page, where the DOM exists; the repo's tsc has no DOM lib
      for (let i = 0; i < path.length; i++) {
        const parts = path[i].split(' > ');
        let found = null, kept = parts.length;
        for (; kept >= 1 && !found; kept--) found = root?.querySelector(parts.slice(0, kept).join(' > '));
        kept++;
        if (!found) return 'gone';
        const library = libraryOf(found);
        if (library) return { library };
        if (kept < parts.length) return 'gone'; // only an ancestor resolves, and it is outside every announcer
        if (i === path.length - 1) return null;
        root = found.shadowRoot;
      }
      return 'gone';
    });
  }, /** @type {const} */ ([ancestries, LIVE_ANNOUNCERS]));
}
