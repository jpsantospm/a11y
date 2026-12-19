// @ts-check
// Needs-human findings for people: one group per rule + axe reason instead of one row per finding. findings.json keeps every finding.
import { SEVERITY } from './findings.mjs';

/** Plain-English label for each `measured.reason` (axe's `messageKey` for an undecided color-contrast). `needs-human.test.mjs` checks it covers every key of the installed axe-core. */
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
});

const EXAMPLES = 3;

/** @typedef {{ rule: string, reason: string | null, label: string | null, findings: number, elements: number, examples: string[] }} NeedsHumanGroup */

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
    .map((g) => ({ rule: g.rule, reason: g.reason, label: g.reason === null ? null : (REASON_LABELS[g.reason] ?? g.reason), findings: g.findings, elements: g.targets.size, examples: [...g.targets].slice(0, EXAMPLES) }))
    .sort((a, b) => b.findings - a.findings || a.rule.localeCompare(b.rule) || String(a.reason).localeCompare(String(b.reason)));
}

const cell = (/** @type {string} */ s) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const html = (/** @type {string} */ s) => s.replace(/[&<>|\\]/g, (c) => `&#${c.charCodeAt(0)};`);

/** A target as a code span that cannot end its table cell: a pipe is the one character a cell cannot hold in a code span (backslashes before it confuse the splitter), so such a target goes in `<code>` with entities; a backtick gets a longer fence. */
const code = (/** @type {string} */ target) => {
  const s = target.replace(/\s*\n\s*/g, ' ');
  if (s.includes('|')) return `<code>${html(s)}</code>`;
  const fence = '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length)) + 1);
  return /^`|`$/.test(s) ? `${fence} ${s} ${fence}` : `${fence}${s}${fence}`;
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
    'A tool could not decide these. One row per rule and reason; every finding is in `findings.json`.', '',
    '| Rule | Reason | Findings | Elements | Examples |', '|---|---|---|---|---|',
    ...groups.map((g) => `| ${cell(g.rule)} | ${g.label === null ? '' : cell(g.label)} | ${g.findings} | ${g.elements} | ${g.examples.map(code).join(', ')} |`),
    '',
  ];
}
