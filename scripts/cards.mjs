// @ts-check
// `a11y cards`: a walk run's findings as Markdown card drafts, one per rule + component. Talks to no tracker and no network: the agent shows the drafts and creates the cards.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runIfMain } from './cli.mjs';
import { lintEnabled, loadConfig } from './config.mjs';
import { SEVERITY, SOURCE } from './findings.mjs';
import { normaliseTarget } from './gate/ratchet.mjs';
import { lintReportPath } from './gate/ci/fill.mjs';
import { readLintReportFiles } from './gate/lint-readers.mjs';
import { groupNeedsHuman, shortTarget } from './needs-human.mjs';
import { readJson } from './json.mjs';
import { flowKitText, FULL_SHA } from './kit.mjs';
import { plural } from './output.mjs';

export const PLACEHOLDER = '{{AGENT:'; // what the agent must replace in a draft before creating the card
export const SEPARATOR = '<!-- a11y-card -->'; // a line of its own before each draft
export const END = '<!-- a11y-cards-end -->'; // after the last draft; the summary line follows
const TEMPLATE = join(import.meta.dirname, '..', 'skills', 'a11y', 'templates', 'card.md');
const SHOWN = 5;
/** @type {string[]} */
const CARDED = [SEVERITY.REQUIRED, SEVERITY.RECOMMENDED];

/** @typedef {import('./findings.mjs').Finding} Finding */
/** @typedef {{ severity: string, key: string, title: string, body: string }} Card */

