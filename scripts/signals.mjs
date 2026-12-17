// The signals the gate stops its stack on, and the exit code a shell reports for a process ended by one. Built-ins only.
import { constants } from 'node:os';

export const HANDLED_SIGNALS = Object.freeze(['SIGHUP', 'SIGINT', 'SIGTERM']);

export const signalExitCode = (sig) => 128 + constants.signals[sig];

/**
 * Runs `fn({ isStopping })` with HANDLED_SIGNALS handled: the first signal runs `cleanup(sig)` once (awaited; a failing cleanup still
 * exits), then `exit(signalExitCode(sig))`. Repeats are ignored, so a terminal's Ctrl-C and a parent's forward can't cut the cleanup short.
 * Handlers go away when `fn` settles, unless a signal is already stopping (they keep swallowing repeats until the exit).
 */
export async function withSignalScope(fn, { cleanup, exit = process.exit }) {
  let stopping = false;
  const onSignal = (sig) => {
    if (stopping) return;
    stopping = true;
    Promise.resolve().then(() => cleanup(sig)).catch(() => {}).finally(() => { exit(signalExitCode(sig)); off(); });
  };
  const handlers = HANDLED_SIGNALS.map((sig) => [sig, () => onSignal(sig)]);
  const off = () => { for (const [sig, h] of handlers) process.off(sig, h); };
  for (const [sig, h] of handlers) process.on(sig, h);
  try { return await fn({ isStopping: () => stopping }); } finally { if (!stopping) off(); }
}
