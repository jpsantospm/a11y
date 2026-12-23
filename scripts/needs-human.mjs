// @ts-check
// Needs-human findings for people: one group per rule + axe reason instead of one row per finding. findings.json keeps every finding.
import { SEVERITY } from './findings.mjs';

/** Plain-English label for each `measured.reason`: axe's `messageKey` for an undecided color-contrast (`needs-human.test.mjs` checks it covers every key of the installed axe-core), and the kit's own `live-announcer`. */
/** @type {Readonly<Record<string, string>>} */
export const REASON_LABELS = Object.freeze({
  default: 'contrast could not be measured',
  bgImage: 'text on a background image',
  bgGradient: 'text on a gradient',
  imgNode: 'text over an image element',
  bgOverlap: 'text overlapped by another element',
  complexTextShadows: 'text with complex shadows',
  fgAlpha: 'semi-transparent text',
  elmPartiallyObscured: 'text partly covered by another element',
  elmPartiallyObscuring: 'text partly covering other elements',
  outsideViewport: 'text outside the viewport',
  equalRatio: 'text the same colour as its background (1:1)',
  shortTextContent: 'text too short to tell if it is text',
  emptyValue: 'empty field: type a value and test again',
  nonBmp: 'only non-text characters',
  pseudoContent: 'text on a pseudo-element',
  colorParse: 'a colour axe could not parse',
  'live-announcer': "UI library's live announcer, not the app: are announcements heard? report upstream if broken",
});

const NAME = 'does it have an accessible name';
const TEXT_ALT = 'does it have a fitting text alternative';
const BTN = 'does it have discernible text';
const LISTS = 'is the list structure valid';
const HEADERS = 'do headers match their data cells';
const MOVED = 'does tab order match the visual order';
const GENERIC_REASON = 'the tool could not decide';

/** What a person must judge, per rule: every axe rule that can report `incomplete` in the installed axe-core (a test checks it) and the kit's own needs-human rules. A rule missing here shows `GENERIC_REASON`. A sub-reason (`REASON_LABELS`) wins over it. */
/** @type {Readonly<Record<string, string>>} */
export const RULE_REASONS = Object.freeze({
  'wcag/h32': 'does changing a field change the context',
  'area-alt': 'does the area have a text alternative',
  'aria-allowed-attr': 'is this ARIA attribute valid here',
  'aria-allowed-role': 'is this role right for the element',
  'aria-braille-equivalent': 'is there a non-braille text equivalent',
  'aria-command-name': NAME, 'aria-dialog-name': NAME, 'aria-input-field-name': NAME, 'aria-meter-name': NAME, 'aria-progressbar-name': NAME,
  'aria-tab-name': NAME, 'aria-toggle-field-name': NAME, 'aria-tooltip-name': NAME, 'aria-treeitem-name': NAME,
  'aria-hidden-focus': 'can focus reach content hidden from screen readers',
  'aria-prohibited-attr': 'is this ARIA attribute allowed here',
  'aria-required-children': 'does it contain the required child roles',
  'aria-roledescription': 'is the custom role description right',
  'aria-text': 'does role=text hold focusable content',
  'aria-valid-attr-value': 'is the ARIA value valid, e.g. the id exists',
  'audio-caption': 'does the audio have a transcript or captions',
  'autocomplete-valid': 'is the autocomplete value right for the field',
  'avoid-inline-spacing': 'can a user stylesheet still change text spacing',
  'button-name': BTN, 'input-button-name': BTN, 'link-name': BTN, 'summary-name': BTN, 'select-name': 'does the select have an accessible name',
  'color-contrast': 'is the text contrast enough',
  'color-contrast-enhanced': 'is the text contrast enough for AAA',
  'css-orientation-lock': 'does the page lock screen orientation',
  'definition-list': LISTS, list: LISTS, listitem: LISTS,
  'empty-heading': 'is the heading really empty',
  'empty-table-header': 'is the table header really empty',
  'form-field-multiple-labels': 'do several labels confuse assistive tech',
  'frame-focusable-content': 'can the keyboard reach the frame content',
  'frame-tested': 'the frame was not scanned: check it',
  'frame-title': 'does the frame have a descriptive title',
  'heading-order': 'are heading levels in a sensible order',
  'hidden-content': 'hidden content was not checked: check it when shown',
  'identical-links-same-purpose': 'do same-named links share a purpose',
  'image-alt': TEXT_ALT, 'input-image-alt': TEXT_ALT, 'object-alt': TEXT_ALT, 'role-img-alt': TEXT_ALT, 'svg-img-alt': TEXT_ALT,
  'label-content-name-mismatch': 'does the name include the visible text',
  label: 'does the field have a usable label',
  'link-in-text-block': 'is the link distinguishable beyond colour',
  'nested-interactive': 'do nested controls work with screen readers',
  'no-autoplay-audio': 'does audio play over 3 s without a control',
  'p-as-heading': 'is this styled paragraph really a heading',
  'scrollable-region-focusable': 'can the keyboard scroll this region',
  'server-side-image-map': 'is the server-side image map also usable by keyboard',
  'skip-link': 'does the skip link target exist and take focus',
  'table-duplicate-name': 'do the table summary and caption repeat',
  'target-size': 'is the target big or spaced enough (24 px)',
  'td-headers-attr': HEADERS, 'th-has-data-cells': HEADERS,
  'video-caption': 'does the video have captions',
  // The kit's own checks.
  'noscript-content': 'is the JavaScript-off content right',
  'still-moving': 'does it have a pause, stop or hide control',
  'dom-visual-order': MOVED, 'css-reorders-focusables': MOVED,
  'non-text-contrast-unknown': 'no border found: check control contrast by hand',
  'non-text-contrast': 'is the control edge contrast at least 3:1',
  'tab-unreachable': 'can the keyboard reach every control',
  'no-focus-indicator': 'is a visible focus indicator shown',
  'focus-offscreen': 'does focus scroll into view, uncovered',
  'clipped-text-zoom200': 'is any text lost at 200% zoom',
  'text-spacing-clipped': 'is any text lost with WCAG text spacing',
  'dialog-not-found': 'is a dialog really open',
  'dialog-closed-itself': 'was the dialog meant to close by itself',
  'dialog-focus-unsettled': 'does focus settle, in the dialog or after Esc',
  'dialog-focus-return-unknown': 'does focus return to the opener on close',
});

