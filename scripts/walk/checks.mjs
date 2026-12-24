// Walk checks. Each `check*` returns findings in the shape described in references/findings.md (built by scripts/findings.mjs).
// The measuring functions (runAxe, structure, tabWalk, nonTextContrast, reflow, zoom200, textSpacing)
// are ported from the author's earlier walk prototype, cleaned of project specifics.
import { DEV_OVERLAY_SELECTORS, DEV_OVERLAY_SELECTOR, pageForHtmlCheck, overlaysWithOpenDialog, overlayWarning } from './dev-overlays.mjs';
import { liveAnnouncerPlacement, announcerNote, ANNOUNCER_REASON, GONE_NOTE } from './live-announcers.mjs';
import AxeBuilder from '@axe-core/playwright';
import { SEVERITY, SOURCE, DEFAULT_TARGET, UNSTABLE_ID, SUMMARY_MESSAGE_MAX, severityFor, makeFinding, withoutGenerated } from '../findings.mjs';
import { PW_PREFIX } from './steps.mjs';
import { revealByScrolling } from './reveal.mjs';
import { DIALOG_SEL, evaluateWithDescribe, focusHistory, markFocusLog, readFocusLog, endFocusLog } from './focus-log.mjs';
import { checkRenderedHtml } from './rendered-html.mjs';
import { GATE_CHECKS, CHECK_NAMES } from './check-names.mjs';

export { DEFAULT_TARGET, makeFinding };

/** Everything after the origin (path, search, hash), unlike routeOf, which drops the query. Expects a normalised http(s) URL with a path after the host; other input is returned unchanged. */
export const stripOrigin = (url) => url.replace(/^https?:\/\/[^/]+/, '');

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// ---------- pure helpers ----------

/** axe tag `wcag143` → "1.4.3", `wcag2411` → "2.4.11". */
export function wcagFromTags(tags = []) {
  return tags.filter((t) => /^wcag\d{3,}$/.test(t)).map((t) => `${t[4]}.${t[5]}.${t.slice(6)}`);
}

/**
 * Severity of an axe result, through severityFor. `incomplete` = axe could not decide.
 * Criteria above the project's `target` (default 2.2 AA), AAA and best-practice rules (no criterion tag) are `recommended`.
 */
export function severityFromAxe({ tags = [] }, { incomplete = false, target = DEFAULT_TARGET } = {}) {
  if (incomplete) return SEVERITY.NEEDS_HUMAN;
  return severityFor(wcagFromTags(tags), target);
}

// ---------- measuring (ported) ----------

/** The visibility helper, defined once in the page (window.__a11yVis) and used by the evaluate() blocks below. */
export const VIS_SRC = `window.__a11yVis = window.__a11yVis || ((e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; })`;
export const ensureVis = (page) => page.evaluate(VIS_SRC);

export async function runAxe(page) {
  // label-content-name-mismatch (2.5.3) is tagged `experimental`, so axe leaves it off unless it is enabled by name.
  // One options() call: it replaces the whole option object, so withTags() before it would be lost.
  const builder = new AxeBuilder({ page }).options({ runOnly: { type: 'tag', values: AXE_TAGS }, ancestry: true, rules: { 'label-content-name-mismatch': { enabled: true } } });
  for (const sel of DEV_OVERLAY_SELECTORS) builder.exclude(sel);
  const r = await builder.analyze();
  return { violations: r.violations, incomplete: r.incomplete };
}

export async function structure(page) {
  await ensureVis(page);
  return page.evaluate((ov) => {
    const vis = window.__a11yVis;
    const all = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.closest(ov));
    const name = (e) => (e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))?.textContent) || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const headings = all('h1,h2,h3,h4,h5,h6,[role=heading]').map((h) => ({ level: +(h.getAttribute('aria-level') || h.tagName[1] || 0), text: name(h), visible: vis(h) }));
    const lm = 'header,nav,main,aside,footer,form[aria-label],form[aria-labelledby],section[aria-label],section[aria-labelledby],[role=banner],[role=navigation],[role=main],[role=complementary],[role=contentinfo],[role=region],[role=search]';
    const landmarks = all(lm).map((e) => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role'), label: e.getAttribute('aria-label') || '', visible: vis(e) }));
    const isMainTarget = (t) => !!t && (t.matches('main,[role=main],h1') || !!t.closest('main,[role=main]') || !!t.querySelector('main,[role=main]'));
    const skip = all('a[href^="#"]').filter((a) => { const id = decodeURIComponent(a.getAttribute('href').slice(1)); return id && isMainTarget(document.getElementById(id)); }).map((a) => a.textContent.trim());
    return { title: document.title, lang: document.documentElement.lang, headings, landmarks, skipLinks: skip, h1Count: headings.filter((h) => h.level === 1 && h.visible).length };
  }, DEV_OVERLAY_SELECTOR);
}

const FOCUSABLE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[role=button],[role=link],[role=radio],[role=switch],[role=tab]';

// Smooth scrolling (Bootstrap's reboot sets it on :root) leaves the focused element mid-scroll when it is measured right
// after Tab, so a link below the fold looks off-screen. The walk turns it off inline on html and body, and restores it.
const SMOOTH_KEY = '__a11yScrollBehavior';
const setScrollBehavior = (page, off) => page.evaluate(([off, key]) => {
  for (const el of [document.documentElement, document.body]) {
    if (!el) continue;
    if (off) {
      el[key] = [el.style.getPropertyValue('scroll-behavior'), el.style.getPropertyPriority('scroll-behavior'), el.hasAttribute('style')];
      el.style.setProperty('scroll-behavior', 'auto', 'important');
    } else if (el[key]) {
      const [v, pr, styled] = el[key];
      if (v) el.style.setProperty('scroll-behavior', v, pr); else el.style.removeProperty('scroll-behavior');
      if (!styled && !el.getAttribute('style')) el.removeAttribute('style'); // not left behind as `style=""`
      delete el[key];
    }
  }
}, [off, SMOOTH_KEY]);

export async function tabWalk(page, max = 70) {
  await setScrollBehavior(page, true);
  // A page that navigated or closed must not mask the real error.
  try { return await tabWalkInner(page, max); } finally {
    await removeMarkers(page).catch(() => {});
    await setScrollBehavior(page, false).catch(() => {});
  }
}

// The walk's marker on each stop. Left on the page, a later scan's axe target would be `a[data-a11y-i="3"]` and the saved HTML would hold it.
const removeMarkers = (page) => page.evaluate(() => { for (const e of document.querySelectorAll('[data-a11y-i]')) e.removeAttribute('data-a11y-i'); });

// Tab stops the page offers: a native radio group (same name, same form owner or none) is one stop, the browser tabs to its checked radio or else the first or last
function countReachable(page) {
  return page.evaluate(([sel, ov]) => {
    const groups = new Map();
    let n = 0;
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest(ov) || e.tabIndex < 0 || e.disabled || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue;
      if (e.tagName === 'INPUT' && e.type === 'radio' && e.name) {
        let byName = groups.get(e.form);
        if (!byName) groups.set(e.form, (byName = new Set())); // keyed by the form element (null: no form)
        if (byName.has(e.name)) continue;
        byName.add(e.name);
      }
      n++;
    }
    return n;
  }, [FOCUSABLE, DEV_OVERLAY_SELECTOR]);
}

