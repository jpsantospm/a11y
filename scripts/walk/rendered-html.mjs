// html-validate on the rendered DOM of a scan (page.content()): its a11y preset plus heading-level.
import { SOURCE, SEVERITY, severityFor, makeFinding, withoutGenerated } from '../findings.mjs';
import { htmlValidateVerdict, htmlValidateCriteria, H32_RULE } from '../html-validate-verdict.mjs';
import { wcagFor } from '../wcag-by-rule.mjs';
import { stableSelector } from './checks.mjs';

// html-validate's own `html-validate:a11y` preset (https://html-validate.org/usage/presets.html; it holds the Accessibility
// rules plus no-dup-id, no-redundant-role and unique-landmark), and heading-level from the Document preset as a warning.
// Rules that are not about accessibility are off: the rendered DOM of an app is not the place for them.
// Severity does not come from this config: every error goes through severityFor with the rule's criteria from scripts/wcag-by-rule.mjs.
// `heading-level` is switched on (it is in the Document preset, not this one); the rest of the rules are the preset's own.
// One problem, one finding: a rule axe already checks on the same rendered page is off here (AXE_COVERED), so it is reported once, by axe.
// Each entry: html-validate rule → the axe rule (run with the walk's AXE_TAGS) that checks the same thing on the DOM. Only exact overlaps are listed:
// html-validate's `aria-label-misuse` (axe's `aria-prohibited-attr` may only ask a human), `text-content` and `wcag/h30` (name rules that differ at the edges),
// `dialog-name` (axe's `aria-dialog-name` is not in the walk's tags), `heading-level`, `empty-heading` and `unique-landmark` (axe's are best practices, not run) stay on.
export const AXE_COVERED = Object.freeze({
  'area-alt': { axe: 'area-alt', reason: 'same check: an <area> with href needs a text alternative' },
  'aria-allowed-attr': { axe: 'aria-allowed-attr', reason: 'same check: ARIA attributes allowed for the element\'s role' },
  'aria-hidden-body': { axe: 'aria-hidden-body', reason: 'same check: aria-hidden on <body>' },
  'empty-title': { axe: 'document-title', reason: 'same check: the page has a non-empty <title>' },
  'hidden-focusable': { axe: 'aria-hidden-focus', reason: 'same check: no focusable element inside aria-hidden content' },
  'meta-refresh': { axe: 'meta-refresh', reason: 'same check: no timed <meta http-equiv="refresh">' },
  'no-abstract-role': { axe: 'aria-roles', reason: 'same check: role values must be valid, non-abstract roles' },
  'valid-autocomplete': { axe: 'autocomplete-valid', reason: 'same check: autocomplete tokens must be valid for the input' },
  'wcag/h36': { axe: 'input-image-alt', reason: 'same check: <input type="image"> needs alt text' },
  'wcag/h37': { axe: 'image-alt', reason: 'same check: <img> needs alt text' },
});

export const RENDERED_CONFIG = {
  root: true,
  extends: ['html-validate:a11y'],
  rules: { 'heading-level': 'warn', 'no-implicit-button-type': 'off', 'deprecated-rule': 'off', ...Object.fromEntries(Object.keys(AXE_COVERED).map((r) => [r, 'off'])) },
};

let validator;
async function getValidator() {
  if (!validator) {
    const { HtmlValidate } = await import('html-validate');
    validator = new HtmlValidate(RENDERED_CONFIG);
  }
  return validator;
}

/** The rule of the one needs-human finding that stands for everything html-validate found inside `<noscript>`. */
export const NOSCRIPT_RULE = 'noscript-content';

/** Does an html-validate selector have a `noscript` element step (`html > body > noscript:nth-child(7) > a`)? A class such as `.noscript-note` does not. Only for baseline entries, which keep selectors and no source position. */
export const hasNoscriptStep = (/** @type {string | null | undefined} */ selector) => !!selector && selector.split(' > ').some((step) => /^noscript(?![\w-])/.test(step));

const NOSCRIPT_EXAMPLES = 3;

/** Roles of a field a person can change; a <form> holding none has nothing whose change could alter the context (3.2.2). */
const FIELD_ROLES = new Set(['textbox', 'combobox', 'searchbox', 'listbox', 'slider', 'spinbutton', 'checkbox', 'radio', 'switch']);
/** Could this element be a field a person changes? A custom element counts only when it is a shadow host (`hosts`: it hosts an open shadow root or is form-associated; the shadow root is not in the serialised HTML). */
const isUserField = (/** @type {any} */ el, /** @type {Set<any> | null} */ hosts) => {
  const attr = (/** @type {string} */ name) => el.getAttribute(name)?.value?.toString().toLowerCase();
  if (el.is('input')) return attr('type') !== 'hidden';
  if (el.is('select') || el.is('textarea') || (hosts ? hosts.has(el) : String(el.tagName).includes('-'))) return true; // no hosts (null): the page could not be lined up, so any custom element may be a field
  if (FIELD_ROLES.has(attr('role') ?? '')) return true; // a field role always counts
  return el.hasAttribute('contenteditable') && attr('contenteditable') !== 'false'; // a bare `contenteditable` has a null value
};