const EXAMPLES = 3;
/** Longest example selector shown in the table before it is shortened. */
export const MAX_EXAMPLE = 60;

/** A step with a chain of classes keeps its first class: `.a.b.c:nth-child(1)` → `.a:nth-child(1)`. */
const firstClass = (/** @type {string} */ step) => step.replace(/^((?:[\w-]+)?(?:#[\w-]+)?\.(?:[^.\s>:[#\\]|\\.)+)(?:\.(?:[^.\s>:[#\\]|\\.)+)+/, '$1');

/**
 * A selector for the table only: past `max` characters it keeps the last `>` steps behind `… > `, trimming class chains to their first class when that helps. The element name in quotes stays. Full targets stay in findings.json.
 * @param {string} target
 * @param {number} [max]
 */
export function shortTarget(target, max = MAX_EXAMPLE) {
  return shortTargets([target], max)[0];
}

/** @param {string} target @param {number} max */
function shortOne(target, max) {
  const named = /^([\s\S]*?)( "[^"]*")$/.exec(target);
  const sel = named ? named[1] : target;
  const name = named ? named[2] : '';
  if (sel.length <= max) return target;
  const steps = sel.split(' > ');
  const render = (/** @type {number} */ k, /** @type {boolean} */ trim) => (k < steps.length ? '… > ' : '') + steps.slice(-k).map((x) => (trim ? firstClass(x) : x)).join(' > ');
  for (let k = Math.min(3, steps.length); k >= 1; k--) {
    for (const trim of [false, true]) if (render(k, trim).length <= max) return render(k, trim) + name;
  }
  return render(1, true) + name;
}

/** @param {string} target @param {number} k steps kept @param {boolean} trim */
function shortWith(target, k, trim) {
  const named = /^([\s\S]*?)( "[^"]*")$/.exec(target);
  const sel = named ? named[1] : target;
  const steps = sel.split(' > ');
  if (k >= steps.length) return target;
  return '… > ' + steps.slice(-k).map((x) => (trim ? firstClass(x) : x)).join(' > ') + (named ? named[2] : '');
}

/**
 * Shorten one row's examples together: any that would show the same text take more steps and/or skip the class trim until they differ (the full selector if nothing else does).
 * @param {string[]} targets
 * @param {number} [max]
 */
export function shortTargets(targets, max = MAX_EXAMPLE) {
  const out = targets.map((t) => shortOne(t, max));
  const clash = targets.map((_, i) => i).filter((i) => out.some((o, j) => j !== i && o === out[i]));
  if (!clash.length) return out;
  const longest = Math.max(...clash.map((i) => targets[i].split(' > ').length));
  const tails = (/** @type {number} */ limit) => {
    for (let k = 1; k <= longest; k++) {
      for (const trim of [true, false]) {
        const cand = clash.map((i) => shortWith(targets[i], k, trim));
        const rest = out.filter((_, j) => !clash.includes(j));
        if (cand.some((x) => x.length > limit)) continue;
        if (new Set([...cand, ...rest]).size === cand.length + rest.length) { clash.forEach((i, n) => { out[i] = cand[n]; }); return out; }
      }
    }
    return false;
  };
  if (tails(max)) return out;
  // tails alone cannot tell them apart: keep up to the first step where they differ, elide the middle, keep a tail
  const split = clash.map((i) => (/^([\s\S]*?)( "[^"]*")?$/.exec(targets[i]) ?? [])).map((m) => ({ steps: (m[1] ?? '').split(' > '), name: m[2] ?? '' }));
  // per example: keep steps up to the last point where it still equals another example
  const heads = split.map((s, n) => Math.max(...split.map((o, m) => {
    if (m === n) return 0;
    let d = 0;
    while (d < s.steps.length && d < o.steps.length && s.steps[d] === o.steps[d]) d++;
    return d;
  })));
  for (let k = 1; k <= longest; k++) {
    for (const trim of [true, false]) {
      const fix = (/** @type {string} */ x) => (trim ? firstClass(x) : x);
      // an example too short for head + tail keeps its own tail form (or the full selector)
      const strs = split.map((s, n) => (heads[n] + 1 + k >= s.steps.length ? shortWith(targets[clash[n]], k, trim) : `${s.steps.slice(0, heads[n] + 1).map(fix).join(' > ')} > … > ${s.steps.slice(-k).map(fix).join(' > ')}${s.name}`));
      // …and the full selector when even that collides with another one
      const dup = strs.map((x, n) => heads[n] + 1 + k >= split[n].steps.length && strs.some((y, m) => m !== n && y === x));
      dup.forEach((d, n) => { if (d) strs[n] = targets[clash[n]]; });
      const rest = out.filter((_, j) => !clash.includes(j));
      if (strs.every((x, n) => x.length <= max || heads[n] + 1 + k >= split[n].steps.length) && new Set([...strs, ...rest]).size === strs.length + rest.length) { clash.forEach((i, n) => { out[i] = strs[n]; }); return out; }
    }
  }
  // too long for the limit, but still shorter than the full selector
  if (!tails(Infinity)) clash.forEach((i) => { out[i] = targets[i]; });
  return out;
}

/** @typedef {{ rule: string, reason: string | null, label: string, findings: number, elements: number, examples: string[] }} NeedsHumanGroup */

/**
 * Group needs-human findings by rule, and by `measured.reason` where a finding has one. Largest group first (ties: rule, reason).
 * `elements` counts distinct targets; `examples` are the first three of them.
 * @param {import('./findings.mjs').Finding[]} findings
 * @returns {NeedsHumanGroup[]}
 */
export function groupNeedsHuman(findings) {
  /** @type {Map<string, { rule: string, reason: string | null, findings: number, targets: Set<string> }>} */
  const groups = new Map();
  for (const f of findings) {
    if (f.severity !== SEVERITY.NEEDS_HUMAN) continue;
    const reason = f.measured?.reason ?? null;
    const key = `${f.rule}\0${reason ?? ''}`;
    const g = groups.get(key) ?? { rule: f.rule, reason, findings: 0, targets: new Set() };
    g.findings++;
    g.targets.add(f.target);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map((g) => ({ rule: g.rule, reason: g.reason, label: g.reason === null ? (RULE_REASONS[g.rule] ?? GENERIC_REASON) : (REASON_LABELS[g.reason] ?? g.reason), findings: g.findings, elements: g.targets.size, examples: [...g.targets].slice(0, EXAMPLES) }))
    .sort((a, b) => b.findings - a.findings || a.rule.localeCompare(b.rule) || String(a.reason).localeCompare(String(b.reason)));
}

export const squash = (/** @type {string} */ s) => s.replace(/\s+/g, ' ').trim();
export const clip = (/** @type {string} */ s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Page text made inert for agent-facing Markdown: braces become fullwidth (no `{{AGENT:` marker), backticks `'`, `<` `‹`, whitespace and newlines collapse; empty shows `(empty)`. */
export const plain = (/** @type {string} */ t) => inert(squash(String(t))) || '(empty)';
/** Braces, backticks and `<` made inert, whitespace kept: for text that must stay lines (a snapshot diff). */
export const inert = (/** @type {string} */ t) => String(t).replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/`/g, "'").replace(/</g, '‹');
/** Page text as one capped, single-line code span (`plain` inside backticks). */
export const fenced = (/** @type {string} */ t, max = MAX_FENCED) => `\`${plain(clip(squash(String(t)), max))}\``;
export const MAX_FENCED = 160;

const cell = (/** @type {string} */ s) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const html = (/** @type {string} */ s) => s.replace(/[&<>|\\]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A target as a code span that cannot end its table cell: `plain` leaves no backtick, and a pipe is the one character a cell cannot hold in a code span (backslashes before it confuse the splitter), so such a target goes in `<code>` with entities. */
const code = (/** @type {string} */ target) => {
  const s = plain(clip(squash(target), MAX_FENCED));
  return s.includes('|') ? `<code>${html(s)}</code>` : `\`${s}\``;
};

/**
 * The "Needs a person" section of summary.md: one table row per group; empty when nothing needs a person.
 * @param {import('./findings.mjs').Finding[]} findings
 * @returns {string[]} lines
 */
export function needsHumanSection(findings) {
  const groups = groupNeedsHuman(findings);
  if (!groups.length) return [];
  return [
    '## Needs a person', '',
    'A tool could not decide these. One row per rule and reason, long selectors shortened; every finding is in `findings.json`.', '',
    '| Rule | Reason | Findings | Elements | Examples |', '|---|---|---|---|---|',
    ...groups.map((g) => `| ${cell(g.rule)} | ${cell(g.label)} | ${g.findings} | ${g.elements} | ${shortTargets(g.examples).map(code).join(', ')} |`),
    '',
  ];
}
