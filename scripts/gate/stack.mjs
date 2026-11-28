// The gate's managed stack: group the flows by data state, and for each group start that state's mock and the app,
// wait until both answer, run the walk, and always stop them again. Logs go under the gate's output folder.
import { openSync, closeSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { startProc, stopProc } from '../proc/proc.mjs';

export const STACK_TIMEOUT_MS = 120_000;
const BASE = 'base';

/** True when the gate starts the stack itself: the config says how (`stack.app.start`) and --no-stack was not given. */
export const managedStack = (config, noStack = false) => !noStack && !!config.stack?.app?.start;

/** [{ state, flows }] in order of first appearance; `state` is null for flows with no `data.state` (the base mock). */
export function groupByState(flows) {
  const groups = new Map();
  for (const f of flows) {
    const state = f.data?.state ?? null;
    if (!groups.has(state)) groups.set(state, { state, flows: [] });
    groups.get(state).flows.push(f);
  }
  return [...groups.values()];
}

/**
 * What to start for a state: { mockStart, appEnv }. A state's `start` replaces `mockBackend.start`; its `env` is merged over
 * `mockBackend.env` and is what the app is started with. Throws for a state the config does not define.
 */
export function stackFor(config, state) {
  const mock = config.stack?.mockBackend ?? {};
  if (state === null) return { mockStart: mock.start, appEnv: { ...mock.env } };
  const s = mock.states?.[state];
  if (!s) throw new Error(`a flow needs data state "${state}", which is not in stack.mockBackend.states`);
  return { mockStart: s.start ?? mock.start, appEnv: { ...mock.env, ...s.env } };
}

/** Polls `url` until it answers 2xx or 3xx. Throws (with the last problem) after `timeoutMs`. */
export async function waitForUrl(url, { timeoutMs = STACK_TIMEOUT_MS, intervalMs = 250 } = {}) {
  const end = Date.now() + timeoutMs;
  let last = 'no answer';
  for (;;) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.min(5000, Math.max(500, end - Date.now()))) });
      if (res.status >= 200 && res.status < 400) return;
      last = `answered ${res.status}`;
    } catch (e) { last = e.cause?.code ?? e.message; }
    if (Date.now() >= end) throw new Error(`${last} at ${url} after ${Math.round(timeoutMs / 1000)} s`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** Runs `stack.app.setup` once, in order; a failing command throws with the log path. */
export function runSetup(config, { logDir, env = {} }) {
  const commands = config.stack?.app?.setup ?? [];
  if (!commands.length) return;
  mkdirSync(logDir, { recursive: true });
  const log = join(logDir, 'app-setup.log');
  const fd = openSync(log, 'a');
  try {
    for (const command of commands) {
      const r = spawnSync('sh', ['-c', command], { env: { ...process.env, ...config.stack?.mockBackend?.env, ...env }, stdio: ['ignore', fd, fd] });
      if (r.status !== 0) throw new Error(`app setup failed (\`${command}\`, exit ${r.status ?? r.signal}); log: ${log}`);
    }
  } finally { closeSync(fd); }
}

/**
 * Starts the mock (when there is a start command) and the app for `state`, waits for `mockBackend.ready` and the app's
 * baseUrl, runs fn(), and stops both whatever happens (also on SIGINT and SIGTERM). Failures name the state and the log.
 */
export async function withStack(config, state, fn, { logDir, timeoutMs = STACK_TIMEOUT_MS, stopMs = 5000 } = {}) {
  const label = state ?? BASE;
  const { mockStart, appEnv } = stackFor(config, state);
  const started = [];
  const stopAll = async () => { for (const id of started.splice(0).reverse()) await stopProc(id, { timeoutMs: stopMs }).catch(() => {}); };
  const onSignal = (sig) => { stopAll().finally(() => process.exit(128 + (sig === 'SIGINT' ? 2 : 15))); };
  const sigint = () => onSignal('SIGINT'), sigterm = () => onSignal('SIGTERM');
  process.once('SIGINT', sigint); process.once('SIGTERM', sigterm);
  try {
    const up = async (what, command, env, url) => {
      const log = join(logDir, `${label}-${what}.log`);
      try {
        started.push(await startProc({ command, log, env }));
        if (url) await waitForUrl(url, { timeoutMs });
      } catch (e) { throw new Error(`data state "${label}": the ${what} did not come up: ${e.message}; log: ${log}`); }
    };
    const ready = config.stack?.mockBackend?.ready;
    if (mockStart) await up('mock', mockStart, {}, ready);
    await up('app', config.stack.app.start, appEnv, config.stack.app.baseUrl);
    return await fn();
  } finally {
    process.off('SIGINT', sigint); process.off('SIGTERM', sigterm);
    await stopAll();
  }
}

/** Walks each state's flows against its own stack. `walk(flows)` -> results[]; the results are joined in group order. */
export async function walkPerState(config, flows, walk, { logDir, ...opts }) {
  const groups = groupByState(flows);
  for (const g of groups) stackFor(config, g.state); // an unknown state stops the run before anything starts
  runSetup(config, { logDir });
  const results = [];
  for (const g of groups) results.push(...await withStack(config, g.state, () => walk(g.flows), { logDir, ...opts }));
  return results;
}