const FORM_CONTROLS = new Set(['button', 'input', 'select', 'textarea']);
/** Can this element take keyboard focus? `tabindex` decides when it is a number (-1 is not focusable here); otherwise a native focusable that is not disabled, or contenteditable. @param {any} el */
function isFocusable(el) {
  const val = (/** @type {string} */ name) => el.getAttribute(name)?.value?.toString().toLowerCase();
  if (FORM_CONTROLS.has(el.tagName) && el.hasAttribute('disabled')) return false;
  if (el.is('input') && val('type') === 'hidden') return false;
  const tabindex = Number.parseInt(val('tabindex') ?? '', 10);
  if (!Number.isNaN(tabindex)) return tabindex >= 0;
  if (el.hasAttribute('contenteditable') && val('contenteditable') !== 'false') return true;
  if (FORM_CONTROLS.has(el.tagName) || el.is('summary') || el.is('iframe')) return true;
  if ((el.is('a') || el.is('area')) && el.hasAttribute('href')) return true;
  return (el.is('audio') || el.is('video')) && el.hasAttribute('controls');
}

/** The outermost `aria-hidden="true"` element at or above `el`, or undefined. @param {any} el */
function ariaHiddenRoot(el) {
  let root;
  for (let cur = el; cur && !cur.isRootElement?.(); cur = cur.parent) if (cur.getAttribute?.('aria-hidden')?.value === 'true') root = cur;
  return root;
}

/** Is the element inside an `aria-hidden="true"` subtree that holds nothing focusable? Then assistive tech never meets it and nobody can reach it by keyboard. A shadow host may hold a focusable element in its shadow root (`hosts`, as in `isUserField`; null: any custom element). @param {any} el @param {Set<any> | null} hosts */
export const inInertHidden = (el, hosts) => { const root = ariaHiddenRoot(el); return !!root && ![root, ...root.querySelectorAll('*')].some((e) => isFocusable(e) || (hosts ? hosts.has(e) : String(e.tagName).includes('-'))); };

/**
 * The element a message is about: the one with the last start offset at or before the message's (an attribute or the tag itself lies between its element's start and the next one's), and only when its
 * selector is the message's, so a message about text or anything else is never pinned on a neighbour.
 * @param {{ node: any, offset: number }[]} all @param {{ offset?: number, selector?: string | null }} m
 */
function elementAt(all, m) {
  if (m.offset === undefined) return undefined;
  let best;
  for (const e of all) if (e.offset <= m.offset && (!best || e.offset > best.offset)) best = e;
  return best && (!m.selector || best.node.generateSelector() === m.selector) ? best.node : undefined;
}

/** The rules (all on in the rendered-HTML check) about the hidden element's own markup: inside inert `aria-hidden` content they cannot reach a person, so a hit is lowered and annotated. Any other rule, such as one that relates the element to markup elsewhere (`multiple-labeled-controls`, `no-dup-id`) or is about `aria-hidden` itself (`aria-hidden-html`), keeps its severity. */
export const HIDDEN_CONTENT_RULES = Object.freeze(new Set(['text-content', 'heading-level', 'empty-heading', 'unique-landmark', 'aria-label-misuse', 'dialog-name', 'wcag/h63', 'wcag/h67', 'wcag/h71']));
const HIDDEN_NOTE = ' (inside aria-hidden content: hidden from assistive tech; often library markup)';

/**
 * The elements of the page that host a shadow root, found among html-validate's elements by their document-order index. The page counts elements the way the serialisation lists them,
 * so html-validate's elements are sorted by start offset (it reports each when it closes) and those inside `<noscript>` are left out (the page holds them as text). The page's count and each
 * host's tag must agree with that (an `<iframe>` or `<noembed>` whose fallback holds markup breaks it), or the indexes are not about these elements: it returns null and the caller falls back to any custom element.
 * @param {{ node: any, offset: number }[]} all @param {[number, number][]} noscripts
 * @param {{ elements: number, hosts: { index: number, tag: string }[] }} shadow
 * @returns {Set<any> | null}
 */
function shadowHostNodes(all, noscripts, shadow) {
  const ordered = all.filter(({ offset }) => !noscripts.some(([from, to]) => offset > from && offset < to)).sort((a, b) => a.offset - b.offset);
  const lined = ordered.length === shadow.elements && shadow.hosts.every((h) => String(ordered[h.index]?.node.tagName).toLowerCase() === h.tag);
  if (!lined) return null;
  return new Set(shadow.hosts.map((h) => ordered[h.index].node));
}

