// @ts-check
// The one loader of a11y.config.json: parse, validate (schema + semantic rules), apply the schema's defaults.
import { readFileSync } from 'node:fs';
import { localizedFlows, withSetups } from './flows.mjs';
import { validateConfig, withDefaults } from './static/validate-config.mjs';

/**
 * @typedef {{ id: string, priority?: string, steps: { valueEnv?: string }[] }} Flow  A flow as the kit's scripts read it: its id, whether it is `main` and the steps' env names.
 * @typedef {{ time: string, timeZone: string, since?: number }} Clock  The pinned time of `stack.clock`; `since` is added when a run starts (`anchored` in clock.mjs).
 * @typedef {{ tool: string, command?: string }} Lint  `stack.lint`: the lint tool, and the command that produces its report (required unless the tool is `none`).
 * @typedef {{
 *   kit: { commit: string, source?: string },
 *   target?: import('./findings.mjs').Target,
 *   stack: { clock?: Clock, lint?: Lint, app?: { env?: Record<string, string>, secretEnv?: string[], publicEnv?: string[] } },
 *   flows?: Flow[],
 *   locales?: Record<string, object>,
 *   docs: { rawOutput: string, snapshots: string, findingsFiles: boolean },
 *   tracker?: { kind: 'github' | 'gitlab' | 'jira' | 'huly' | 'bitbucket' | 'other', project: string },
 *   gate: { knownFailures: string },
 * }} Config  A loaded config (the schema, `schema/a11y.config.schema.json`, with its defaults applied), only the fields the scripts typed so far read.
 */

export { withDefaults };

/** One Error whose `problems` lists every problem and whose message is ready to print. @param {string} path @param {string[]} problems */
function invalid(path, problems) {
  return Object.assign(new Error(`${path} is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`), { problems });
}

/** The validated config with the schema's defaults applied.
 * @param {string} path
 * @returns {Config} */
export function loadConfig(path) {
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    const message = `Cannot read ${path}: ${/** @type {Error} */ (e).message}`;
    throw Object.assign(new Error(message), { problems: [message] });
  }
  const problems = validateConfig(config);
  if (problems.length) throw invalid(path, problems);
  return withDefaults(config); // deliberate second pass: validateConfig works on a copy, so the defaults are applied here
}

/** Flows to walk: 'all', 'main' (priority main), or an array of ids. A config flow id selects that flow and every locale run it lists (`<id>` and `<id>@<locale>`, as a full walk does); `<id>@<locale>` selects only that run. Each run once, in the order first named (a flow's own runs in config order). `source` names the config in the error.
 * @param {Config} config @param {'all' | 'main' | string[]} selection @param {string} [source] @returns {Flow[]} */
export function selectFlows(config, selection, source = 'the config') {
  const all = localizedFlows(config);
  if (selection === 'all') return all;
  if (selection === 'main') return all.filter((f) => f.priority === 'main');
  const picked = new Set();
  for (const id of selection) {
    const matches = all.filter((f) => f.id === id || (f.locale && f.id === `${id}@${f.locale.tag}`));
    if (!matches.length) throw new Error(`Flow "${id}" is not in ${source}`);
    for (const f of matches) picked.add(f);
  }
  return [...picked];
}

/** Environment variable names the flows need: the `valueEnv` of fill steps (also in setup flows).
 * @param {Flow[] | undefined} flows @returns {string[]} */
export function envNames(flows) {
  return [...new Set((flows ?? []).flatMap((f) => f.steps.flatMap((s) => (s.valueEnv ? [s.valueEnv] : []))))].sort();
}

/** The flows a gate or walk run really walks: the selected flows plus the setup flows they run `after`, looked up among the localized flows (a localized flow's setup may be `<setup>@<locale>`). The one place that rule lives.
 * @param {Config} config @param {Flow[]} selected @returns {Flow[]} */
export const walkedFlows = (config, selected) => withSetups(selected, localizedFlows(config));

/** The env var names the project needs from outside: the flows' `valueEnv`, plus `stack.app.secretEnv` when `secrets` is set
 * (only when the kit starts the app itself: a dev server the developer started reads its own env files). Sorted, once each. Names only.
 * @param {Pick<Config, 'stack'>} config @param {Flow[] | undefined} flows @param {{ secrets?: boolean }} [options] @returns {string[]} */
export function requiredEnv(config, flows, { secrets = false } = {}) {
  return [...new Set([...envNames(flows), ...(secrets ? config.stack?.app?.secretEnv ?? [] : [])])].sort();
}

/** The required names (`requiredEnv`) that are unset or empty in `env`. Names only, never values.
 * @param {Pick<Config, 'stack'>} config @param {Flow[] | undefined} flows @param {NodeJS.ProcessEnv} [env] @param {{ secrets?: boolean }} [options] */
export const missingEnv = (config, flows, env = process.env, options = {}) => requiredEnv(config, flows, options).filter((n) => !env[n]);

/** The one message for unset env names. @param {string[]} names */
export const missingEnvMessage = (names) => `Environment variables not set: ${names.join(', ')}`;

/** True when the project lints: a tool is set and it is not `none`.
 * @param {Config} config */
export function lintEnabled(config) {
  const tool = config.stack?.lint?.tool;
  return !!tool && tool !== 'none';
}
