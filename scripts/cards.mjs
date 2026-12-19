// @ts-check
// `a11y cards`: a walk run's findings as Markdown card drafts, one per rule + component. Talks to no tracker and no network: the agent shows the drafts and creates the cards.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runIfMain } from './cli.mjs';
import { loadConfig } from './config.mjs';
import { SEVERITY, SOURCE } from './findings.mjs';
import { normaliseTarget } from './gate/ratchet.mjs';
import { groupNeedsHuman } from './needs-human.mjs';
import { readJson } from './json.mjs';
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
export const keyOf = (/** @type {string} */ rule, /** @type {string} */ component) => `${rule}/${hash(component)}`;
const list = (/** @type {Iterable<string>} */ xs) => [...new Set(xs)].sort();
const squash = (/** @type {string} */ s) => s.replace(/\s+/g, ' ').trim();
const clip = (/** @type {string} */ s, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Fill `{{name}}` tokens the script knows; `{{AGENT: …}}` markers stay. */
const fill = (/** @type {string} */ tpl, /** @type {Record<string, string>} */ v) => tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? m);

/** @param {Finding[]} fs @param {{ commit: string | null, date: string, template: string }} ctx @returns {Card} */
function draft(fs, { commit, date, template }) {
  const [first] = fs;
  const component = componentOf(first);
  const key = keyOf(first.rule, component);
  const wcag = list(fs.flatMap((f) => f.wcag));
  const targets = list(fs.map((f) => (f.source === SOURCE.LINT ? f.target : normaliseTarget(f.target))));
  const widths = list(fs.flatMap((f) => (f.width === null ? [] : [String(f.width)]))).sort((a, b) => Number(a) - Number(b));
  const title = `Accessibility: ${clip(squash(first.message || first.rule))} in ${component}${wcag.length ? ` (WCAG ${wcag.join(', ')})` : ''}`;
  const where = [
    `- Flows: ${list(fs.map((f) => f.flow)).join(', ')}`,
    `- Checkpoints: ${list(fs.map((f) => f.checkpoint)).join(', ')}`,
    ...(widths.length ? [`- Widths: ${widths.join(', ')} px`] : []),
    `- Targets: ${targets.slice(0, SHOWN).map((t) => `\`${t}\``).join(', ')}${targets.length > SHOWN ? ` +${targets.length - SHOWN} more` : ''}`,
  ].join('\n');
  const body = fill(template, {
    title, severity: first.severity, count: plural(fs.length, 'finding'), rule: first.rule, wcag: wcag.join(', ') || 'none cited', where,
    evidence: list(fs.map((f) => f.evidence)).join(', '), kit: commit ?? 'commit not pinned', date, key,
  });
  return { severity: first.severity, key, title, body };
}

/** The card drafts: one per rule + component, required first, then recommended; inside a severity by count (desc), then rule, then key. */
export function buildCards(/** @type {Finding[]} */ findings, /** @type {{ commit?: string | null, date?: string, template?: string }} */ { commit = null, date = '', template = readFileSync(TEMPLATE, 'utf8').replace(/^<!--[\s\S]*?-->\n/, '') } = {}) {
  /** @type {Map<string, Finding[]>} */ const groups = new Map();
  const seen = new Set();
  for (const f of findings) {
    if (!CARDED.includes(f.severity) || seen.has(f.id)) continue;
    seen.add(f.id);
    const k = `${f.severity}\0${keyOf(f.rule, componentOf(f))}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  return [...groups.values()]
    .sort((a, b) => CARDED.indexOf(a[0].severity) - CARDED.indexOf(b[0].severity) || b.length - a.length || a[0].rule.localeCompare(b[0].rule) || keyOf(a[0].rule, componentOf(a[0])).localeCompare(keyOf(b[0].rule, componentOf(b[0]))))
    .map((fs) => draft(fs, { commit, date, template }));
}

/** At most one optional card: where the needs-human findings are listed. `null` when there are none. @returns {Card | null} */
export function manualChecksCard(/** @type {Finding[]} */ findings, /** @type {string[]} */ summaries) {
  const groups = groupNeedsHuman(findings);
  if (!groups.length) return null;
  const key = 'manual-checks/' + hash('manual-checks');
  const title = 'Accessibility: manual checks a tool could not decide';
  const rows = groups.map((g) => `- \`${g.rule}\`${g.label ? ` (${g.label})` : ''}: ${plural(g.findings, 'finding')}, ${plural(g.elements, 'element')}`);
  const body = [`# ${title}`, '', 'Label: accessibility', '', 'Optional: one card for a person to check by hand. Each flow\'s summary.md has a "Needs a person" table with the elements.', '', ...rows, '', ...summaries.map((s) => `- ${s}`), '', `a11y-key: ${key}`].join('\n');
  return { severity: SEVERITY.NEEDS_HUMAN, key, title, body };
}

/** The newest `YYYY-MM-DD` folder of the raw output, or null. */
const latestRun = (/** @type {string} */ raw) => (existsSync(raw) ? readdirSync(raw).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1) ?? null : null);

/** @param {string[]} argv @param {{ stdout?: { write: (s: string) => unknown }, stderr?: { write: (s: string) => unknown } }} [io] */
export async function main(argv = process.argv.slice(2), { stdout = process.stdout, stderr = process.stderr } = {}) {
  const { values } = parseArgs({ args: argv, options: { config: { type: 'string' }, run: { type: 'string' }, dir: { type: 'string' }, flow: { type: 'string' }, json: { type: 'boolean', default: false } } });
  /** @type {string | null} */ let commit = null;
  /** @type {string | null | undefined} */ let dir = values.dir && resolve(values.dir);
  if (!dir) {
    const config = loadConfig(values.config ?? 'a11y.config.json');
    commit = config.kit?.commit ?? null;
    const raw = resolve(config.docs.rawOutput);
    const run = values.run ?? latestRun(raw);
    dir = run ? join(raw, run) : null;
    if (!dir || !existsSync(dir)) { stderr.write(`a11y cards: no run folder${run ? ` ${dir}` : ` under ${raw}`}. Run \`a11y walk\` first.\n`); return 2; }
  } else if (!existsSync(dir)) { stderr.write(`a11y cards: run folder ${dir} does not exist.\n`); return 2; }
  const only = values.flow?.split(',');
  const flows = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'findings.json')) && (!only || only.includes(e.name))).map((e) => e.name).sort();
  /** @type {Finding[]} */ const findings = flows.flatMap((n) => { const r = readJson(join(dir, n, 'findings.json')); return Array.isArray(r) ? r : []; });
  const date = basename(dir);
  const cards = buildCards(findings, { commit, date });
  const manual = manualChecksCard(findings, flows.filter((n) => existsSync(join(dir, n, 'summary.md'))).map((n) => `${n}/summary.md`));
  const optional = findings.filter((f) => f.severity === SEVERITY.OPTIONAL).length;
  if (values.json) { stdout.write(JSON.stringify({ date, cards, manualChecks: manual, optional }, null, 2) + '\n'); return 0; }
  if (!cards.length && !manual) { stdout.write('No required or recommended findings: no cards.\n'); return 0; }
  stdout.write([...cards, ...(manual ? [manual] : [])].map((c) => `${SEPARATOR}\n${c.body.trimEnd()}\n`).join('\n'));
  stdout.write(`\n${END}\n${plural(cards.length, 'card')}${manual ? ' + 1 optional manual-checks card' : ''}; ${plural(optional, 'optional finding')} not carded.\n`);
  return 0;
}

runIfMain(import.meta.url, main, { failCode: 2, prefix: 'a11y cards: ' });
