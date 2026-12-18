// @ts-check
// Elements a framework's dev server injects into the page (error overlays, dev toolbars). They are not the app: axe and the walk's own checks skip them and everything inside them.

/** Tag names of the known dev-only overlays. The one list: axe's exclude and every own check read it. */
export const DEV_OVERLAYS = Object.freeze(['nextjs-portal', 'vite-error-overlay', 'astro-dev-toolbar', 'nuxt-devtools-container']);

/** The same list as one CSS selector, to pass into page.evaluate() for `el.closest(selector)`. */
export const DEV_OVERLAY_SELECTOR = DEV_OVERLAYS.join(',');
