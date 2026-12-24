// @ts-check
// The one findings module: constants, severity, builder, ids. What the fields mean: references/findings.md.
import { createHash } from 'node:crypto';

/** @typedef {{ id: string, flow: string, checkpoint: string, width: number | null, source: string, rule: string, wcag: string[], severity: string, impact: string | null, target: string, message: string, evidence: string, url: string | null, measured?: Measured }} Finding */
/** What the tool measured, for a person to judge it without a re-run. Colours as axe reports them; `reason` when axe could not decide (its `messageKey`) or when the kit rates a finding by where it sits (`live-announcer`). @typedef {{ fg?: string, bg?: string, ratio?: number, expected?: number, fontSize?: string, fontWeight?: string, reason?: string }} Measured */

export const SEVERITY = Object.freeze({ REQUIRED: 'required', RECOMMENDED: 'recommended', OPTIONAL: 'optional', NEEDS_HUMAN: 'needs-human' });
export const SEVERITIES = Object.freeze(Object.values(SEVERITY)); // report order
/** How many characters of a finding's message summary.md keeps (the walk's dialog messages are built to fit it). */
export const SUMMARY_MESSAGE_MAX = 300;

export const SOURCE = Object.freeze({
  AXE: 'axe', STRUCTURE: 'structure', KEYBOARD: 'keyboard', DIALOG: 'dialog', CONTRAST: 'contrast', REFLOW: 'reflow',
  ZOOM: 'zoom', SPACING: 'spacing', MOTION: 'motion', ORDER: 'order', LABEL: 'label', LINT: 'lint', RENDERED_HTML: 'rendered-html', MANUAL: 'manual',
});

/**
 * An id (or part of one) a framework makes up on each load, so it differs from one walk to the next: React useId (`:r1:`, 19.0 `«r1»`, 19.1+ `_r_1_`;
 * server-rendered ones start with `R`), and the counters of React Aria, Radix, Headless UI, Ember and MUI.
 * `:r…:` also turns up in CSS and names (`md\:rtl\:pl-4`, `form:role:x`, `:ring:`): it counts only where no name, escaped bracket or the like leads into it,
 * and a counter of 3 or more characters needs a digit. A `useId` with an `identifierPrefix` (`:appr1:`, `_appr_1_`) is not told apart from a word.
 */
const GENERATED_ID = /(?<![a-zA-Z0-9_\])*&%/.]\\?)\\?:(?:R[0-9a-vH]+|r(?:[0-9a-v]{1,2}|(?=[a-v]*[0-9])[0-9a-v]{3,4}))\\?:|(?<![a-zA-Z0-9_])_[rR]_[0-9a-vH]+_|«[rR][0-9a-vH]+»|(?<![a-zA-Z])(?:react-aria\d*-\d+|react-aria\d{3,}|radix-\d+|headlessui-(?:[a-z]+-)*\d+|ember\d+|mui-\d+)/g;

/** Text with every generated id in it, wherever it sits (`#id`, `[for=id]`, `[href="#id"]`, `id-suffix`…), replaced by `*`. Text with none comes back as it is. */
export const withoutGenerated = (/** @type {string} */ text) => text.replace(GENERATED_ID, '*');

/** Ids not worth anchoring a selector on, as they change between renders or builds: the generated ones, and by shape (any case) Radix, Headless UI, `react-`, hashes and long digit runs. */
export const UNSTABLE_ID = new RegExp(`(?i:^(?::r|radix-|headlessui-|react-|ember|\\d)|[0-9a-f]{8,}|\\d{3,})|${GENERATED_ID.source}`);

export const DEFAULT_TARGET = Object.freeze({ wcag: '2.2', level: 'AA' });

/** @type {Partial<Record<string, number>>} */
const TARGET_RANK = { '2.0': 0, '2.1': 1, '2.2': 2 };
/** @type {Partial<Record<string, number>>} */
const LEVEL_RANK = { a: 0, aa: 1, aaa: 2 };
/** @type {Partial<Record<string, number>>} */
const TAG_VERSION_RANK = { 2: 0, 21: 1, 22: 2 };
// Criteria introduced after WCAG 2.0, and the criteria above level A. Anything unlisted is a 2.0 level-A criterion.
const ADDED_IN_21 = new Set(['1.3.4', '1.3.5', '1.3.6', '1.4.10', '1.4.11', '1.4.12', '1.4.13', '2.1.4', '2.2.6', '2.3.3', '2.5.1', '2.5.2', '2.5.3', '2.5.4', '2.5.5', '2.5.6', '4.1.3']);
const ADDED_IN_22 = new Set(['2.4.11', '2.4.12', '2.4.13', '2.5.7', '2.5.8', '3.2.6', '3.3.7', '3.3.8', '3.3.9']);
const AA = new Set(['1.2.4', '1.2.5', '1.3.4', '1.3.5', '1.4.3', '1.4.4', '1.4.5', '1.4.10', '1.4.11', '1.4.12', '1.4.13', '2.4.5', '2.4.6', '2.4.7', '2.4.11', '2.5.7', '2.5.8', '3.1.2', '3.2.3', '3.2.4', '3.3.3', '3.3.4', '3.3.8', '4.1.3']);
const AAA = new Set(['1.2.6', '1.2.7', '1.2.8', '1.2.9', '1.3.6', '1.4.6', '1.4.7', '1.4.8', '1.4.9', '2.1.3', '2.2.3', '2.2.4', '2.2.5', '2.2.6', '2.3.2', '2.3.3', '2.4.8', '2.4.9', '2.4.10', '2.4.12', '2.4.13', '2.5.5', '2.5.6', '3.1.3', '3.1.4', '3.1.5', '3.1.6', '3.2.5', '3.3.5', '3.3.6', '3.3.9']);

