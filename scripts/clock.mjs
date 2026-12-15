// Pin the time: resolve a local date-time in an IANA zone to a UTC instant, build the env for Node
// processes the gate starts, and open browser contexts with the same clock.
import { fileURLToPath } from 'node:url';

export const TIME_PATTERN = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/;

const wallClock = (t, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};

/** The UTC instant (a Date) at which `time` (local, no offset) is the wall-clock time in `timeZone`. Throws on a bad time or zone. */
export function instantIn(time, timeZone) {
  const m = TIME_PATTERN.exec(time);
  if (!m) throw new Error(`time "${time}" is not a local date-time like 2026-12-02T10:00:00`);
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) throw new Error(`time "${time}" is not a real date-time`);
  try {
    const offsetAt = (t) => wallClock(t, timeZone) - Math.floor(t / 1000) * 1000;
    return new Date(guess - offsetAt(guess - offsetAt(guess)));
  } catch (e) {
    if (e instanceof RangeError) throw new Error(`timeZone "${timeZone}" is not a valid IANA time zone`);
    throw e;
  }
}

/** Env that pins a Node process to `clock` (the time keeps moving). Nothing when there is no clock. */
export function clockEnv(clock, base = process.env) {
  if (!clock) return {};
  const preload = fileURLToPath(new URL('./clock-preload.mjs', import.meta.url));
  const option = `--import "${preload}"`;
  return {
    TZ: clock.timeZone,
    A11Y_CLOCK: instantIn(clock.time, clock.timeZone).toISOString(),
    NODE_OPTIONS: base.NODE_OPTIONS ? `${base.NODE_OPTIONS} ${option}` : option,
  };
}

/** A browser context in the pinned zone with the clock installed before any page loads. */
export async function newContext(browser, options, clock) {
  const context = await browser.newContext({ ...options, ...(clock ? { timezoneId: clock.timeZone } : {}) });
  if (clock) await context.clock.install({ time: instantIn(clock.time, clock.timeZone) });
  return context;
}