async function tabWalkInner(page, max) {
  await page.evaluate(([sel, ov]) => {
    let i = 0;
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest(ov)) continue;
      const s = getComputedStyle(e);
      e.setAttribute('data-a11y-i', String(i++));
      e.__base = [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine].join('|');
    }
    document.activeElement?.blur?.();
    window.scrollTo(0, 0);
  }, [FOCUSABLE, DEV_OVERLAY_SELECTOR]);
  await page.evaluate(() => {
    const own = document.body.getAttribute('tabindex');
    document.body.setAttribute('tabindex', '-1');
    document.body.focus();
    if (own === null) document.body.removeAttribute('tabindex'); else document.body.setAttribute('tabindex', own);
  });
  const stops = [];
  const seen = new Set();
  const adhocSeen = new Set();
  for (let n = 0; n < max; n++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(([ov, sel]) => {
      const e = document.activeElement;
      if (!e || e === document.body) return { body: true };
      if (e.closest(ov)) return { overlay: true }; // a dev overlay is not the app: not a stop
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      const cur = [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine].join('|');
      const outline = s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0;
      const shadow = s.boxShadow !== 'none';
      const changed = e.__base !== undefined && e.__base !== cur;
      let nearby = false;
      for (const x of [e.parentElement, e.parentElement?.parentElement, e.nextElementSibling, e.firstElementChild]) {
        if (!x) continue;
        const t = getComputedStyle(x);
        if ((t.outlineStyle !== 'none' && parseFloat(t.outlineWidth) > 0 && x.matches(':focus-within')) || (t.boxShadow !== 'none' && x.matches(':focus-within'))) nearby = true;
      }
      // a stop outside FOCUSABLE (e.g. a scrollable region focusable in Chromium) gets its own identity here, so two look-alike elements are two stops
      // adhoc = outside FOCUSABLE only: a late-added link is already in the reachable query
      let adhoc = false;
      if (!e.hasAttribute('data-a11y-i')) { window.__a11yStopN = (window.__a11yStopN || 0) + 1; e.setAttribute('data-a11y-i', 't' + window.__a11yStopN); adhoc = !e.matches(sel); }
      const txt = (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
      return {
        el: e.tagName.toLowerCase() + (e.getAttribute('role') ? `[role=${e.getAttribute('role')}]` : '') + (e.id ? '#' + e.id : ''),
        name: txt, href: e.getAttribute('href') || undefined,
        indicator: outline || shadow || nearby || changed,
        offscreen: r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth,
        top: Math.round(r.top + scrollY), left: Math.round(r.left + scrollX),
        inDialog: !!e.closest('[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]'),
        id: e.getAttribute('data-a11y-i'), adhoc,
      };
    }, [DEV_OVERLAY_SELECTOR, FOCUSABLE]);
    if (info.overlay) continue;
    if (info.body) {
      stops.push({ el: 'body/browser-chrome' });
      if (stops.filter((x) => x.el === 'body/browser-chrome').length > 1) { stops.push({ wrap: true, reachable: (await countReachable(page)) + adhocSeen.size }); break; }
      continue;
    }
    const key = info.el + info.name + info.href;
    if (seen.has(info.id + key) && n > 3) {
      // stops reached outside FOCUSABLE are reachable too: count them, so reaching them cannot make a full wrap look like a partial one
      stops.push({ ...info, loop: true, reachable: (await countReachable(page)) + adhocSeen.size });
      break;
    }
    seen.add(info.id + key);
    if (info.adhoc) adhocSeen.add(info.id);
    stops.push(info);
  }
  return stops;
}

export async function nonTextContrast(page) {
  return page.evaluate((ov) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
    const parse = (c) => { if (!c || c === 'transparent') return null; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = parse(getComputedStyle(x).backgroundColor); if (c && c.a > 0.95) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
    const edge = (e) => {
      const s = getComputedStyle(e);
      const out = [];
      if (parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle !== 'none') { const c = parse(s.borderTopColor); if (c && c.a > 0) out.push(['border', c]); }
      for (const m of s.boxShadow.matchAll(/((?:rgba?|oklab|oklch|lab|lch|color)\([^)]+\))\s+0px\s+0px\s+0px\s+(\d+(?:\.\d+)?)px/g)) { if (parseFloat(m[2]) > 0) { const col = parse(m[1]); if (col && col.a > 0) out.push(['ring', col]); } }
      return out;
    };
    const res = [];
    const sel = 'input:not([type=hidden]):not([type=submit]),textarea,select,[role=switch],[role=radio],[role=checkbox],[role=combobox],[role=slider]';
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest(ov)) continue;
      const r = e.getBoundingClientRect();
      let target = e;
      if (r.width < 2 || getComputedStyle(e).opacity === '0') { target = e.closest('label')?.querySelector('div,span') || e.parentElement; }
      let found = null;
      if (r.width < 20 || getComputedStyle(e).opacity === '0') {
        const root = e.closest('label') || e.parentElement;
        for (const x of root.querySelectorAll('*')) { const b = x.getBoundingClientRect(); if (b.width >= 8 && b.width <= 64 && b.height >= 8 && b.height <= 40) { const ed = edge(x); if (ed.length) { found = { x, ed }; break; } } }
      } else {
        for (let x = target, d = 0; x && d < 4 && !found; x = x.parentElement, d++) { const ed = edge(x); if (ed.length) found = { x, ed }; }
      }
      const base = { el: e.tagName.toLowerCase() + (e.getAttribute('type') ? `[${e.getAttribute('type')}]` : '') + (e.getAttribute('role') ? `[role=${e.getAttribute('role')}]` : '') + (e.id ? '#' + e.id : ''), name: (e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.name || '').trim().slice(0, 40) };
      if (!found) { res.push({ ...base, ratio: null }); continue; }
      const bg = bgOf(found.x.parentElement || found.x);
      const best = Math.max(...found.ed.map(([, c]) => ratio(c, bg)));
      res.push({ ...base, ratio: +best.toFixed(2), fail: best < 3 });
    }
    return res;
  }, DEV_OVERLAY_SELECTOR);
}

