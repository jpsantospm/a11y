// The one loader of a11y.config.json: parse, validate (schema + semantic rules), apply the schema's defaults.
import { readFileSync } from 'node:fs';
import { validateConfig, withDefaults } from './static/validate-config.mjs';

export { withDefaults };

/** One Error whose `problems` lists every problem and whose message is ready to print. A file that could not be read or parsed is its own message. */
function invalid(path, problems, unreadable = false) {
  const message = unreadable ? problems[0] : `${path} is not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`;
  return Object.assign(new Error(message), { problems });
}

/** The validated config with the schema's defaults applied. */
export function loadConfig(path) {
  let config;
  try {
    config = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw invalid(path, [`Cannot read ${path}: ${e.message}`], true);
  }
  const problems = validateConfig(config);
  if (problems.length) throw invalid(path, problems);
  return withDefaults(config);
}

/** Flows to walk: 'all', 'main' (priority main), or an array of ids. `source` names the config in the error. */
export function selectFlows(config, selection, source = 'the config') {
  const all = config.flows ?? [];
  if (selection === 'all') return all;
  if (selection === 'main') return all.filter((f) => f.priority === 'main');
  return selection.map((id) => all.find((f) => f.id === id) ?? (() => { throw new Error(`Flow "${id}" is not in ${source}`); })());
}

/** Environment variable names the flows need: the `valueEnv` of fill steps (also in setup flows). */
export function envNames(flows) {
  return [...new Set((flows ?? []).flatMap((f) => f.steps.map((s) => s.valueEnv).filter(Boolean)))].sort();
}

/** True when the project lints: a tool is set and it is not `none`. */
export function lintEnabled(config) {
  const tool = config.stack?.lint?.tool;
  return !!tool && tool !== 'none';
}
