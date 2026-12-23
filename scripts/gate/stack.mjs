// The gate's managed stack: group the flows by data state, and for each group start that state's mock and the app,
// wait until both answer, run the walk, and always stop them again. Logs go under the gate's output folder.
import { openSync, closeSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { stackEnvWarnings } from '../env-names.mjs';
import { clockEnv } from '../clock.mjs';
import { withSignalScope } from '../signals.mjs';
import { startProc, stopProc, gone } from '../proc/proc.mjs';

import { waitForUrl, answers, STACK_TIMEOUT_MS } from '../http.mjs';

export { waitForUrl, STACK_TIMEOUT_MS };
const BASE = 'base';

/** The steps and statuses of the progress events (see `onEvent` below). */
export const STACK_STEP = Object.freeze({ env: 'env', setup: 'setup', mock: 'mock', app: 'app', ready: 'ready', stop: 'stop' });
export const STACK_STATUS = Object.freeze({ start: 'start', ok: 'ok', fail: 'fail', warn: 'warn' });

/** The app's baseUrl, or a throw: a managed stack needs it to know when the app is up. */
export function requireBaseUrl(config) {
  const baseUrl = config.stack?.app?.baseUrl;
  if (!baseUrl) throw new Error('a managed stack needs stack.app.baseUrl (to know when the app is up)');
  return baseUrl;
}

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
 * What to start for a state: { mockStart, appEnv }. A state's `start` replaces `mockBackend.start`. `appEnv` is the one place
 * the app's env is computed, over the process env (which the caller adds), later wins: `stack.app.env`, then `mockBackend.env`,
 * then the state's `env`. The app and `stack.app.setup` both use it. Throws for a state the config does not define.
 */
export function stackFor(config, state) {
  const mock = config.stack?.mockBackend ?? {};
  const app = config.stack?.app?.env;
  if (state === null) return { mockStart: mock.start, appEnv: { ...app, ...mock.env } };
  const s = mock.states?.[state];
  if (!s) throw new Error(`a flow needs data state "${state}", which is not in stack.mockBackend.states`);
  return { mockStart: s.start ?? mock.start, appEnv: { ...app, ...mock.env, ...s.env } };
}

/** Env var the mock is started with: the name of the data state being started (not set for the base mock). */
export const DATA_STATE_ENV = 'A11Y_DATA_STATE';

/** The mock's env: the clock, and for a state `A11Y_DATA_STATE=<state>`, which wins over one the user set. The app does not get it. */
export const mockEnvFor = (state, clock) => ({ ...clockEnv(clock), ...(state === null ? {} : { [DATA_STATE_ENV]: state }) });

/**
 * Progress callback shared by runSetup, withStack and walkPerState: `onEvent({ step, status, state?, url?, log?, ms? })`.
 * step is a STACK_STEP, status a STACK_STATUS. This module never prints.
 */
const timed = (onEvent, step, extra = {}) => {
  const t0 = Date.now();
  onEvent({ step, status: STACK_STATUS.start, ...extra });
  return (status) => onEvent({ step, status, ms: Date.now() - t0, ...extra });
};

/** Runs `stack.app.setup` once, in order; a failing command throws with the log path. */
export async function runSetup(config, { logDir, env = {}, onEvent = () => {}, timeoutMs = STACK_TIMEOUT_MS * 5, exit }) {
  const commands = config.stack?.app?.setup ?? [];
  if (!commands.length) return;
  const done = timed(onEvent, STACK_STEP.setup, { log: join(logDir, 'app-setup.log') });
  const running = { child: null }; // the setup command in flight, for the signal cleanup
  const cleanup = () => { killGroup(running.child); done(STACK_STATUS.fail); };
  await withSignalScope(async ({ isStopping }) => {
    try { await setupCommands(config, commands, { logDir, env, timeoutMs, running }); } catch (e) { if (!isStopping()) done(STACK_STATUS.fail); throw e; }
    if (!isStopping()) done(STACK_STATUS.ok);
  }, { cleanup, exit });
}

const killGroup = (child) => { if (child?.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };

async function setupCommands(config, commands, { logDir, env, timeoutMs, running }) {
  mkdirSync(logDir, { recursive: true });
  const log = join(logDir, 'app-setup.log');
  const base = { ...process.env, ...stackFor(config, null).appEnv, ...env };
  const fd = openSync(log, 'a');
  try {
    for (const command of commands) {
      const r = await runCommand(command, { env: { ...base, ...clockEnv(config.stack?.clock, base) }, fd, timeoutMs, running });
      if (r.timedOut) throw new Error(`app setup timed out (\`${command}\`, ${timeoutMs / 1000} s); log: ${log}. Open app-setup.log and run the setup command by hand`);
      if (r.code !== 0) throw new Error(`app setup failed (\`${command}\`, exit ${r.code ?? r.signal}); log: ${log}. Open app-setup.log and run the setup command by hand`);
    }
  } finally { closeSync(fd); }
}

/** Runs `sh -c command` in its own process group without blocking the event loop (the spinner keeps turning); the group is killed after `timeoutMs`. */
const runCommand = (command, { env, fd, timeoutMs, running }) => new Promise((resolve) => {
  const child = spawn('sh', ['-c', command], { env, stdio: ['ignore', fd, fd], detached: true });
  running.child = child;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; killGroup(child); }, timeoutMs);
  child.once('error', (e) => { clearTimeout(timer); resolve({ code: null, signal: e.code ?? e.message, timedOut }); });
  child.once('close', (code, signal) => { clearTimeout(timer); resolve({ code, signal, timedOut }); });
});

