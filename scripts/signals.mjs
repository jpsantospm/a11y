// @ts-check
// The signals the gate stops its stack on, and the exit code a shell reports for a process ended by one. Built-ins only.
import { constants } from 'node:os';

/** @type {readonly NodeJS.Signals[]} */
export const HANDLED_SIGNALS = Object.freeze(['SIGHUP', 'SIGINT', 'SIGTERM']);

/** @param {NodeJS.Signals} sig a name in HANDLED_SIGNALS @returns {number} */
export const signalExitCode = (sig) => 128 + constants.signals[/** @type {NodeJS.Signals} */ (sig)];

/**
 * Runs `fn({ isStopping })` with HANDLED_SIGNALS handled: the first signal runs `cleanup(sig)` once (awaited; a failing cleanup still
 * exits), then `exit(signalExitCode(sig))`. Repeats are ignored, so a terminal's Ctrl-C and a parent's forward can't cut the cleanup short.
 * Handlers go away when `fn` settles, unless a signal is already stopping (they keep swallowing repeats until the exit).
 * @template T
 * @param {(scope: { isStopping: () => boolean }) => Promise<T> | T} fn
 * @param {{ cleanup: (sig: NodeJS.Signals) => unknown, exit?: (code: number) => unknown }} opts
 * @returns {Promise<T>}
 */
export async function withSignalScope(fn, { cleanup, exit = process.exit }) {
  let stopping = false;
  /** @param {NodeJS.Signals} sig */
  const onSignal = (sig) => {
    if (stopping) return;
    stopping = true;
    Promise.resolve().then(() => cleanup(sig)).catch(() => {}).finally(() => { off(); exit(signalExitCode(sig)); });
  };
  const handlers = HANDLED_SIGNALS.map((sig) => /** @type {const} */ ([sig, () => onSignal(sig)]));
  const off = () => { for (const [sig, h] of handlers) process.off(sig, h); };
  for (const [sig, h] of handlers) process.on(sig, h);
  try { return await fn({ isStopping: () => stopping }); } finally { if (!stopping) off(); }
}
