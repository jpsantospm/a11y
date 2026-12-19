// Small HTTP helpers shared by the gate's stack and the walk.

export const STACK_TIMEOUT_MS = 120_000;

const REDIRECT_LOOP = /redirect/i; // undici: `fetch failed`, cause "redirect count exceeded"

/** The first hop of a redirect loop (`307 → /en/404`), read once without following redirects; null when it does not redirect. */
async function firstHop(url) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2000) });
    const to = res.headers.get('location');
    return res.status >= 300 && res.status < 400 && to ? `${res.status} → ${to}` : null;
  } catch { return null; }
}

/**
 * Polls `url` until it answers 2xx or 3xx after following redirects (any HTTP status with `anyStatus`). Throws after `timeoutMs`
 * with the last problem; `error.kind` says which: 'redirect-loop' (the redirects never end; the message names the first hop),
 * 'status' (an HTTP error status) or 'no-answer' (nothing answered, or the process we waited for exited).
 */
export async function waitForUrl(url, { timeoutMs = STACK_TIMEOUT_MS, intervalMs = 250, abortIf, anyStatus = false } = {}) {
  const end = Date.now() + timeoutMs;
  let last = 'no answer', kind = 'no-answer';
  for (;;) {
    const why = abortIf?.(); // e.g. the process we are waiting for has already exited
    if (why) throw Object.assign(new Error(why), { kind: 'no-answer' });
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(Math.min(5000, Math.max(500, end - Date.now()))) });
      if (anyStatus || (res.status >= 200 && res.status < 400)) return;
      last = `answered ${res.status}`; kind = 'status';
    } catch (e) {
      kind = REDIRECT_LOOP.test(e.cause?.message ?? '') ? 'redirect-loop' : 'no-answer';
      last = e.cause?.code ?? e.cause?.message ?? e.message;
    }
    if (Date.now() >= end) {
      const hop = kind === 'redirect-loop' ? await firstHop(url) : null;
      const problem = kind === 'redirect-loop' ? `redirect loop at ${url}${hop ? ` (${hop})` : ''}` : `${last} at ${url}`;
      throw Object.assign(new Error(`${problem} after ${Math.round(timeoutMs / 1000)} s`), { kind });
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

/** True when something already answers `url` (any HTTP response). */
export async function answers(url) {
  try { await fetch(url, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; }
}
