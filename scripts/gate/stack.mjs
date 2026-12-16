// The gate's managed stack: group the flows by data state, and for each group start that state's mock and the app,
// wait until both answer, run the walk, and always stop them again. Logs go under the gate's output folder.
import { openSync, closeSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { clockEnv } from '../clock.mjs';
import { HANDLED_SIGNALS, signalExitCode } from '../signals.mjs';
import { startProc, stopProc, gone } from '../proc/proc.mjs';

import { waitForUrl, answers, STACK_TIMEOUT_MS } from '../http.mjs';

export { waitForUrl, STACK_TIMEOUT_MS };
const BASE = 'base';

/** The steps and statuses of the progress events (see `onEvent` below). */
export const STACK_STEP = Object.freeze({ setup: 'setup', mock: 'mock', app: 'app', ready: 'ready', stop: 'stop' });
export const STACK_STATUS = Object.freeze({ start: 'start', ok: 'ok', fail: 'fail' });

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
export async function runSetup(config, { logDir, env = {}, onEvent = () => {}, timeoutMs = STACK_TIMEOUT_MS * 5 }) {
  const commands = config.stack?.app?.setup ?? [];
  if (!commands.length) return;
  const done = timed(onEvent, STACK_STEP.setup, { log: join(logDir, 'app-setup.log') });
  const running = { child: null }; // the setup command in flight, for the signal handlers
  let stopping = false;
  const onSignal = (sig) => {
    if (stopping) return; // repeats must not interrupt the exit
    stopping = true;
    killGroup(running.child);
    done(STACK_STATUS.fail);
    process.exit(signalExitCode(sig));
  };
  const handlers = HANDLED_SIGNALS.map((sig) => [sig, () => onSignal(sig)]);
  for (const [sig, h] of handlers) process.on(sig, h);
  try { await setupCommands(config, commands, { logDir, env, timeoutMs, running }); } catch (e) { done(STACK_STATUS.fail); throw e; } finally {
    for (const [sig, h] of handlers) process.off(sig, h);
  }
  done(STACK_STATUS.ok);
}

const killGroup = (child) => { if (child?.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } };

async function setupCommands(config, commands, { logDir, env, timeoutMs, running }) {
  mkdirSync(logDir, { recursive: true });
  const log = join(logDir, 'app-setup.log');
  const base = { ...process.env, ...config.stack?.mockBackend?.env, ...env };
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
  let stopping = false, starting = null;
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
  const onSignal = (sig) => {
    if (stopping) return; // a terminal's Ctrl-C and the bin's forward both arrive: the second must not interrupt the stop
    stopping = true;
    Promise.resolve(starting).catch(() => {}).then(stopAll).finally(() => process.exit(signalExitCode(sig)));
  };
  const handlers = HANDLED_SIGNALS.map((sig) => [sig, () => onSignal(sig)]);
  for (const [sig, h] of handlers) process.on(sig, h);
  let result, failure;
  try {
    const up = async (what, command, env, url) => {
      const log = join(logDir, `${safe}-${what}.log`);
      const done = timed(onEvent, what, { state: label, log, url });
      try {
        starting = startProc({ command, log, env });
        const id = await starting;
        started.push(id);
        if (stopping) throw new Error('stopped by a signal');
        if (url) await waitForUrl(url, { timeoutMs, abortIf: () => (gone(id) ? `the process exited before ${url} answered` : null) });
        done(STACK_STATUS.ok);
      } catch (e) { done(STACK_STATUS.fail); throw new Error(`the ${what} did not come up: ${e.message}; log: ${log}. Open the log and check ${what === STACK_STEP.mock ? 'stack.mockBackend' : 'stack.app.start'} in the config`); }
    };
    const clock = config.stack.clock;
    if (mockStart) await up(STACK_STEP.mock, mockStart, clockEnv(clock), ready);
    await up(STACK_STEP.app, config.stack.app.start, { ...appEnv, ...clockEnv(clock, { ...process.env, ...appEnv }) }, baseUrl);
    onEvent({ step: STACK_STEP.ready, status: STACK_STATUS.ok, state: label });
    result = await fn();
  } catch (e) { failure = e; } finally {
    await stopAll();
    if (!stopping) for (const [sig, h] of handlers) process.off(sig, h); // when stopping, the handler exits and keeps swallowing repeats
  }
  if (failure) { if (stopErrors.length) failure.message += `; also could not stop: ${stopErrors.join('; ')}`; throw failure; }
  if (stopErrors.length) throw Object.assign(new Error(`could not stop the stack: ${stopErrors.join('; ')}`), { results: result });
  return result;
}

/**
 * Walks each state's flows against its own stack. `walk(flows)` -> results[].
 * Returns { results, groups }: `results` are the walk results joined in group order, `groups` is
 * [{ state, flows: [ids], count: results of the group, error? }] for the groups attempted, in order.
 * A group that fails (start, ready, walk or stop) gets `error`, its stack is stopped, and NO further group starts
 * (a stack that could not be stopped or a broken app would only make the rest noise); earlier groups keep their results.
 * Groups after a failed one come back as `skipped: true` (never started). `setup: false` skips `stack.app.setup` (the confirm walk).
 * Throws up front (nothing started) for a config problem: no stack.app.baseUrl, an unknown state, a failing setup.
 * The caller decides the exit code: any group `error` is exit 2.
 */
export async function walkPerState(config, flows, walk, { logDir, setup = true, ...opts }) {
  const plan = groupByState(flows);
  if (plan.length) requireBaseUrl(config);
  for (const g of plan) stackFor(config, g.state); // an unknown state stops the run before anything starts
  if (plan.length && setup) await runSetup(config, { logDir, onEvent: opts.onEvent });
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
  return { results, groups };
}
