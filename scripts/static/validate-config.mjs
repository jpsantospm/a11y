// Validates a11y.config.json against the schema, plus checks the schema can't express.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { afterChain, usedTexts, unknownLocales } from '../flows.mjs';
import { instantIn } from '../clock.mjs';
import { KIT_SLUG } from '../kit.mjs';
import { decideTrack, EU_MEMBERS } from './triage.mjs';

const here = import.meta.dirname;
const schema = JSON.parse(readFileSync(resolve(here, '../../schema/a11y.config.schema.json'), 'utf8'));

const ajv = new Ajv2020({ allErrors: true, strict: false, useDefaults: true });
addFormats(ajv);
const validateSchema = ajv.compile(schema);

/** A copy of the config with the schema's defaults applied; nothing is validated. */
export function withDefaults(config) {
  const copy = structuredClone(config);
  validateSchema(copy);
  return copy;
}

const LEVELS = { A: 1, AA: 2, AAA: 3 };
// The kit's working floor per market. EU: EN 301 549 v3.2.1 = WCAG 2.1 AA.
const EU_MINIMUM = { wcag: '2.1', level: 'AA' };
const MARKET_MINIMUM = { EU: EU_MINIMUM, ...Object.fromEntries(EU_MEMBERS.map((m) => [m, EU_MINIMUM])) };
const TRACK_RANK = { light: 0, middle: 1, full: 2 };

function describe(err) {
  const where = err.instancePath || '(root)';
  return `${where}: ${err.message}${err.params && err.params.additionalProperty ? ` "${err.params.additionalProperty}"` : ''}`;
}

const FIND_COMMIT = `the skill's commit from skills-lock.json, else the first field of \`git ls-remote https://github.com/${KIT_SLUG} HEAD\``;
export const MISSING_KIT = `kit.commit is missing: add it with ${FIND_COMMIT} (configs written before 2026-11-28 lack it)`;

/** The problems of a config, as messages; empty when valid. Leaves `config` as it is (the schema's defaults are applied to a copy). */
export function validateConfig(input) {
  const config = input && typeof input === 'object' ? structuredClone(input) : input;
  const errors = [];
  if (config && typeof config === 'object' && config.kit?.commit === undefined) return [`/kit: ${MISSING_KIT}`];
  if (!validateSchema(config)) {
    // oneOf and if noise: keep the specific errors, drop the generic "must match exactly one schema" and "must match then schema" ones.
    const specific = validateSchema.errors.filter((e) => e.keyword !== 'oneOf' && e.keyword !== 'if');
    for (const e of specific.length ? specific : validateSchema.errors) errors.push(describe(e));
    return errors;
  }

  if (/^0{40}$/.test(config.kit.commit)) errors.push('/kit/commit: replace the placeholder (all zeros) with '+FIND_COMMIT);

  const seen = new Set();
  (config.flows ?? []).forEach((flow, i) => {
    if (seen.has(flow.id)) errors.push(`/flows/${i}/id: duplicate flow id "${flow.id}"`);
    seen.add(flow.id);
    if (!flow.steps.some((s) => 'scan' in s)) {
      errors.push(`/flows/${i}/steps: flow "${flow.id}" has no scan step; every flow needs at least one`);
    }
    const names = new Set();
    flow.steps.forEach((s, k) => {
      if (s.name === undefined) return;
      if (names.has(s.name)) errors.push(`/flows/${i}/steps/${k}/name: duplicate ariaSnapshot name "${s.name}" in flow "${flow.id}"`);
      if (/-\d+$/.test(s.name)) errors.push(`/flows/${i}/steps/${k}/name: ariaSnapshot name "${s.name}" ends in -<digits>, which collides with the per-width files (<name>-<width>.aria.yml); rename it`);
      names.add(s.name);
    });
  });

  if (config.stack?.clock) {
    try { instantIn(config.stack.clock.time, config.stack.clock.timeZone); } catch (e) { errors.push(`/stack/clock: ${e.message}`); }
  }

  // The computed track is never stored: recompute it from the answers.
  const decided = decideTrack({ ...config.triage, markets: config.markets }).track;
  const weaker = TRACK_RANK[config.triage.track] < TRACK_RANK[decided];
  if (weaker && config.triage.operator === 'public-body') {
    errors.push(`/triage/track: "${config.triage.track}" is weaker than the "${decided}" track; a public body never gets a weaker track, even with an override`);
  } else if (weaker && !config.triage.override) {
    errors.push(`/triage/override: "${config.triage.track}" is weaker than the "${decided}" track the triage answers lead to; record who chose it and why in triage.override {by, reason, on}`);
  }
  if (config.triage.override && config.triage.operator === 'public-body') {
    errors.push('/triage/override: not allowed when the operator is a public body');
  }

  if (config.docs?.statementInRepo === false && !config.docs.statement?.trim()) {
    const track = config.triage.track;
    if (track === 'full' || (track === 'middle' && config.docs.statementRequired === true)) {
      errors.push('/docs/statement: docs.statementInRepo is false, so the statement lives elsewhere; set docs.statement to its URL or tracker card');
    }
  }

  const ids = new Map((config.flows ?? []).map((f) => [f.id, f]));
  let cycle = false;
  (config.flows ?? []).forEach((flow, i) => {
    try { afterChain(flow.id, ids); }
    catch (e) {
      if (e.code === 'unknown' && !ids.has(flow.after)) errors.push(`/flows/${i}/after: ${e.message}`);
      else if (e.code === 'cycle' && !cycle) { cycle = true; errors.push(`/flows: ${e.message}`); }
    }
  });

  for (const u of unknownLocales(config)) errors.push(`/flows/${u.flowIndex}/locales/${u.index}: ${u.message.replace(/^Flow/, 'flow')}`);
  const byLower = new Map();
  for (const tag of Object.keys(config.locales ?? {})) {
    const other = byLower.get(tag.toLowerCase());
    if (other) errors.push(`/locales: "${other}" and "${tag}" differ only in case`);
    else byLower.set(tag.toLowerCase(), tag);
  }

  for (const market of config.markets ?? []) {
    const min = MARKET_MINIMUM[market];
    if (!min) continue;
    const below =
      Number(config.target.wcag) < Number(min.wcag) || LEVELS[config.target.level] < LEVELS[min.level];
    if (below) {
      errors.push(
        `/target: WCAG ${config.target.wcag} ${config.target.level} is below the kit's working floor for market ${market}: WCAG ${min.wcag} ${min.level} (EN 301 549 v3.2.1, the version used in practice today)`,
      );
    }
  }
  return errors;
}

