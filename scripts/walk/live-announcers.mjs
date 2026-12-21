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
 * Where each axe node sits, read in the page, from the node's `ancestry` (axe's full `html > body > div:nth-child(2) > div` path, asked for with `ancestry: true`; its `target` is only the shortest unique selector, e.g. `div[role="img"]`, which says nothing once the node is gone). Per node: the full path is tried first and must match axe's `target` (a sibling added or removed since axe ran moves `:nth-child` positions); if not, `querySelectorAll(target)`: one match is the node (it moved), several are `'gone'` (never a guess), none means it is gone and its ancestors are tried. Result: `{ library }` inside an announcer, `'gone'` when the node no longer
 * exists and none of its ancestors (`a > b > c` tried as `a > b`, then `a`; the nearest one that still exists is used) sits inside one (react-aria removes
 * announcements after about 7 s, and axe has finished by then), `null` otherwise (or a node with no
 * single-frame `ancestry` and `target` of the same depth, such as one through an iframe: not resolved, no downgrade).
 * A shadow step (`[['#host', '#x']]`) is read through `host.shadowRoot`; `closest` runs on every element met, because it does not cross a shadow boundary.
 * The path is split on ` > `: axe writes each step as a tag and `:nth-child(n)` only, so no attribute value is in it.
 * @param {import('playwright').Page} page
 * @param {Array<{ ancestry?: unknown, target?: unknown }>} nodes axe nodes: `ancestry` and `target`, each `[string | string[]]` for one frame
 * @returns {Promise<Array<{ library: string } | 'gone' | null>>}
 */
export function liveAnnouncerPlacement(page, nodes) {
  return page.evaluate(([list, announcers]) => {
    /** @param {any} el */
    const libraryOf = (el) => announcers.find((a) => el.closest(a.selector))?.library;
    /** Does `el` match the flagged step? A selector the browser rejects cannot confirm it. @param {any} el @param {string} selector */
    const isSame = (el, selector) => { try { return el.matches(selector); } catch { return false; } };
    /** One frame as a list of steps, or null when it is not `[string | string[]]`. @param {any} frame */
    const stepsOf = (frame) => {
      if (!Array.isArray(frame) || frame.length !== 1) return null;
      const steps = Array.isArray(frame[0]) ? frame[0] : [frame[0]];
      return steps.length && steps.every((x) => typeof x === 'string') ? steps : null;
    };
    return list.map((node) => {
      const path = stepsOf(node?.ancestry), flagged = stepsOf(node?.target);
      if (!path || !flagged || flagged.length !== path.length) return null;
      /** @type {any} */
      let root = /** @type {any} */ (globalThis).document; // runs in the page, where the DOM exists; the repo's tsc has no DOM lib
      for (let i = 0; i < path.length; i++) {
        const parts = path[i].split(' > ');
        let found = root?.querySelector(path[i]);
        if (found && !isSame(found, flagged[i])) found = null; // the whole path now names an element axe did not flag
        let ancestor = false;
        if (!found) {
          // the node moved (a sibling came or went) or is gone: axe's own selector for it says which
          let hits = [];
          try { hits = [...root.querySelectorAll(flagged[i])]; } catch { /* a selector the browser rejects finds nothing */ }
          if (hits.length > 1) return 'gone';
          found = hits[0] ?? null;
          for (let kept = parts.length - 1; kept >= 1 && !found; kept--) { found = root?.querySelector(parts.slice(0, kept).join(' > ')); ancestor = !!found; }
        }
        if (!found) return 'gone';
        const library = libraryOf(found);
        if (library) return { library };
        if (ancestor) return 'gone'; // only an ancestor resolves, and it is outside every announcer
        if (i === path.length - 1) return null;
        root = found.shadowRoot;
      }
      return 'gone';
    });
  }, /** @type {const} */ ([nodes, LIVE_ANNOUNCERS]));
}
