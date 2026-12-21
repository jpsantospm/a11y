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
 * The page's HTML (doctype included, like page.content()) with every dev overlay cut out, so html-validate never reads one, and the shadow hosts in it.
 * The HTML starts from the live `documentElement.outerHTML`, so everything else is byte for byte what page.content() returns (a re-parse
 * with DOMParser, which has scripting off, would move a `<noscript>` in <head> into <body> and change the page). Each top-level
 * overlay (one not inside another) is cut out by its own `outerHTML`, found in document order after the previous cut: the serialisation
 * lists elements in document order, so identical overlays are cut one by one, by position. Nothing is cloned or re-parsed: no
 * custom-element constructor runs, and the live page is not changed.
 * `shadow` says where the shadow roots are, which the serialisation drops: `elements` is the count of elements in the HTML, and `hosts` the document-order index (0 = `<html>`) and
 * tag of each element that hosts an open shadow root or is a defined form-associated custom element (a closed root cannot be seen). A TreeWalker skips the overlay subtrees, as the
 * cut does, walks into a `<template>`'s content (the serialisation lists it right after the template), and counts an `<svg>` or `<math>` as html-validate does (the element, none of its body but an svg's `<title>` and `<desc>`). rendered-html lines the indexes up with html-validate's elements.
 * @param {import('playwright').Page} page
 * @returns {Promise<{ html: string, shadow: { elements: number, hosts: { index: number, tag: string }[] } }>}
 */
export function pageForHtmlCheck(page) {
  return page.evaluate((/** @type {string} */ sel) => {
    const g = /** @type {any} */ (globalThis); // runs in the page, where the DOM exists; the repo's tsc has no DOM lib
    const doctype = g.document.doctype ? new g.XMLSerializer().serializeToString(g.document.doctype) : '';
    const html = g.document.documentElement.outerHTML;
    let elements = 0;
    /** @type {{ index: number, tag: string }[]} */
    const hosts = [];
    const html5 = 'http://www.w3.org/1999/xhtml';
    /** html-validate skips the body of an `<svg>` or `<math>`, except every `<title>` and `<desc>` in an svg (found by its tag scan, at any depth, whatever they sit in; their own content is skipped too). @param {any} parent */
    const svgKept = (parent) => { for (const c of parent.children) { if (c.localName === 'title' || c.localName === 'desc') elements++; else svgKept(c); } };
    /** @param {any} root */
    const walk = (root) => {
      const walker = g.document.createTreeWalker(root, g.NodeFilter.SHOW_ELEMENT, {
        acceptNode: (/** @type {any} */ el) => (el.matches(sel) || (el.parentElement && el.parentElement.namespaceURI !== html5) ? g.NodeFilter.FILTER_REJECT : g.NodeFilter.FILTER_ACCEPT),
      });
      for (let el = walker.nextNode(); el; el = walker.nextNode()) {
        if (el.shadowRoot || (el.localName.includes('-') && g.customElements.get(el.localName)?.formAssociated)) hosts.push({ index: elements, tag: el.localName });
        elements++;
        if (el.namespaceURI !== html5 && el.localName === 'svg') svgKept(el);
        if (el.localName === 'template' && el.content) walk(el.content);
      }
    };
    walk(g.document);
    let out = '', pos = 0;
    for (const o of /** @type {any[]} */ ([...g.document.querySelectorAll(sel)]).filter((e) => !e.parentElement?.closest(sel))) {
      const mine = o.outerHTML;
      const at = html.indexOf(mine, pos);
      if (at < 0) continue;
      out += html.slice(pos, at);
      pos = at + mine.length;
    }
    return { html: doctype + out + html.slice(pos), shadow: { elements, hosts } };
  }, DEV_OVERLAY_SELECTOR);
}

/**
 * The page's HTML with every dev overlay cut out: what page.content() returns, minus the overlays (see `pageForHtmlCheck`).
 * @param {import('playwright').Page} page
 * @returns {Promise<string>}
 */
export async function contentWithoutOverlays(page) {
  return (await pageForHtmlCheck(page)).html;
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