export async function reflow(page, vp) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(300);
  const r = await page.evaluate((ov) => {
    const de = document.documentElement;
    const over = [];
    if (de.scrollWidth > de.clientWidth + 1) {
      for (const e of document.querySelectorAll('body *')) {
        if (e.closest(ov)) continue;
        const b = e.getBoundingClientRect();
        if (b.width > 0 && b.right > de.clientWidth + 1 && getComputedStyle(e).position !== 'fixed') { over.push(e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') + ` r=${Math.round(b.right)}`); if (over.length >= 5) break; }
      }
    }
    return { scrollW: de.scrollWidth, clientW: de.clientWidth, hscroll: de.scrollWidth > de.clientWidth + 1, over };
  }, DEV_OVERLAY_SELECTOR);
  await page.setViewportSize(vp);
  return r;
}

// Shared by the 200% zoom and the text-spacing checks. Text hidden on purpose for screen readers (Bootstrap's
// `.visually-hidden`, Tailwind's `sr-only`: clip rect(0,0,0,0) or clip-path inset(50%), or a box of 1x1px or less with
// overflow hidden) is clipped by design and skipped.
const CLIP = (ov) => {
  const out = [];
  const hiddenOnPurpose = (s, b) => /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip) || s.clipPath === 'inset(50%)'
    || (b.width <= 1 && b.height <= 1 && (s.overflowX !== 'visible' || s.overflowY !== 'visible'));
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest(ov)) continue;
    const s = getComputedStyle(e);
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const b = e.getBoundingClientRect();
    if (!b.width || !b.height || hiddenOnPurpose(s, b)) continue;
    const clipX = (s.overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1);
    const clipY = (s.overflowY !== 'visible' && e.scrollHeight > e.clientHeight + 1 && s.overflowY !== 'auto' && s.overflowY !== 'scroll');
    if (clipX || clipY) out.push(e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : '') + `:"${e.textContent.trim().slice(0, 30)}"` + (s.textOverflow === 'ellipsis' ? ' (ellipsis)' : ''));
  }
  return [...new Set(out)];
};

export async function zoom200(page, vp) {
  await page.setViewportSize({ width: Math.round(vp.width / 2), height: Math.round(vp.height / 2) });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({ hscroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth }));
  const clipped = await page.evaluate(CLIP, DEV_OVERLAY_SELECTOR);
  await page.setViewportSize(vp);
  return { ...r, clipped: clipped.slice(0, 8) };
}

export async function textSpacing(page) {
  const before = await page.evaluate(CLIP, DEV_OVERLAY_SELECTOR);
  const h = await page.addStyleTag({ content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important} p{margin-bottom:2em!important}' });
  try {
    await page.waitForTimeout(300);
    const after = await page.evaluate(CLIP, DEV_OVERLAY_SELECTOR);
    return { newlyClipped: after.filter((x) => !before.includes(x)).slice(0, 8) };
  } finally { await h.evaluate((n) => n.remove()).catch(() => {}); }
}

// ---------- findings ----------

// css-*, sc-*, CSS-module _x1y2z, letter+digit hashes of 5+ characters, short mixed-case hashes (emotion, styled-components)
const HASHED_CLASS = [/^(?:css|sc|jsx|svelte|emotion|styled|chakra)-[\w-]+$/i, /^_[\w-]{5,}$/, /^(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{5,}$/i, /^(?=(?:.*[A-Z]){2})(?=.*[a-z])[A-Za-z]{5,8}$/];

/** A selector without the parts that churn between builds: :nth-child(), hashed class names. */
export function stableSelector(selector) {
  return selector
    .replace(/:nth-(?:last-)?(?:child|of-type)\([^)]*\)/g, '')
    .replace(/\.((?:[\w-]|\\.)+)/g, (m, cls) => (HASHED_CLASS.some((re) => re.test(cls)) ? '' : m))
    .replace(/\s+/g, ' ').trim().replace(/^[>+~]\s*/, '');
}

const IMPLICIT_ROLE = { a: 'link', button: 'button', img: 'img', select: 'combobox', textarea: 'textbox', summary: 'button' };

/**
 * A target for the finding id that survives CSS and markup churn. Prefers data-testid, a stable id, the name
 * attribute, then role + accessible name (aria-label or visible text); falls back to axe's selector minus
 * :nth-child and hashed class names. `node` is an axe node: { target: string[], html: string }.
 */
export function stableAxeTarget(node) {
  const open = /^<([a-z][\w-]*)((?:\s[^>]*)?)>/i.exec(node.html ?? '');
  if (open) {
    const tag = open[1].toLowerCase();
    const attrs = Object.fromEntries([...open[2].matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1].toLowerCase(), m[2]]));
    if (attrs['data-testid']) return `${tag}[data-testid=${attrs['data-testid']}]`;
    if (attrs.id && !UNSTABLE_ID.test(attrs.id)) return `${tag}#${attrs.id}`;
    if (attrs.name && withoutGenerated(attrs.name) === attrs.name) return `${tag}[name=${attrs.name}]`;
    const text = (attrs['aria-label'] ?? (node.html ?? '').replace(/<[^>]*>/g, '').trim()).replace(/\s+/g, ' ');
    const role = attrs.role ?? IMPLICIT_ROLE[tag];
    if (role && text && text.length <= 80) return `${role} "${text}"`;
  }
  return stableSelector((node.target ?? []).flat().join(' '));
}

const CONTRAST_RULES = new Set(['color-contrast', 'color-contrast-enhanced']);

/** axe's node data for a contrast rule as `measured` (undefined for other rules or when axe gave none). `messageKey` (bgImage, bgGradient, bgOverlap…) is the reason axe could not decide. */
function contrastMeasured(rule, node, { needsHuman }) {
  if (!CONTRAST_RULES.has(rule)) return undefined;
  const d = (node.any ?? []).find((c) => CONTRAST_RULES.has(c.id))?.data;
  if (!d) return undefined;
  const num = (x) => (typeof x === 'number' ? x : undefined);
  const size = typeof d.fontSize === 'string' ? (/\((\d[\d.]*px)\)/.exec(d.fontSize)?.[1] ?? d.fontSize.replace(/\s+/g, '')) : undefined; // axe: "12.0pt (16px)"
  const m = {
    fg: d.fgColor, bg: d.bgColor, ratio: num(d.contrastRatio), expected: typeof d.expectedContrastRatio === 'string' ? Number.parseFloat(d.expectedContrastRatio) : num(d.expectedContrastRatio),
    fontSize: size, fontWeight: d.fontWeight, ...(needsHuman && d.messageKey ? { reason: d.messageKey } : {}),
  };
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && !Number.isNaN(v)));
}

