// Shared rules for flows: those that run `after` a setup flow, and the locale runs of a flow (used by the config validator, the walk and the gate).
import { LOCATOR_TEXT_KEYS, locatorOf } from './walk/steps.mjs';

/**
 * The ids of `flowId` and the setup flows it runs after, nearest first: [flowId, its setup, that one's setup, ...].
 * `byId` maps flow id → flow. Throws on an unknown setup flow (`code: 'unknown'`) or a cycle (`code: 'cycle'`).
 */
export function afterChain(flowId, byId) {
  const chain = [flowId];
  for (let f = byId.get(flowId); f?.after;) {
    const next = byId.get(f.after);
    if (!next) throw Object.assign(new Error(`Flow "${f.id}" runs after "${f.after}", which is not in the config`), { code: 'unknown' });
    if (chain.includes(next.id)) throw Object.assign(new Error(`Flows run after each other in a cycle: ${[...chain, next.id].join(' -> ')}`), { code: 'cycle' });
    chain.push(next.id);
    f = next;
  }
  return chain;
}

/** `flows` plus the setup flows they run `after`, following chains, each once. Throws on an unknown setup flow or a cycle. */
export function withSetups(flows, known) {
  const byId = new Map([...known, ...flows].map((k) => [k.id, k]));
  const out = new Map(flows.map((f) => [f.id, f]));
  for (const flow of flows) {
    for (const id of afterChain(flow.id, byId)) if (!out.has(id)) out.set(id, byId.get(id));
  }
  return [...out.values()];
}

// Locale runs: a flow that lists `locales` is walked as it is and once more per locale (id `<id>@<locale>`).

/**
 * @typedef {{ tag: string, cookie?: { name: string, value: string }, acceptLanguage?: string }} LocaleRun  What a localized run needs from its locale besides the rewritten steps (set on the run's flow as `locale`).
 */

const ABSOLUTE = /^([a-z][a-z0-9+.-]*:|\/\/)/i;

/** `/contacts` → `/pt/contacts`, `/` → `/pt`; an absolute URL, a path not starting with `/`, a missing prefix and a path that already starts with the prefix (at a segment boundary) are returned as they are. */
export function prefixPath(path, prefix) {
  const p = (prefix ?? '').replace(/\/+$/, '');
  if (!p || !path.startsWith('/') || ABSOLUTE.test(path)) return path;
  if (path === p || (path.startsWith(p) && '/?#'.includes(path[p.length]))) return path;
  const rest = path === '/' || /^\/[?#]/.test(path) ? path.slice(1) : path;
  return p + rest;
}

const translate = (value, text) => (typeof value === 'string' && Object.hasOwn(text, value) ? text[value] : value);

/** A copy of `step` whose locator `name`, `label` and `text`, and a `select` step's `option`, are replaced when they are a key of `text` (exact match); `fill` values, `scan` labels, `ariaSnapshot` names and everything else stay. */
export function translateStep(step, text = {}) {
  const found = locatorOf(step);
  if (!found) return step;
  const spec = Object.fromEntries(Object.entries(found.spec).map(([k, v]) => [k, LOCATOR_TEXT_KEYS.includes(k) ? translate(v, text) : v]));
  return { ...step, [found.action]: spec, ...(typeof step.option === 'string' && { option: translate(step.option, text) }) };
}

/** The strings of a flow's locators, and a `select` step's `option`, that the `text` map can translate. @returns {Set<string>} */
export function usedTexts(flow) {
  const used = new Set();
  for (const step of flow.steps) {
    const spec = locatorOf(step)?.spec;
    if (typeof step.option === 'string') used.add(step.option);
    if (spec) for (const k of LOCATOR_TEXT_KEYS) if (typeof spec[k] === 'string') used.add(spec[k]);
  }
  return used;
}

/** Every locale a flow lists that the config does not define: `{ flowIndex, index, flow, tag, message }`. The one place that rule lives. */
export function unknownLocales(config) {
  return (config.flows ?? []).flatMap((flow, flowIndex) => (flow.locales ?? []).flatMap((tag, index) => (config.locales?.[tag] ? [] : [{ flowIndex, index, flow: flow.id, tag, message: `Flow "${flow.id}" lists locale "${tag}", which is not in locales` }])));
}

/**
 * The flows to walk: every config flow as it is, and after it one copy per locale it lists, `<id>@<locale>`, with the
 * locale's path prefix on each `goto`, its `text` map applied to the locators, and `locale` set for the browser context
 * (see localeContext). A setup flow (`after`) that lists the same locale is used in its localized form (`after` becomes
 * `<setup>@<locale>`, so it is prefixed and translated too); one that does not stays plain and runs in the locale's
 * context. Throws on a locale the config does not define (`code: 'unknown'`). Pure.
 * @param {{ flows?: any[], locales?: Record<string, any> }} config @returns {any[]}
 */
export function localizedFlows(config) {
  const [unknown] = unknownLocales(config);
  if (unknown) throw Object.assign(new Error(unknown.message), { code: 'unknown' });
  const byId = new Map((config.flows ?? []).map((f) => [f.id, f]));
  return (config.flows ?? []).flatMap((flow) => [flow, ...(flow.locales ?? []).map((tag) => {
    const locale = config.locales[tag];
    const steps = flow.steps.map((s) => translateStep(s.goto === undefined ? s : { ...s, goto: prefixPath(s.goto, locale.pathPrefix) }, locale.text));
    const after = flow.after && byId.get(flow.after)?.locales?.includes(tag) ? `${flow.after}@${tag}` : flow.after;
    return { ...flow, id: `${flow.id}@${tag}`, steps, ...(after ? { after } : {}), locale: { tag, ...(locale.cookie ? { cookie: locale.cookie } : {}), ...(locale.acceptLanguage ? { acceptLanguage: locale.acceptLanguage } : {}) } };
  })]);
}

/** The Playwright browser-context options and cookies (set at the site root of `baseUrl`) of a localized run; empty for a plain flow. @param {LocaleRun | undefined} locale @param {string} baseUrl */
export function localeContext(locale, baseUrl) {
  const options = {};
  const accept = locale?.acceptLanguage?.trim();
  if (accept) {
    // Playwright's `locale` also sets Accept-Language (and navigator.language) but overrides a header set beside it: use it for a single tag, the header as written for a list.
    let tag;
    try { tag = Intl.getCanonicalLocales(accept)[0]; } catch { /* a list, a q-value or `*` */ }
    if (tag) options.locale = tag; else options.extraHTTPHeaders = { 'Accept-Language': accept };
  }
  return { options, cookies: locale?.cookie ? [{ ...locale.cookie, url: new URL('/', baseUrl).href }] : [] };
}
