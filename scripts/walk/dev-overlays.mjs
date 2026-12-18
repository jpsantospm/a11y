// @ts-check
// Elements a framework's dev server injects into the page (error overlays, dev toolbars). They are not the app: axe, the walk's own checks and rendered-html skip them and everything inside them.

/**
 * CSS selectors of the known dev-only overlays (tag names for custom elements, an id for Nuxt DevTools 3's light-DOM holder). The one list: axe's exclude, every own check and rendered-html read it.
 *  - `nextjs-portal`: Next.js (dev indicator and runtime-error overlay, shadow root)
 *  - `vite-error-overlay`: Vite (error overlay)
 *  - `astro-dev-toolbar`: Astro (dev toolbar)
 *  - `#nuxt-devtools-container`: Nuxt DevTools 3 (light-DOM holder; its `nuxt-devtools-anchor` launcher sits in a shadow root inside it)
 *  - `devframes-dock-embedded`: Nuxt DevTools 4 and Vite DevTools (custom element mounted by `@devframes/hub-ui`'s embedded.js)
 */
export const DEV_OVERLAY_SELECTORS = Object.freeze(['nextjs-portal', 'vite-error-overlay', 'astro-dev-toolbar', '#nuxt-devtools-container', 'devframes-dock-embedded']);

/** The same list as one selector, to pass into page.evaluate() for `el.closest(selector)`. */
export const DEV_OVERLAY_SELECTOR = DEV_OVERLAY_SELECTORS.join(',');

/**
 * The page's HTML (doctype included, like page.content()) with every dev overlay removed, so html-validate never reads one.
 * The markup is re-parsed into an inert document, so the live page's custom-element constructors never run.
 * @param {import('playwright').Page} page
 * @returns {Promise<string>}
 */
export function contentWithoutOverlays(page) {
  return page.evaluate((/** @type {string} */ sel) => {
    const g = /** @type {any} */ (globalThis); // runs in the page, where the DOM exists; the repo's tsc has no DOM lib
    const d = g.document.doctype;
    const inert = new g.DOMParser().parseFromString(g.document.documentElement.outerHTML, 'text/html'); // scripting is off there: nothing upgrades
    inert.querySelectorAll(sel).forEach((/** @type {any} */ e) => e.remove());
    return (d ? `<!DOCTYPE ${d.name}${d.publicId ? ` PUBLIC "${d.publicId}"` : ''}${d.systemId ? ` "${d.systemId}"` : ''}>` : '') + inert.documentElement.outerHTML;
  }, DEV_OVERLAY_SELECTOR);
}

/**
 * The selectors of dev overlays that hold an open dialog (`[role=dialog]`, `dialog[open]`), in their light DOM or their shadow root:
 * a framework shows its runtime-error overlay that way, and the scan is then not of the app's real state.
 * @param {import('playwright').Page} page
 * @returns {Promise<string[]>}
 */
export function overlaysWithOpenDialog(page) {
  return page.evaluate((/** @type {string[]} */ sels) => sels.filter((sel) => [.../** @type {any} */ (globalThis).document.querySelectorAll(sel)].some((/** @type {any} */ o) => o.querySelector('[role=dialog],dialog[open]') || o.shadowRoot?.querySelector('[role=dialog],dialog[open]'))), [...DEV_OVERLAY_SELECTORS]);
}

/**
 * The one warning line for a checkpoint, or undefined when no overlay is open.
 * @param {string} checkpoint
 * @param {string[]} selectors
 */
export function overlayWarning(checkpoint, selectors) {
  if (!selectors.length) return undefined;
  return `warning: a dev overlay is open at ${checkpoint} (${selectors.join(', ')}); an error may be showing, the scan may not be the app's real state`;
}