export async function checkAxe(page, ctx) {
  const { violations, incomplete } = await runAxe(page);
  const all = [...violations, ...incomplete].flatMap((v) => v.nodes);
  const placed = all.length ? await liveAnnouncerPlacement(page, all.map((n) => ({ ancestry: n.ancestry, target: n.target }))) : [];
  const placement = new Map(all.map((n, i) => [n, placed[i]]));
  const out = [];
  const seen = new Map();
  const used = new Map(); // `rule|idTarget` → was a generated id involved
  const add = (v, n, { needsHuman }) => {
    const stable = withoutGenerated(stableAxeTarget(n)); // before counting: two elements that differ only in a generated id get #1, #2
    const where = placement.get(n);
    const inAnnouncer = where && where !== 'gone' ? where : null;
    const note = inAnnouncer ? announcerNote(inAnnouncer.library) : where === 'gone' ? GONE_NOTE : '';
    const measured = contrastMeasured(v.id, n, { needsHuman });
    const key = `${v.id}|${needsHuman ? 'h' : 'v'}|${stable}`;
    let idx = seen.get(key) ?? 0;
    // Violations and undecided items are counted apart, so their ids can meet. Where a generated id is involved they are two elements: number them on.
    const generated = [n.target.join(' '), /^<[^>]*>/.exec(n.html ?? '')?.[0] ?? ''].some((t) => withoutGenerated(t) !== t);
    const idTarget = () => (idx ? `${stable}#${idx}` : stable);
    const claim = () => `${v.id}|${idTarget()}`;
    while (used.has(claim()) && (generated || used.get(claim()))) idx++;
    used.set(claim(), generated || !!used.get(claim()));
    seen.set(key, idx + 1);
    out.push(makeFinding(ctx, {
      source: SOURCE.AXE, rule: v.id, wcag: wcagFromTags(v.tags), impact: v.impact, target: n.target.join(' '),
      idTarget: idTarget(),
      severity: needsHuman || inAnnouncer ? SEVERITY.NEEDS_HUMAN : severityFromAxe(v, { target: ctx.target }),
      message: `${needsHuman ? `axe could not decide: ${v.help}` : v.help}${note ? ` (${note})` : ''}`,
      measured: inAnnouncer ? { ...measured, reason: ANNOUNCER_REASON } : measured,
    }));
  };
  for (const v of violations) for (const n of v.nodes) add(v, n, { needsHuman: false });
  for (const v of incomplete) for (const n of v.nodes) add(v, n, { needsHuman: true });
  return out;
}