/**
 * Whether an env var name suggests a secret: split on `_`, `-` and camelCase boundaries, and any token (upper-cased) ends with
 * KEY, SECRET, TOKEN, PASS, PASSWORD or PWD. A name like BYPASS_CACHE or MONKEY warns too; the warning is cheap to ignore.
 * @param {string} name
 */
export function looksLikeSecretName(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').split(/[_-]/).some((t) => /(KEY|SECRET|TOKEN|PASS|PASSWORD|PWD)$/.test(t.toUpperCase()));
}

/**
 * Env name prefixes that frameworks build into the browser bundle: such a value is public already, so it never warns as a secret.
 * `always` applies to every app; the others only when `stack.metaFramework` is that key (`PUBLIC_` is public in SvelteKit only).
 */
export const PUBLIC_ENV_PREFIXES = Object.freeze({
  always: Object.freeze(['NEXT_PUBLIC_', 'VITE_', 'NUXT_PUBLIC_', 'REACT_APP_', 'EXPO_PUBLIC_', 'GATSBY_']),
  sveltekit: Object.freeze(['PUBLIC_']),
});

/** Things worth saying that don't make the config invalid. Call on a config that passed validateConfig. */
export function configWarnings(config) {
  const warnings = [];
  const { command, config: lintConfig } = config?.stack?.lint ?? {};
  if (command && lintConfig && !command.includes(lintConfig)) {
    warnings.push(`/stack/lint/command: does not mention stack.lint.config "${lintConfig}"; the gate reads the report of the gate-only config, so the command should run it (for example with -c ${lintConfig})`);
  }
  const appEnv = config?.stack?.app?.env ?? {};
  const publicEnv = config?.stack?.app?.publicEnv ?? [];
  const publicPrefixes = [...PUBLIC_ENV_PREFIXES.always, ...(PUBLIC_ENV_PREFIXES[config?.stack?.metaFramework] ?? [])];
  for (const [name, value] of Object.entries(appEnv)) {
    if (value === '' || !looksLikeSecretName(name) || publicEnv.includes(name) || publicPrefixes.some((p) => name.startsWith(p))) continue;
    warnings.push(`/stack/app/env/${name}: looks like a secret; values here are committed: move it to stack.app.secretEnv and set it from the CI's secrets, or list it in stack.app.publicEnv if the value is public on purpose`);
  }
  publicEnv.forEach((name, i) => {
    if (!(name in appEnv)) warnings.push(`/stack/app/publicEnv/${i}: "${name}" is not in stack.app.env; there is no value to mark public`);
    if ((config?.stack?.app?.secretEnv ?? []).includes(name)) warnings.push(`/stack/app/publicEnv/${i}: "${name}" is also in stack.app.secretEnv; it cannot be both public and secret`);
  });
  for (const name of config?.stack?.app?.secretEnv ?? []) {
    if (name in appEnv) warnings.push(`/stack/app/env/${name}: also in stack.app.secretEnv; keep it in one place (secrets by name, plain values in env)`);
  }
  for (const [tag, locale] of Object.entries(config?.locales ?? {})) {
    const listing = (config.flows ?? []).filter((f) => f.locales?.includes(tag));
    if (!listing.length) { warnings.push(`/locales/${tag}: not listed by any flow`); continue; }
    const used = new Set(listing.flatMap((f) => [...usedTexts(f)]));
    for (const key of Object.keys(locale.text ?? {})) if (!used.has(key)) warnings.push(`/locales/${tag}/text/${key}: not used by any flow that lists "${tag}"`);
  }
  const states = config?.stack?.mockBackend?.states;
  for (const f of config?.flows ?? []) {
    if (f.data?.state !== undefined && !states) {
      warnings.push(`/flows: flow "${f.id}" needs data state "${f.data.state}", but there is no stack.mockBackend${config?.stack?.mockBackend ? '.states' : ''}; tell the person before walking it`);
    }
  }
  if (states) {
    for (const f of config.flows ?? []) {
      if (f.data?.state !== undefined && !(f.data.state in states)) {
        warnings.push(`/flows: flow "${f.id}" needs data state "${f.data.state}", which is not in stack.mockBackend.states; tell the person before walking it`);
      }
    }
  }
  return warnings;
}