/** @typedef {{ wcag: '2.0' | '2.1' | '2.2', level: 'A' | 'AA' | 'AAA' }} Target  The values `target` may hold in `schema/a11y.config.schema.json`. */

/** @param {Target} [target] */
const targetRanks = (target = DEFAULT_TARGET) => [TARGET_RANK[target.wcag] ?? 2, LEVEL_RANK[String(target.level).toLowerCase()] ?? 1];

/**
 * Is a WCAG criterion such as "1.4.11" within the target (version and level)?
 * @param {string} criterion
 * @param {Target} [target]
 */
export function criterionWithinTarget(criterion, target = DEFAULT_TARGET) {
  const [tv, tl] = targetRanks(target);
  const version = ADDED_IN_22.has(criterion) ? 2 : ADDED_IN_21.has(criterion) ? 1 : 0;
  const level = AAA.has(criterion) ? 2 : AA.has(criterion) ? 1 : 0;
  return version <= tv && level <= tl;
}

/**
 * Is an axe tag such as `wcag21aa` within the target?
 * @param {string} tag
 * @param {Target} [target]
 */
export function tagWithinTarget(tag, target = DEFAULT_TARGET) {
  const m = /^wcag(2|21|22)(a|aa|aaa)$/.exec(tag);
  if (!m) return false;
  const [tv, tl] = targetRanks(target);
  return (TAG_VERSION_RANK[m[1]] ?? 0) <= tv && (LEVEL_RANK[m[2]] ?? 0) <= tl;
}

/**
 * The one severity path. `required` when a cited criterion is within the target (default 2.2 AA); otherwise `recommended`
 * (best practice, AAA, or a criterion above the target). Criteria, not conventions.
 * @param {string[]} [wcagCriteria]
 * @param {Target} [target]
 */
export function severityFor(wcagCriteria = [], target = DEFAULT_TARGET) {
  return wcagCriteria.some((c) => criterionWithinTarget(c, target)) ? SEVERITY.REQUIRED : SEVERITY.RECOMMENDED;
}

/**
 * Stable finding id: sha1 of `flow|checkpoint|rule|target`.
 * @param {{ flow: string, checkpoint: string, rule: string, target: string }} parts
 */
export function fingerprint({ flow, checkpoint, rule, target }) {
  return createHash('sha1').update([flow, checkpoint, rule, target].join('|')).digest('hex');
}

/**
 * Build a finding. `ctx` = { flow, checkpoint, width, evidence, url }. `idTarget` (optional) is a more stable
 * form of `target` used only for the id (see stableAxeTarget; lint uses an occurrence index). A generated id never takes part in the id
 * (`withoutGenerated`); a caller with two elements that then read the same numbers them in `idTarget`.
 * @param {{ flow: string, checkpoint: string, width?: number | null, evidence?: string, url?: string | null }} ctx
 * @param {{ source: string, rule: string, wcag?: string[], severity: string, impact?: string | null, target?: string, message: string, idTarget?: string, measured?: Measured }} f
 * @returns {Finding}
 */
export function makeFinding(ctx, f) {
  const finding = {
    flow: ctx.flow, checkpoint: ctx.checkpoint, width: ctx.width ?? null,
    source: f.source, rule: f.rule, wcag: f.wcag ?? [], severity: f.severity, impact: f.impact ?? null,
    target: f.target ?? 'page', message: f.message, evidence: ctx.evidence ?? 'browser', url: ctx.url ?? null,
  };
  // Not part of the id: adding it never changes pairing with known failures.
  const measured = f.measured && Object.keys(f.measured).length ? { measured: f.measured } : {};
  return { id: fingerprint({ ...finding, target: withoutGenerated(f.idTarget ?? finding.target) }), ...finding, ...measured };
}

/**
 * Compact text for a finding's measured data, e.g. "#777777 on #ffffff, 4.48:1 (needs 4.5:1), 16px normal"; '' when none.
 * @param {Measured | undefined} m
 */
export function measuredText(m) {
  if (!m) return '';
  const colours = m.fg && m.bg ? `${m.fg} on ${m.bg}` : m.fg ?? m.bg ?? '';
  const ratio = m.ratio === undefined ? '' : `${m.ratio}:1${m.expected === undefined ? '' : ` (needs ${m.expected}:1)`}`;
  const font = [m.fontSize, m.fontWeight].filter(Boolean).join(' ');
  const parts = [[colours, ratio].filter(Boolean).join(', '), font, m.reason && `reason: ${m.reason}`].filter(Boolean);
  return parts.join(', ');
}
