// Small HTTP helpers shared by the gate's stack and the walk.

export const STACK_TIMEOUT_MS = 120_000;

/** Polls `url` until it answers 2xx or 3xx (any HTTP status with `anyStatus`). Throws (with the last problem) after `timeoutMs`. */
export async function waitForUrl(url, { timeoutMs = STACK_TIMEOUT_MS, intervalMs = 250, abortIf, anyStatus = false } = {}) {
  const end = Date.now() + timeoutMs;
  let last = 'no answer';
  for (;;) {
    const why = abortIf?.(); // e.g. the process we are waiting for has already exited
    if (why) throw new Error(why);
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.min(5000, Math.max(500, end - Date.now()))) });
      if (anyStatus || (res.status >= 200 && res.status < 400)) return;
      last = `answered ${res.status}`;
    } catch (e) { last = e.cause?.code ?? e.message; }
    if (Date.now() >= end) throw new Error(`${last} at ${url} after ${Math.round(timeoutMs / 1000)} s`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** True when something already answers `url` (any HTTP response). */
export async function answers(url) {
  try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; }
}