/**
 * Findings for one HTML string. `ctx` = { flow, checkpoint, width, evidence, url }. Error → severityFor (required when a cited criterion is in the target, else recommended); warning → recommended.
 * `shadow` (from `pageForHtmlCheck`; none for a bare HTML string) says which elements host a shadow root, for the h32 field test.
 * `warnings` gets one `warning:` line when the shadow hosts cannot be lined up with the HTML.
 * @param {string} html @param {any} ctx @param {{ elements: number, hosts: { index: number, tag: string }[] }} [shadow] @param {string[]} [warnings]
 */
export async function checkRenderedHtml(html, ctx, shadow, warnings = []) {
  // html-validate's parser, not a text scan, says what is a <noscript> element: `processElement` runs as each element closes, before any rule reports.
  // The selector of a finding stops at the nearest ancestor with an id (`#nojs > a`), so the element's source offsets (the same basis as a message's `offset`) decide.
  // A <noscript> with no end tag gives no range: what follows it is not known to be inside it, so those findings stay as they are.
  /** @type {[number, number][]} */
  const ranges = [];
  /** @type {{ node: any, offset: number }[]} */
  const all = [];
  const report = await (await getValidator()).validateString(html, { processElement(node) {
    all.push({ node, offset: node.location.offset });
    if (node.is('noscript') && node.endTagLocation) ranges.push([node.location.offset, node.endTagLocation.offset]); } });
  const hosts = shadow ? shadowHostNodes(all, ranges, shadow) : new Set();
  if (!hosts) warnings.push(`warning: the shadow hosts could not be lined up with the rendered HTML at ${ctx.checkpoint}${ctx.width ? ` (${ctx.width}px)` : ''}; the h32 check treats every custom element as a possible field`);
  /** Start offsets of every <form> with no user-operable field: none inside, none elsewhere pointing to it with `form=`. */
  const fieldless = new Set(all.filter(({ node }) => node.is('form')).filter(({ node }) => {
    if (node.querySelectorAll('*').some((/** @type {any} */ el) => isUserField(el, hosts))) return false;
    const id = node.id;
    return !(id && all.some(({ node: el }) => el.getAttribute('form')?.value?.toString() === id && isUserField(el, hosts)));
  }).map(({ offset }) => offset));
  const out = [];
  const seen = new Map();
  const hidden = []; // findings inside <noscript>: the walk runs with JavaScript on, where the browser never renders them
  for (const m of report.results.flatMap((r) => r.messages)) {
    if (!m.ruleId) continue; // parse errors have no rule
    if (m.offset !== undefined && ranges.some(([from, to]) => m.offset >= from && m.offset < to)) { hidden.push(m); continue; }
    if (m.ruleId === H32_RULE && m.offset !== undefined && fieldless.has(m.offset)) continue;
    const target = m.selector ?? `line ${m.line}:${m.column}`;
    const stable = m.selector ? withoutGenerated(stableSelector(m.selector)) : 'document';
    const key = `${m.ruleId}|${stable}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    const wcag = htmlValidateCriteria(m.ruleId, m.context, wcagFor(m.ruleId));
    const verdict = htmlValidateVerdict(m.ruleId);
    let severity = verdict?.severity ?? (m.severity >= 2 ? severityFor(wcag, ctx.target) : SEVERITY.RECOMMENDED);
    let message = verdict?.message ?? m.message;
    const el = severity !== SEVERITY.NEEDS_HUMAN && HIDDEN_CONTENT_RULES.has(m.ruleId) ? elementAt(all, m) : undefined;
    if (el && inInertHidden(el, hosts)) { if (severity === SEVERITY.REQUIRED) severity = SEVERITY.RECOMMENDED; message += HIDDEN_NOTE; }
    out.push(makeFinding({ ...ctx, evidence: ctx.evidence ?? 'browser' }, {
      source: SOURCE.RENDERED_HTML, rule: m.ruleId, wcag,
      severity, target, idTarget: n ? `${stable}#${n}` : stable, message,
    }));
  }
  if (hidden.length) {
    const examples = hidden.slice(0, NOSCRIPT_EXAMPLES).map((m) => `${m.ruleId} on ${m.selector}`).join('; ');
    const more = hidden.length > NOSCRIPT_EXAMPLES ? `; and ${hidden.length - NOSCRIPT_EXAMPLES} more` : '';
    out.push(makeFinding({ ...ctx, evidence: ctx.evidence ?? 'browser' }, {
      source: SOURCE.RENDERED_HTML, rule: NOSCRIPT_RULE, wcag: [], severity: SEVERITY.NEEDS_HUMAN, target: 'noscript',
      message: `This page has content inside <noscript>, which is only shown with JavaScript off; the walk runs with JavaScript on and does not count it. Check the page with JavaScript off. HTML checks that matched it: ${examples}${more}`,
    }));
  }
  return out;
}