/** What to check next, by what went wrong: an app that answers but never gets anywhere is a routing problem, not a start command one. */
const hintFor = (kind, what) => (kind === 'redirect-loop' || kind === 'status'
  ? `Open the log and check the ${what}'s routing and middleware for that URL; if it worked on a previous run, retry, since a dev server can serve before its middleware has compiled`
  : `Open the log and check ${what === STACK_STEP.mock ? 'stack.mockBackend' : 'stack.app.start'} in the config`);

/**
 * Starts the mock (when there is a start command) and the app for `state`, waits for `mockBackend.ready` and the app's
 * baseUrl, runs fn(), and stops both whatever happens (also on SIGINT, SIGTERM and SIGHUP, a closed terminal). Failures name the state and the log.
 * Refuses to start when something already answers on those URLs (it would walk the wrong server). A failed stop throws
 * too, with the result of fn() on `error.results`.
 */
export async function withStack(config, state, fn, opts = {}) {
  const label = state ?? BASE;
  try { return await runStack(config, state, label, fn, opts); } catch (e) {
    e.message = `data state "${label}": ${e.message}`; // every error names its state, here and nowhere else
    throw e;
  }
}

async function runStack(config, state, label, fn, { logDir, timeoutMs = STACK_TIMEOUT_MS, stopMs = 5000, onEvent = () => {} }) {
  const safe = label.replace(/[^a-z0-9._-]/gi, '-');
  const { mockStart, appEnv } = stackFor(config, state);
  const ready = config.stack?.mockBackend?.ready;
  const baseUrl = requireBaseUrl(config);
  for (const url of [mockStart && ready, baseUrl]) {
    if (url && await answers(url)) throw new Error(`something is already serving ${url}: find it with \`lsof -i :${new URL(url).port || (url.startsWith('https') ? 443 : 80)}\`, then stop it with \`a11y stop <group id>\` (the group id is the process whose \`ps\` command ends in \`a11y-kit-proc\`), or use --no-stack`);
  }
  const started = [];
  const stopErrors = [];
  let starting = null;
  const stopAll = async () => {
    const ids = started.splice(0).reverse();
    if (!ids.length) return; // nothing was started, so nothing to say was stopped
    const done = timed(onEvent, STACK_STEP.stop, { state: label });
    const before = stopErrors.length;
    for (const id of ids) {
      try { await stopProc(id, { timeoutMs: stopMs }); } catch (e) { stopErrors.push(e.message); }
    }
    done(stopErrors.length > before ? STACK_STATUS.fail : STACK_STATUS.ok);
  };
  let result, failure;
  try {
    result = await withSignalScope(async ({ isStopping }) => {
      const up = async (what, command, env, url) => {
        const log = join(logDir, `${safe}-${what}.log`);
        const done = timed(onEvent, what, { state: label, log, url });
        try {
          starting = startProc({ command, log, env });
          const id = await starting;
          started.push(id);
          if (isStopping()) throw new Error('stopped by a signal');
          if (url) await waitForUrl(url, { timeoutMs, abortIf: () => (gone(id) ? `the process exited before ${url} answered` : null) });
          done(STACK_STATUS.ok);
        } catch (e) { done(STACK_STATUS.fail); throw new Error(`the ${what} did not come up: ${e.message}; log: ${log}. ${hintFor(e.kind, what)}`); }
      };
      const clock = config.stack.clock;
      if (mockStart) await up(STACK_STEP.mock, mockStart, mockEnvFor(state, clock), ready);
      await up(STACK_STEP.app, config.stack.app.start, { ...appEnv, ...clockEnv(clock, { ...process.env, ...appEnv }) }, baseUrl);
      onEvent({ step: STACK_STEP.ready, status: STACK_STATUS.ok, state: label });
      return await fn();
    }, { cleanup: () => Promise.resolve(starting).catch(() => {}).then(stopAll) });
  } catch (e) { failure = e; } finally { await stopAll(); }
  if (failure) { if (stopErrors.length) failure.message += `; also could not stop: ${stopErrors.join('; ')}`; throw failure; }
  if (stopErrors.length) throw Object.assign(new Error(`could not stop the stack: ${stopErrors.join('; ')}`), { results: result });
  return result;
}