/** Path of a URL; a hash route (`#/x`, or `#!/x`) is part of it, a plain fragment is not. */
/** The path plus only a #/ or #!/ route hash, unlike stripOrigin, which keeps the query and any hash. */
const routeOf = (u) => { try { const x = new URL(u); return x.pathname + (/^#!?\//.test(x.hash) ? x.hash : ''); } catch { return u; } };

/**
 * Page titles across the scans of one walk (2.4.2). `scans` = [{ checkpoint, url, title }]. An empty title is left to axe's
 * `document-title`; the same title on pages with different paths is one recommended finding per title, listing the paths.
 */
export function checkTitles(scans, ctx) {
  const out = [];
  const groups = new Map();
  for (const s of scans) {
    const title = (s.title ?? '').trim();
    const path = routeOf(s.url);
    if (!title) continue;
    if (!groups.has(title)) groups.set(title, { paths: [], checkpoints: [] });
    const g = groups.get(title);
    if (!g.paths.includes(path)) g.paths.push(path);
    g.checkpoints.push(s.checkpoint);
  }
  for (const [title, g] of groups) {
    if (g.paths.length < 2) continue;
    out.push(makeFinding({ ...ctx, checkpoint: g.checkpoints[0] }, { source: SOURCE.STRUCTURE, rule: 'page-title-duplicate', wcag: ['2.4.2'], severity: SEVERITY.RECOMMENDED, target: `title "${title}"`, message: `${g.paths.length} different pages share the title "${title}" (${g.paths.join(', ')}): a title should tell pages apart` }));
  }
  return out;
}

export async function checkStructure(page, ctx) {
  const s = await structure(page);
  const out = [];
  // Best practices: no WCAG criterion is cited, so severityFor gives `recommended`.
  const f = (rule, severity, message, target = 'page') => out.push(makeFinding(ctx, { source: SOURCE.STRUCTURE, rule, wcag: [], severity, target, message }));
  const best = severityFor([], ctx.target);
  if (s.h1Count === 0) f('no-h1', best, 'No visible level-1 heading');
  if (s.h1Count > 1) f('many-h1', best, `${s.h1Count} visible level-1 headings`);
  const vis = s.headings.filter((h) => h.visible);
  vis.forEach((h, i) => { if (i > 0 && h.level > vis[i - 1].level + 1) f('heading-skip', best, `Heading level jumps from h${vis[i - 1].level} to h${h.level}`, `heading "${h.text}"`); });
  if (!s.landmarks.some((l) => l.tag === 'main' || l.role === 'main')) f('no-main', best, 'No main landmark');
  if (!s.skipLinks.length && s.landmarks.some((l) => l.tag === 'nav' || l.role === 'navigation')) f('no-skip-link', best, 'Navigation present but no skip link (landmarks may satisfy 2.4.1: confirm by hand)');
  return out;
}

/** Order of tab stops against where they sit on the screen: backwards jumps are a hint, not a verdict. */
export function visualOrderJumps(stops, tolerance = 50) {
  const real = stops.filter((s) => s.top !== undefined && !s.offscreen);
  const jumps = [];
  for (let i = 1; i < real.length; i++) if (real[i].top < real[i - 1].top - tolerance) jumps.push({ from: real[i - 1], to: real[i] });
  return jumps;
}

const where = (s) => `${s.el}${s.name ? ` "${s.name}"` : ''}`;
/** As `where`, for the target people read: a named element drops a generated id, which will not be there next time. */
const shown = (s) => where(s.name && withoutGenerated(s.el) !== s.el ? { ...s, el: s.el.replace(/#.*$/, '') } : s);

/**
 * `idTarget`s for targets the kit chose. Without a generated id: the target itself. With one: the id replaced, and the 2nd, 3rd… element
 * of a rule that then reads the same gets `#1`, `#2`. `element` tells a repeat of one element from another.
 */
function idNumbering() {
  const seen = new Map();
  return (rule, target, element = target) => {
    const plain = withoutGenerated(target);
    if (plain === target) return target;
    const key = `${rule}|${plain}`;
    const elements = seen.get(key) ?? [];
    seen.set(key, elements);
    if (!elements.includes(element)) elements.push(element);
    const n = elements.indexOf(element);
    return n ? `${plain}#${n}` : plain;
  };
}

export async function checkKeyboard(page, ctx, { maxTabs = 70, stops } = {}) {
  stops = stops ?? await tabWalk(page, maxTabs);
  const out = [];
  const number = idNumbering();
  const f = (rule, wcag, severity, stop, message, source = SOURCE.KEYBOARD) => {
    const [target, idTarget] = typeof stop === 'string' ? [stop, stop] : [shown(stop), number(rule, where(stop), stop.id)];
    out.push(makeFinding(ctx, { source, rule, wcag, severity, target, idTarget, message }));
  };
  for (const s of stops) {
    if (s.el && s.indicator === false) f('no-focus-indicator', ['2.4.7'], SEVERITY.NEEDS_HUMAN, s, 'Focus moves here but nothing visible changes (a heuristic: confirm by hand)');
    if (s.offscreen) f('focus-offscreen', ['2.4.7', '2.4.11'], SEVERITY.NEEDS_HUMAN, s, 'Focus lands outside the viewport or hidden: confirm it scrolls into view and is not covered');
  }
  // Tab cycles among some stops while others stay unreachable (a full wrap is normal), and not inside a dialog (the dialog check covers those).
  // When the cycle goes through the browser, focus escaped: not a trap, but the unreached stops are for a person to confirm.
  const end = stops.find((s) => s.loop || s.wrap);
  const distinct = new Set(stops.filter((s) => s.el && s.id !== undefined).map((s) => s.id)).size;
  if (end && !end.inDialog && distinct < end.reachable) {
    const missed = end.reachable - distinct;
    const isChrome = (s) => s.el === 'body/browser-chrome';
    // only the cycle counts: a loop's stops from where it began; a wrap always went through the browser
    const throughBrowser = end.wrap || stops.slice(Math.max(0, stops.findIndex((s) => s.id === end.id))).some(isChrome);
    if (throughBrowser) {
      f('tab-unreachable', ['2.1.1'], SEVERITY.NEEDS_HUMAN, 'page', `Tab reaches ${distinct} stops and wraps through the browser, but ${missed} focusable element${missed === 1 ? ' was' : 's were'} never reached: confirm they can be reached by keyboard`);
    } else {
      f('keyboard-trap', ['2.1.2'], severityFor(['2.1.2'], ctx.target), end, `Tab cycles through ${distinct} stops and never reaches the other ${missed}`);
    }
  }
  // DOM order vs visual order
  const jumps = visualOrderJumps(stops);
  if (jumps.length) f('dom-visual-order', ['1.3.2', '2.4.3'], SEVERITY.NEEDS_HUMAN, jumps[0].to, `Tab order jumps back up the page ${jumps.length} time(s), first from ${where(jumps[0].from)} to ${where(jumps[0].to)}: DOM order may not match visual order`, 'order');
  out.push(...await checkCssOrder(page, ctx));
  return out;
}

async function checkCssOrder(page, ctx) {
  const hits = await page.evaluate((ov) => {
    const res = [];
    for (const e of document.querySelectorAll('body *')) {
      if (e.closest(ov)) continue;
      const s = getComputedStyle(e);
      const reversed = /reverse/.test(s.flexDirection) && s.display.includes('flex');
      const ordered = e.parentElement && /flex|grid/.test(getComputedStyle(e.parentElement).display) && s.order !== '0';
      if ((reversed && e.querySelector('a[href],button,input,select,textarea,[tabindex]')) || (ordered && e.matches('a[href],button,input,select,textarea,[tabindex]'))) res.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (reversed ? ' (flex reverse)' : ` (order:${s.order})`));
      if (res.length >= 5) break;
    }
    return res;
  }, DEV_OVERLAY_SELECTOR);
  const number = idNumbering();
  return hits.map((t, i) => makeFinding(ctx, { source: SOURCE.ORDER, rule: 'css-reorders-focusables', wcag: ['1.3.2', '2.4.3'], severity: SEVERITY.NEEDS_HUMAN, target: t, idTarget: number('order', t, i), message: 'CSS changes the visual order of focusable content: check reading and tab order still match' }));
}

export async function checkLabels(page, ctx) {
  await ensureVis(page);
  const hits = await page.evaluate((ov) => {
    const vis = window.__a11yVis;
    const out = [];
    for (const e of document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]),select,textarea')) {
      if (!vis(e) || e.closest(ov)) continue;
      const lb = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
      const lbText = lb.map((id) => document.getElementById(id)?.textContent || '').join(' ').trim();
      const labels = [...(e.labels || [])].map((l) => l.textContent).join(' ').trim();
      const named = (e.getAttribute('aria-label') || '').trim() || lbText || labels || (e.getAttribute('title') || '').trim();
      const id = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.name ? `[name=${e.name}]` : '');
      const brokenLabelledby = lb.some((i) => !document.getElementById(i));
      if (!named) out.push({ id, kind: e.getAttribute('placeholder') ? 'placeholder-only' : 'none', brokenLabelledby });
    }
    const orphans = [...document.querySelectorAll('label[for]')].filter((l) => !l.closest(ov) && !document.getElementById(l.getAttribute('for'))).map((l) => 'label[for=' + l.getAttribute('for') + ']');
    return { out, orphans };
  }, DEV_OVERLAY_SELECTOR);
  const f = [];
  const number = idNumbering();
  for (const [i, h] of hits.out.entries()) {
    if (h.kind === 'placeholder-only') f.push(makeFinding(ctx, { source: SOURCE.LABEL, rule: 'placeholder-only-label', wcag: [], severity: severityFor([], ctx.target), target: h.id, idTarget: number('placeholder', h.id, i), message: 'Field is named only by its placeholder, which disappears when typing' }));
    else f.push(makeFinding(ctx, { source: SOURCE.LABEL, rule: 'input-no-name', wcag: ['1.3.1', '4.1.2'], severity: severityFor(['1.3.1', '4.1.2'], ctx.target), target: h.id, idTarget: number('name', h.id, i), message: h.brokenLabelledby ? 'Field has no accessible name: aria-labelledby points to an id that does not exist' : 'Field has no accessible name' }));
  }
  for (const [i, o] of hits.orphans.entries()) f.push(makeFinding(ctx, { source: SOURCE.LABEL, rule: 'orphan-label', wcag: [], severity: severityFor([], ctx.target), target: o, idTarget: number('orphan', o, i), message: 'Label points to a field id that does not exist' }));
  return f;
}

export async function checkContrastNonText(page, ctx) {
  const rows = await nonTextContrast(page);
  const out = [];
  const number = idNumbering();
  for (const [i, r] of rows.entries()) {
    const target = shown(r), idTarget = number(r.ratio === null ? 'unknown' : 'low', where(r), i);
    if (r.ratio === null) out.push(makeFinding(ctx, { source: SOURCE.CONTRAST, rule: 'non-text-contrast-unknown', wcag: ['1.4.11'], severity: SEVERITY.NEEDS_HUMAN, target, idTarget, message: 'No border or ring found to measure (fill-only control or unknown): check the control against its background by hand' }));
    else if (r.fail) out.push(makeFinding(ctx, { source: SOURCE.CONTRAST, rule: 'non-text-contrast', wcag: ['1.4.11'], severity: SEVERITY.NEEDS_HUMAN, target, idTarget, message: `Control edge contrast ${r.ratio}:1 against its background (needs 3:1), from rendered colours: a heuristic, confirm by hand` }));
  }
  return out;
}

export async function checkReflow(page, ctx) {
  const vp = page.viewportSize();
  const r = await reflow(page, vp);
  return r.hscroll ? [makeFinding(ctx, { source: SOURCE.REFLOW, rule: 'horizontal-scroll-320', wcag: ['1.4.10'], severity: severityFor(['1.4.10'], ctx.target), target: r.over[0] ?? 'page', message: `Page scrolls sideways at 320px (content ${r.scrollW}px wide)${r.over.length ? `; first overflow: ${r.over.join(', ')}` : ''}` })] : [];
}

export async function checkZoom(page, ctx) {
  const vp = page.viewportSize();
  const r = await zoom200(page, vp);
  const out = [];
  if (r.hscroll) out.push(makeFinding(ctx, { source: SOURCE.ZOOM, rule: 'horizontal-scroll-zoom200', wcag: ['1.4.4', '1.4.10'], severity: severityFor(['1.4.4', '1.4.10'], ctx.target), target: 'page', message: `Page scrolls sideways at 200% zoom (content ${r.scrollW}px, viewport ${r.clientW}px)` }));
  for (const c of r.clipped) out.push(makeFinding(ctx, { source: SOURCE.ZOOM, rule: 'clipped-text-zoom200', wcag: ['1.4.4'], severity: SEVERITY.NEEDS_HUMAN, target: c, message: 'Text looks clipped at 200% zoom: confirm nothing is lost' }));
  return out;
}

export async function checkSpacing(page, ctx) {
  const r = await textSpacing(page);
  return r.newlyClipped.map((c) => makeFinding(ctx, { source: SOURCE.SPACING, rule: 'text-spacing-clipped', wcag: ['1.4.12'], severity: SEVERITY.NEEDS_HUMAN, target: c, message: 'Text looks clipped once WCAG 1.4.12 text spacing is applied (a heuristic: confirm by hand)' }));
}

const DIALOG_POLL_MS = 50; // how often the dialog state is read
const DIALOG_STEADY_MS = 500; // a reading must hold this long to count as the dialog's state
const DIALOG_MAX_MS = 2000; // how long a dialog is given to settle once it has been seen open, and to close and hand focus back after Esc
const DIALOG_HARD_CAP_MS = 4000; // absolute bound from the start, so a late-opening dialog still gets its steady window

/**
 * Read `read()` every DIALOG_POLL_MS until the reading has not changed for DIALOG_STEADY_MS.
 * An app may move focus in late (after an open transition) or pull it out again, so one read is a coin flip.
 * The DIALOG_MAX_MS budget starts when the dialog is first seen open (or at the start if it never is), with DIALOG_HARD_CAP_MS from the start as the bound.
 * If the reading is still changing when the budget ends, `unsettled` is true and `state` is the last reading.
 * A steady reading that is not `conclusive` is not returned early: the reading is watched until the budget ends, and returned then if it is still steady.
 * A reading that would be a problem is not conclusive: an app may take focus, close or hand focus back late.
 * The steady window starts after the first read, so one slow read is not 500 ms of holding still.
 * `fromEsc` (the read after Esc): the budget is DIALOG_MAX_MS from the start, whatever opens later.
 * `closedAfterMs`: the dialog was seen open and then closed, this long after it was first seen open.
 * `closedHeld`: at some point the dialog read as closed for DIALOG_STEADY_MS.
 * A failed read is rethrown with a message naming the cause (first line), and saying so when it is a navigation.
 * @returns {Promise<{ state: any, unsettled: boolean, elapsedMs: number, closedAfterMs: number | null, closedHeld: boolean }>}
 */
async function steadyState(page, read, { conclusive = () => true, fromEsc = false } = {}) {
  const readOrThrow = () => read().catch((cause) => {
    const why = String(cause?.message ?? cause).split('\n')[0].replace(PW_PREFIX, '');
    // After a navigation the read fails with a destroyed context, or runs in the new page, where the kit's helper is missing.
    const lead = /context was destroyed|because of a navigation|__a11yVis/.test(why) ? 'the page navigated during the dialog check' : 'the dialog check could not read the page';
    throw new Error(`${lead}: ${why}`, { cause });
  });
  const key = (r) => JSON.stringify(r); // `read` here is the state only: the descriptors (`seen`) are read once, after it is steady
  const t0 = Date.now();
  let last = await readOrThrow();
  let changedAt = Date.now();
  let openedAt = last.open ? t0 : null;
  let closedSince = last.open ? null : changedAt;
  let closedHeld = false;
  for (;;) {
    const now = Date.now();
    closedHeld ||= closedSince !== null && now - closedSince >= DIALOG_STEADY_MS;
    const steady = now - changedAt >= DIALOG_STEADY_MS;
    const spent = fromEsc ? now - t0 >= DIALOG_MAX_MS : now - t0 >= DIALOG_HARD_CAP_MS || now - (openedAt ?? t0) >= DIALOG_MAX_MS;
    const result = (unsettled) => ({ state: last, unsettled, elapsedMs: now - t0, closedAfterMs: openedAt !== null && !last.open ? changedAt - openedAt : null, closedHeld });
    if (steady && (spent || conclusive(last, { closedHeld }))) return result(false);
    if (spent) return result(true);
    await page.waitForTimeout(DIALOG_POLL_MS);
    const cur = await readOrThrow();
    if (key(cur) !== key(last)) { last = cur; changedAt = Date.now(); }
    if (cur.open) { openedAt ??= Date.now(); closedSince = null; }
    else closedSince ??= Date.now();
  }
}


/**
 * Dialog check: focus is inside, Esc closes it, focus returns to the opener.
 * Presses Esc, then re-opens the dialog by clicking `opener` again so later steps still find it open.
 */
export async function checkDialog(page, ctx, options = {}) {
  try { return await dialogCheck(page, ctx, options); } finally { await endFocusLog(page); } // the focus log stops with the check (and `runChecks` stops it too, for a scan that runs no dialog check): a later one must not read this one's Tab walk or Esc
}

/** `beforeDescribe`: a test hook, awaited before each describing read, so focus can be moved exactly in the gap after the steady read. */
async function dialogCheck(page, ctx, { opener, beforeDescribe } = {}) {
  await ensureVis(page);
  const f = (rule, wcag, severity, message, target = 'dialog', idTarget) => makeFinding(ctx, { source: SOURCE.DIALOG, rule, wcag, severity, target, message, idTarget });
  // `describe`: also say what was read (one extra read after the state is steady, not on every poll).
  const read = async (describe) => { if (describe && beforeDescribe) await beforeDescribe(); return evaluateWithDescribe(page, ([sel, ov, withSeen], describeEl) => {
    const vis = window.__a11yVis;
    const all = [...document.querySelectorAll(sel)].filter((e) => vis(e) && !e.closest(ov));
    const d = all[0];
    const a = document.activeElement;
    const inner = a?.shadowRoot?.activeElement;
    return {
      open: !!d, focusInside: !!d && d.contains(a),
      ...(withSeen ? { seen: { dialog: d ? describeEl(d) : null, focus: describeEl(a) + (inner ? ` (inside it: ${describeEl(inner)})` : ''), others: all.slice(1, 4).map((e) => describeEl(e, true)), count: all.length } } : {}),
    };
  }, [DIALOG_SEL, DEV_OVERLAY_SELECTOR, !!describe]); };
  const state = () => read(false);
  // What the kit saw, for the message. The count and the OTHER dialogs come first: summary.md clips a message at 300 characters, and they are the clue that is hardest to guess.
  // The focus history comes last (it is the clip's first loss); it is read once, when a finding needs it.
  let history = '';
  // A handle to the dialog checked, so the history can tell it from another one. Taken at the first history read or, at the latest, just before Esc (while the dialog is still visible: after it closes it can no longer be found),
  // whichever comes first; disposed at the end. A failed read (a navigation) leaves it null: the history is then empty, and the next read of the page names the navigation.
  let checkedDialog = null;
  const takeDialog = async () => { checkedDialog ??= await page.evaluateHandle(([sel, ov]) => [...document.querySelectorAll(sel)].find((e) => window.__a11yVis(e) && !e.closest(ov)) ?? null, [DIALOG_SEL, DEV_OVERLAY_SELECTOR]).catch(() => null); };
  const readHistory = async () => {
    await takeDialog();
    const h = focusHistory(await readFocusLog(page, checkedDialog)); history = h ? `; ${h}` : '';
  };
  // `lead`: the sentence the description is appended to. The checked dialog, where focus is and the count come first, shortened (never dropped) so they fit SUMMARY_MESSAGE_MAX;
  // the OTHER dialogs only while the whole message still fits, then "+N more" (also when none fits). The focus history goes last, so a clip drops it first.
  const clipTo = (t, n) => (t.length > n ? `${t.slice(0, Math.max(0, n - 1))}…` : t);
  const seenText = (s, lead) => {
    if (!s) return '';
    if (s.moved) return ' (focus moved after the check)'; // never print a description that contradicts the verdict
    const countPart = s.count > 1 ? `; ${s.count} visible dialogs` : '';
    const worstTail = s.count > 1 ? `; others: +${s.count - 1} more` : '';
    let dialog = s.dialog, focus = s.focus;
    const room = SUMMARY_MESSAGE_MAX - (lead.length + ' ('.length + ')'.length) - ((dialog ? 'checked: '.length + '; '.length : 0) + 'focus on: '.length + countPart.length + worstTail.length);
    if (dialog && dialog.length + focus.length > room) {
      const half = Math.floor(room / 2);
      if (focus.length <= half) dialog = clipTo(dialog, room - focus.length);
      else if (dialog.length <= half) focus = clipTo(focus, room - dialog.length);
      else { dialog = clipTo(dialog, half); focus = clipTo(focus, room - half); }
    } else if (!dialog && focus.length > room) focus = clipTo(focus, room);
    let text = (dialog ? `checked: ${dialog}; ` : '') + `focus on: ${focus}${countPart}`;
    let listed = 0;
    for (const o of s.others) {
      const rest = s.count - 1 - (listed + 1);
      if ((lead + ' (' + text + (listed ? ', ' : '; others: ') + o + (rest > 0 ? `, +${rest} more` : '') + ')').length > SUMMARY_MESSAGE_MAX) break;
      text += (listed ? ', ' : '; others: ') + o;
      listed++;
    }
    const more = s.count - 1 - listed;
    if (more > 0) text += listed ? `, +${more} more` : `; others: +${more} more`;
    return ` (${text}${history})`;
  };
  // Open without focus inside is a problem, so it is watched for the whole budget; closed (not found, closed by itself) is decided as soon as it is steady.
  let wasInside = false;
  const before = await steadyState(page, async () => { const s = await state(); wasInside ||= s.focusInside; return s; }, { conclusive: (s) => !s.open || s.focusInside });
  if (!before.state.open) {
    if (before.closedAfterMs !== null) return [f('dialog-closed-itself', ['4.1.2'], SEVERITY.NEEDS_HUMAN, `Dialog was open, then closed by itself ${before.closedAfterMs} ms later with no key pressed${wasInside ? '' : ', and focus was never seen inside it'}: confirm by hand that this is intended`)];
    return [f('dialog-not-found', ['4.1.2'], SEVERITY.NEEDS_HUMAN, 'Step says a dialog is open but no visible dialog element (role=dialog, dialog[open], aria-modal) was found')];
  }
  const out = [];
  try {
  if (!(!before.unsettled && before.state.focusInside)) await readHistory();
  // The describing read comes after the steady one; if focus moved in between, say so instead of describing a state the verdict does not match.
  const seen = !before.unsettled && before.state.focusInside ? null : await (async () => {
    const r = await read(true);
    return before.unsettled ? r.seen : { ...r.seen, moved: !r.open || r.focusInside };
  })();
  const unsettledLead = `Dialog focus had not settled after ${(before.elapsedMs / 1000).toFixed(1)} s: confirm by hand where focus is`;
  const insideLead = 'Dialog is open but keyboard focus is outside it';
  if (before.unsettled) out.push(f('dialog-focus-unsettled', ['2.4.3'], SEVERITY.NEEDS_HUMAN, unsettledLead + seenText(seen, unsettledLead)));
  else if (!before.state.focusInside) out.push(f('dialog-focus-not-inside', ['2.4.3'], severityFor(['2.4.3'], ctx.target), insideLead + seenText(seen, insideLead)));
  await takeDialog();
  await markFocusLog(page, 'the dialog check (Esc)');
  await page.keyboard.press('Escape');
  // One call, which never waits: no match with focus (also when the opener was removed or hidden on close) is "not focused"; focus on one of several matches does not say it is the opener ('many').
  const openerFocused = async () => !!opener && await opener.evaluateAll((els) => els.includes(document.activeElement) && (els.length > 1 ? 'many' : true));
  const whereFocusWent = async ({ notReturned = true } = {}) => { // as `seen` above: the opener having focus now contradicts a "not returned" verdict, so say that instead
    const r = await read(true);
    if (r.open) return ' (dialog open again after the check)';
    if (notReturned && await openerFocused() === true) return ' (focus moved after the check)';
    await readHistory();
    return ` (focus on: ${r.seen.focus}${history})`;
  };
  // Closed, with focus on the opener, counts once steady; "does not close" and "not returned" are only said after the whole budget. Closing and returning focus share the one budget from Esc.
  // The opener is read first: a navigation between the two reads then fails the second one.
  const settled = await steadyState(page, async () => { const openerHasFocus = await openerFocused(); return { ...(await state()), openerFocused: openerHasFocus }; },
    { fromEsc: true, conclusive: (s, { closedHeld }) => (!s.open || closedHeld) && (!opener || s.openerFocused === true) });
  const after = settled.state;
  if (after.open && !settled.closedHeld) { // a dialog that stayed closed and then opened again did close on Esc
    out.push(f('dialog-esc-does-not-close', [], severityFor([], ctx.target), 'Esc does not close the dialog (a visible close control must exist: confirm by hand)'));
    return out;
  }
  const unknown = (why) => out.push(f('dialog-focus-return-unknown', ['2.4.3'], SEVERITY.NEEDS_HUMAN, why));
  if (!opener) unknown('Dialog was not opened by a click step, so where focus should return is unknown');
  else if (after.openerFocused === 'many') unknown('The control that opened the dialog matches several elements after Esc, so which one focus should return to is unknown: confirm by hand');
  else if (settled.unsettled) {
    const lead = `The dialog or focus had not settled ${(settled.elapsedMs / 1000).toFixed(1)} s after Esc: confirm by hand that focus returns to the control that opened the dialog`;
    // Its own id: the same rule may already be reported for this dialog, before Esc.
    out.push(f('dialog-focus-unsettled', ['2.4.3'], SEVERITY.NEEDS_HUMAN, `${lead}${await whereFocusWent({ notReturned: false })}`, 'dialog', 'dialog after Esc'));
  } else if (!after.openerFocused) out.push(f('dialog-focus-not-returned', ['2.4.3'], severityFor(['2.4.3'], ctx.target), `After Esc, focus did not return to the control that opened the dialog${await whereFocusWent()}`));
  // An open dialog is what the re-open is for, and it may cover the opener (the click would wait for its whole timeout).
  if (opener && !after.open) { await opener.click().catch(() => {}); await steadyState(page, state); }
  return out;
  } finally { await checkedDialog?.dispose().catch(() => {}); }
}

// ---------- all checks at one checkpoint ----------

export { GATE_CHECKS, CHECK_NAMES }; // defined in check-names.mjs (no imports), so the gate's text can read them without loading axe

/**
 * Which widths run the width-sensitive checks: reflow at 320 if present, else the narrowest
 * width up to 400; zoom 200% and text spacing at the widest width, if it is at least 1280.
 */
export function planChecks(widths) {
  const sorted = [...widths].sort((a, b) => a - b);
  const reflowAt = sorted.includes(320) ? 320 : sorted[0] <= 400 ? sorted[0] : null;
  const widest = sorted[sorted.length - 1];
  return { reflowAt, zoomAt: widest >= 1280 ? widest : null };
}

/**
 * 2.2.2: finite animations still running when `settle` gave up at its 5 s bound, or that finished and started again (same path + name) within it (a carousel or ticker that restarts one every
 * few seconds, even with a gap between) are moving content that starts by itself and lasts past 5 s. One needs-human finding per element path and animation name, the
 * message naming the animation. The target is the selector path (`path`, see `settle`): identical siblings share `parent > tag`, so a rotation is one finding
 * whichever badge is mid-animation, while siblings running another animation are their own findings (the finding id includes the name). A pseudo-element animation targets its host element. Endless animations never reach here (spinners are not flagged).
 * @param {{ target: string, path: string, name: string, duration: number }[]} running
 */
export function checkMotion(running, ctx) {
  const first = new Map();
  for (const r of running) if (!first.has(`${r.path}\n${r.name}`)) first.set(`${r.path}\n${r.name}`, r);
  return [...first.values()].map((r) => makeFinding(ctx, { source: SOURCE.MOTION, rule: 'still-moving', wcag: ['2.2.2'], severity: SEVERITY.NEEDS_HUMAN, target: r.path, idTarget: `${r.path} (${r.name})`, message: `Still moving after 5 s (${r.name}, ${r.duration} ms): if it starts by itself and runs past 5 s beside other content, it needs a pause, stop or hide control (2.2.2)` }));
}

/**
 * Run the checks that apply at this width, in this order: dialog first (it presses Esc and re-opens, so it must run
 * before anything else looks at the page), then the rest. `only` (array of CHECK_NAMES) limits what runs. `plan` (from
 * planChecks over the widths of the flow) says where reflow and zoom/spacing run; without it the plan is made from
 * this one width. First the page is scrolled through and back, so that content shown only on scroll is scanned (reveal.mjs; not with `dialog`). `moving` is what the settle left animating at a scan (see `checkMotion`). Focus and scroll are restored afterwards, the focus not when the scroll opened a dialog. Returns { findings, ran, skipped, html, notes, warnings } (notes: what the scroll left out, see scroll-notes.mjs; warnings: one line when a dev overlay is open at this checkpoint, one when rendered-html could not line up the shadow hosts).
 */
export async function runChecks(page, ctx, { dialog = false, opener, maxTabs = 70, plan, only, moving = [] } = {}) {
  const width = ctx.width ?? page.viewportSize()?.width;
  const { reflowAt, zoomAt } = plan ?? planChecks([width]);
  const want = (name) => !only || only.includes(name);
  const ran = [], skipped = [], findings = [];
  const overlays = new Set();
  const warnings = [];
  let html, scroll = { notes: [], opened: false };
  // A check that crashes says which one, so a kit check is not mistaken for the page step: `check axe: <reason>`.
  const run = async (name, fn) => {
    try { findings.push(...await fn()); } catch (e) { throw new Error(`check ${name}: ${String(e?.message ?? e).replace(PW_PREFIX, '')}`, { cause: e }); }
    ran.push(name);
  };
  // Read the URL now: the page is already settled (the stepper does it), so a redirect has landed. The requested one is kept only when it differs.
  const finalUrl = ctx.url ?? stripOrigin(page.url());
  const { requestedUrl, ...rest } = ctx;
  const c = { ...rest, width, url: finalUrl };
  const before = await saveFocus(page);
  try {
    // before every check, so all of them, in the gate and in the walk, see the same content
    scroll = await revealByScrolling(page, { dialog }).catch((e) => { throw new Error(`scroll before the scan: ${String(e?.message ?? e).replace(PW_PREFIX, '')}`, { cause: e }); });
    await removeMarkers(page); // an element that was off the page when a tab walk cleaned up still has its marker: no target may name it
    await ensureVis(page);
    if (dialog && want('dialog')) await run('dialog', () => checkDialog(page, c, { opener }));
    if (want('axe')) await run('axe', () => checkAxe(page, c));
    if (want('rendered-html')) {
      const read = await pageForHtmlCheck(page); // like page.content(), minus the dev overlays (Nuxt's is in the light DOM), and where the shadow hosts are
      html = read.html;
      await run('rendered-html', () => checkRenderedHtml(html, c, read.shadow, warnings));
    }
    if (want('structure')) await run('structure', () => checkStructure(page, c));
    if (want('keyboard')) await run('keyboard', () => checkKeyboard(page, c, { maxTabs }));
    if (want('labels')) await run('labels', () => checkLabels(page, c));
    if (want('contrast')) await run('contrast', () => checkContrastNonText(page, c));
    if (want('reflow')) { if (width === reflowAt) await run('reflow', () => checkReflow(page, c)); else skipped.push('reflow (runs at 320px, or the narrowest width up to 400px)'); }
    if (want('zoom') || want('spacing')) {
      if (width === zoomAt) { if (want('zoom')) await run('zoom', () => checkZoom(page, c)); if (want('spacing')) await run('spacing', () => checkSpacing(page, c)); }
      else skipped.push('zoom 200% and text spacing (run at the widest width, from 1280px)');
    }
    if (want('motion')) await run('motion', async () => checkMotion(moving, c));
    (await overlaysWithOpenDialog(page)).forEach((sel) => overlays.add(sel));
  } finally { await endFocusLog(page); await restoreFocus(page, scroll.opened ? { scroll: before.scroll } : before); } // a click's focus log ends with the scan, dialog check or not: a later scan must not read this one's Tab walk
  const warning = overlayWarning(c.checkpoint, [...overlays]);
  const requested = requestedUrl && requestedUrl !== finalUrl ? requestedUrl : undefined;
  return { findings: requested ? findings.map((f) => ({ ...f, requestedUrl: requested })) : findings, ran, skipped, html, notes: scroll.notes.map((n) => ({ ...n, checkpoint: c.checkpoint, width })), warnings: warning ? [warning, ...warnings] : warnings };
}

async function saveFocus(page) {
  const handle = await page.evaluateHandle(() => document.activeElement).catch(() => null);
  const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY })).catch(() => ({ x: 0, y: 0 }));
  return { handle, scroll };
}

async function restoreFocus(page, { handle, scroll }) {
  if (handle) await handle.evaluate((el) => { if (el && el.isConnected && el !== document.body) el.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); }).catch(() => {});
  await page.evaluate(({ x, y }) => window.scrollTo(x, y), scroll).catch(() => {});
}