/** The component a finding belongs to: the source file for lint (the `:line:col` goes), else the ratchet's normalised target. */
export const componentOf = (/** @type {Finding} */ f) => (f.source === SOURCE.LINT ? f.target.replace(/(?::\d+){1,2}$/, '') : normaliseTarget(f.target));
const hash = (/** @type {string} */ s) => createHash('sha1').update(s).digest('hex').slice(0, 10);
/** The stable key: `<rule>/<severity>/<hash of the component>` (a card is one rule + severity + component, so the key is too). */
export const keyOf = (/** @type {string} */ rule, /** @type {string} */ severity, /** @type {string} */ component) => `${rule}/${severity}/${hash(component)}`;
const list = (/** @type {Iterable<string>} */ xs) => [...new Set(xs)].sort();
const squash = (/** @type {string} */ s) => s.replace(/\s+/g, ' ').trim();
const clip = (/** @type {string} */ s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Text from a finding (a page can put anything in a target or a message) made inert in a card. In a code span: every `{` and `}` becomes the fullwidth `｛` `｝`
 * (no `{{AGENT:` marker, however the page splits it), backticks become `'` (the span cannot be closed early), newlines collapse, `<` becomes `‹` (no tag), an empty text shows `(empty)`.
 * A code span is not linkified by GitHub, GitLab, Jira or Huly (`@user`, `#123` stay text).
 */
const code = (/** @type {string} */ t) => `\`${plain(t)}\``;
const plain = (/** @type {string} */ t) => squash(String(t)).replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/`/g, "'").replace(/</g, '‹') || '(empty)';
/** The same text for a title, which is no code span: as `plain`, plus `[` `]` become fullwidth `［` `］` (no link or image, and no backslashes to show badly in a tracker that does not read them), and a zero-width space after `@` and `#` so no tracker links a mention or a reference. */
const title_ = (/** @type {string} */ t) => plain(t).replace(/\[/g, '［').replace(/\]/g, '］').replace(/[@#]/g, '$&\u200b');

/** Fill `{{name}}` tokens the script knows; `{{AGENT: …}}` markers stay. */
const fill = (/** @type {string} */ tpl, /** @type {Record<string, string>} */ v) => tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? m);

/**
 * The Kit line's commit text. Lint findings ran now: the current pin. A walk finding ran with the commit its flow folder records (`flowCommits`: flow → sha or why there is none);
 * with no map given every finding gets the pin. One text for all: that text; several: each with its flows, `<sha1> (blog); <sha2> (home, home@pt)`, in flow order.
 * @param {Finding[]} fs @param {string | null} commit @param {Map<string, string> | undefined} flowCommits @param {boolean} pinUnknown
 */
function kitText(fs, commit, flowCommits, pinUnknown) {
  const pin = pinUnknown ? 'pin unknown (--dir)' : commit ?? 'commit not pinned';
  /** @type {Map<string, Set<string>>} */ const byText = new Map();
  for (const f of fs) {
    const text = f.source === SOURCE.LINT || !flowCommits ? pin : flowCommits.get(f.flow) ?? 'commit not recorded';
    byText.set(text, (byText.get(text) ?? new Set()).add(f.flow));
  }
  return byText.size === 1 ? [...byText.keys()][0] : [...byText].map(([text, flows]) => /** @type {[string, string[]]} */ ([text, [...flows].sort()])).sort((a, b) => a[1][0].localeCompare(b[1][0])).map(([text, flows]) => `${text} (${flows.join(', ')})`).join('; ') // in flow order
}

/** @param {Finding[]} fs @param {{ commit: string | null, date: string, template: string, flowCommits?: Map<string, string>, pinUnknown?: boolean }} ctx @returns {Card} */
function draft(fs, { commit, date, template, flowCommits, pinUnknown = false }) {
  const [first] = fs;
  const component = componentOf(first);
  const key = keyOf(first.rule, first.severity, component);
  const wcag = list(fs.flatMap((f) => f.wcag));
  const targets = list(fs.map((f) => (f.source === SOURCE.LINT ? f.target : normaliseTarget(f.target))));
  const widths = list(fs.flatMap((f) => (f.width === null ? [] : [String(f.width)]))).sort((a, b) => Number(a) - Number(b));
  // The title only: the selector shortener of the summary table. A lint component is a file path it would mangle (`Button.test.tsx`), so that stays whole; the key, grouping and Targets keep the full component.
  const title = `Accessibility: ${title_(clip(squash(first.message || first.rule)))} in ${title_(first.source === SOURCE.LINT ? component : shortTarget(component))}${wcag.length ? ` (WCAG ${wcag.join(', ')})` : ''}`;
  const where = [
    `- Flows: ${list(fs.map((f) => f.flow)).map(code).join(', ')}`,
    `- Checkpoints: ${list(fs.map((f) => f.checkpoint)).map(code).join(', ')}`,
    ...(widths.length ? [`- Widths: ${widths.join(', ')} px`] : []),
    `- Targets: ${targets.slice(0, SHOWN).map(code).join(', ')}${targets.length > SHOWN ? ` +${targets.length - SHOWN} more` : ''}`,
  ].join('\n');
  const body = fill(template, {
    title, severity: first.severity, count: plural(fs.length, 'finding'), rule: plain(first.rule), wcag: wcag.join(', ') || 'none cited', where,
    evidence: list(fs.map((f) => f.evidence)).map(plain).join(', '), kit: kitText(fs, commit, flowCommits, pinUnknown), date, key,
  });
  return { severity: first.severity, key, title, body };
}

/** The card drafts: one per rule + component, required first, then recommended; inside a severity by count (desc), then rule, then key. */
export function buildCards(/** @type {Finding[]} */ findings, /** @type {{ commit?: string | null, date?: string, template?: string, flowCommits?: Map<string, string>, pinUnknown?: boolean }} */ { commit = null, flowCommits, pinUnknown, date = '', template = readFileSync(TEMPLATE, 'utf8').replace(/^<!--[\s\S]*?-->\n/, '') } = {}) {
  /** @type {Map<string, Finding[]>} */ const groups = new Map();
  const seen = new Set();
  for (const f of findings) {
    // The id has no width: the same failure at two widths is two findings; the same one read twice is one.
    if (!CARDED.includes(f.severity) || seen.has(`${f.id}\0${f.width}`)) continue;
    seen.add(`${f.id}\0${f.width}`);
    const k = keyOf(f.rule, f.severity, componentOf(f));
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  return [...groups.values()]
    .sort((a, b) => CARDED.indexOf(a[0].severity) - CARDED.indexOf(b[0].severity) || b.length - a.length || a[0].rule.localeCompare(b[0].rule) || keyOf(a[0].rule, a[0].severity, componentOf(a[0])).localeCompare(keyOf(b[0].rule, b[0].severity, componentOf(b[0]))))
    .map((fs) => draft(fs, { commit, date, template, flowCommits, pinUnknown }));
}

/** At most one optional card: where the needs-human findings are listed. `null` when there are none. @returns {Card | null} */
export function manualChecksCard(/** @type {Finding[]} */ findings, /** @type {string[]} */ summaries) {
  const groups = groupNeedsHuman(findings);
  if (!groups.length) return null;
  const key = 'manual-checks/' + hash('manual-checks');
  const title = 'Accessibility: manual checks a tool could not decide';
  const rows = groups.map((g) => `- ${code(g.rule)}${g.label ? ` (${g.label})` : ''}: ${plural(g.findings, 'finding')}, ${plural(g.elements, 'element')}`);
  const body = [`# ${title}`, '', 'Label: accessibility', '', 'Optional: one card for a person to check by hand. Each flow\'s summary.md has a "Needs a person" table with the elements.', '', ...rows, '', ...summaries.map((s) => `- ${code(s)}`), '', `a11y-key: ${key}`].join('\n');
  return { severity: SEVERITY.NEEDS_HUMAN, key, title, body };
}

/** Flow folders of a run that hold walk output: a `findings.json` inside, so not the gate's own folder (its findings.json sits in `gate/`, and is the walk's findings again). */
const walkFlows = (/** @type {string} */ dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'gate' && existsSync(join(dir, e.name, 'findings.json'))).map((e) => e.name).sort() : []);

/** The newest `YYYY-MM-DD` folder of the raw output that has walk output, or null. */
const latestRun = (/** @type {string} */ raw) => (existsSync(raw) ? readdirSync(raw).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && walkFlows(join(raw, d)).length).sort().at(-1) ?? null : null);

/** The config's `kit.commit` when it is a full sha, else null. */
const pinOf = (/** @type {{ kit?: { commit?: string } }} */ config) => (FULL_SHA.test(config.kit?.commit ?? '') ? /** @type {string} */ (config.kit?.commit) : null);

/** @param {string[]} argv @param {{ stdout?: { write: (s: string) => unknown }, stderr?: { write: (s: string) => unknown } }} [io] */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr } = {}) {
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string' }, run: { type: 'string' }, dir: { type: 'string' }, flow: { type: 'string' }, lint: { type: 'string', multiple: true, default: [] }, json: { type: 'boolean', default: false } } });
  /** @type {string | null} */ let commit = null;
  /** @type {string | null} */ let dir = values.dir ? resolve(values.dir) : null;
  /** @type {string[]} */ let lintPaths = values.lint;
  /** @type {import('./config.mjs').Config | undefined} */ let config;
  if (!dir) {
    config = loadConfig(values.config ?? 'a11y.config.json');
    commit = pinOf(config);
    const raw = resolve(config.docs.rawOutput);
    const run = values.run ?? latestRun(raw);
    dir = run ? join(raw, run) : null;
    // --run names a folder that must hold walk output, with or without --lint: a path or a wrong date is a mistake, not a reason to fall back to lint-only cards.
    if (values.run !== undefined && dir && !walkFlows(dir).length) { stderr.write(`a11y cards: no walk output in ${dir}. --run takes a date folder name (YYYY-MM-DD) under docs.rawOutput (${raw}), not a path.\n`); return 2; }
  }
  // --dir loads no config for the run, but --config still gives the pin lint findings ran with; without it the pin is unknown.
  const pinUnknown = !config && !values.config;
  if (!config && values.config) commit = pinOf(loadConfig(values.config));
  const only = values.flow?.split(',');
  const found = dir ? walkFlows(dir) : [];
  const flows = found.filter((n) => !only || only.includes(n));
  for (const n of only ?? []) if (!found.includes(n)) stderr.write(`a11y cards: flow "${n}" has no walk output in ${dir ?? 'any run'}.\n`);
  // Source-only audit: no walk output, so the lint report is the source of findings: --lint <report>, else the report the config's lint command writes, if it is there.
  const configured = config && lintEnabled(config) ? resolve(lintReportPath(config.stack.lint?.command)) : null;
  if (!lintPaths.length && !found.length && configured && existsSync(configured)) lintPaths = [configured];
  if (!flows.length && !lintPaths.length) { stderr.write(`a11y cards: no walk output${dir ? ` in ${dir}` : ''} and no lint report. Run \`a11y walk\`, or pass --lint <report>.\n`); return 2; }
  /** @type {Finding[]} */ const findings = flows.flatMap((n) => { const r = readJson(join(/** @type {string} */ (dir), n, 'findings.json')); return Array.isArray(r) ? r : []; });
  if (lintPaths.length) findings.push(...readLintReportFiles(lintPaths, { target: config?.target }).findings);
  // A lint report is as old as its file: say so, and date a lint-only draft by it. With a walk run the run date stays and the Kit line names the report's date too.
  const linted = lintPaths.map((p) => ({ path: p, at: statSync(p).mtime }));
  for (const l of linted) stderr.write(`a11y cards: lint report ${l.path}, modified ${l.at.toISOString()}\n`);
  const lintDay = linted.length ? new Date(Math.max(...linted.map((l) => l.at.getTime()))).toISOString().slice(0, 10) : null;
  const date = found.length && dir ? `${basename(dir)}${lintDay ? ` (lint report of ${lintDay})` : ''}` : lintDay ?? new Date().toISOString().slice(0, 10);
  const flowCommits = new Map(flows.map((n) => [n, flowKitText(join(/** @type {string} */ (dir), n))]));
  const cards = buildCards(findings, { commit, date, flowCommits, pinUnknown });
  const manual = manualChecksCard(findings, flows.filter((n) => existsSync(join(/** @type {string} */ (dir), n, 'summary.md'))).map((n) => `${n}/summary.md`));
  const optional = findings.filter((f) => f.severity === SEVERITY.OPTIONAL).length;
  if (values.json) { stdout.write(JSON.stringify({ date, cards, manualChecks: manual, optional }, null, 2) + '\n'); return 0; }
  if (!cards.length && !manual) { stdout.write('No required or recommended findings: no cards.\n'); return 0; }
  stdout.write([...cards, ...(manual ? [manual] : [])].map((c) => `${SEPARATOR}\n${c.body.trimEnd()}\n`).join('\n'));
  stdout.write(`\n${END}\n${plural(cards.length, 'card')}${manual ? ' + 1 optional manual-checks card' : ''}; ${plural(optional, 'optional finding')} not carded.\n`);
  return 0;
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'a11y cards: ' });