/**
 * Walks each state's flows against its own stack. `walk(flows)` -> results[].
 * Returns { results, groups, warnings }: `results` are the walk results joined in group order, `groups` is
 * [{ state, flows: [ids], count: results of the group, error? }] for the groups attempted, in order.
 * A group that fails (start, ready, walk or stop) gets `error`, its stack is stopped, and NO further group starts
 * (a stack that could not be stopped or a broken app would only make the rest noise); earlier groups keep their results.
 * Groups after a failed one come back as `skipped: true` (never started). `setup: false` skips `stack.app.setup` (the confirm walk).
 * Throws up front (nothing started) for a config problem: no stack.app.baseUrl, an unknown state, a failing setup. With `setup`, after the setup and before the first app start, a local env file in `appDir` (the cwd, where the app starts; a start command that `cd`s elsewhere is not covered) that sets a `mockBackend.env` name, or a `stack.app.start` that overrides a `mockBackend.env` or `stack.app.env` name, is reported as a `warn` event on `onEvent` and in `warnings` (names only); the run carries on.
 * The caller decides the exit code: any group `error` is exit 2.
 */
export async function walkPerState(config, flows, walk, { logDir, setup = true, appDir = process.cwd(), ...opts }) {
  const plan = groupByState(flows);
  rmSync(logDir, { recursive: true, force: true }); // each run starts its logs empty (logDir is the kit's own folder; runs append to the files within it)
  if (plan.length) requireBaseUrl(config);
  for (const g of plan) stackFor(config, g.state); // an unknown state stops the run before anything starts
  if (plan.length && setup) await runSetup(config, { logDir, onEvent: opts.onEvent });
  // After the setup (it may create the env file the app loads, `cp .env.example .env`), before the first app start; the run carries on.
  const warnings = plan.length && setup ? stackEnvWarnings(config, appDir) : [];
  for (const message of warnings) opts.onEvent?.({ step: STACK_STEP.env, status: STACK_STATUS.warn, message });
  const results = [], groups = [];
  for (const [i, g] of plan.entries()) {
    const entry = { state: g.state, flows: g.flows.map((f) => f.id), count: 0 };
    groups.push(entry);
    try {
      const r = await withStack(config, g.state, () => walk(g.flows), { logDir, ...opts });
      results.push(...r); entry.count = r.length;
    } catch (e) {
      if (e.results) { results.push(...e.results); entry.count = e.results.length; }
      entry.error = e.message;
      for (const rest of plan.slice(i + 1)) groups.push({ state: rest.state, flows: rest.flows.map((f) => f.id), count: 0, skipped: true });
      break;
    }
  }
  return { results, groups, warnings };
}
