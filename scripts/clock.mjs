// Pin the time: resolve a local date-time in an IANA zone to a UTC instant, build the env for Node
// processes the gate starts, and open browser contexts with the same clock.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shiftDate } from './clock-date.mjs';

const TIME_PATTERN = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d))?$/;
const PRELOAD = fileURLToPath(new URL('./clock-preload.mjs', import.meta.url));
const DAY = 86400000;

const wallClock = (t, timeZone) => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(t));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
};

/** The canonical name of `timeZone` (for example "europe/lisbon" -> "Europe/Lisbon", the link "US/Eastern" -> "America/New_York"). Throws for a UTC offset or a name `Intl` does not know. */
export function canonicalZone(timeZone) {
  const bad = () => new Error(`timeZone "${timeZone}" is not a valid IANA time zone`);
  if (typeof timeZone !== 'string' || /^[+-]\d/.test(timeZone)) throw bad(); // an offset is not a zone: it has no DST and no name
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone;
    if (/^[+-]\d/.test(name)) throw bad();
    return name;
  } catch { throw bad(); }
}

/** The UTC instant (a Date) at which `time` (local, no offset) is the wall-clock time in `timeZone`. Throws on a bad time or zone, or a local time the zone skips or repeats. */
export function instantIn(time, timeZone) {
  const m = TIME_PATTERN.exec(time);
  if (!m) throw new Error(`time "${time}" is not a local date-time like 2026-12-02T10:00:00`);
  const [y, mo, d, h, mi, s] = m.slice(1).map((x) => Number(x ?? 0));
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) throw new Error(`time "${time}" is not a real date-time`);
  const zone = canonicalZone(timeZone);
  // The offsets in force a day either side cover any DST change; a candidate is valid when its wall clock is `time`.
  const offsets = new Set([guess - DAY, guess + DAY].map((t) => wallClock(t, zone) - t));
  const instants = [...offsets].map((o) => guess - o).filter((t) => wallClock(t, zone) === guess);
  if (instants.length === 0) throw new Error(`${time} does not exist in ${zone} (DST change); pick another time`);
  if (instants.length > 1) throw new Error(`${time} occurs twice in ${zone} (DST change); pick another time`);
  return new Date(instants[0]);
}

/** The clock with the moment the run started (`since`, in ms), so every process and context agrees on how far the pinned time has moved. */
export const anchored = (clock, since = Date.now()) => (clock ? { since, ...clock } : clock);

/** Env that pins a Node process to `clock` (the time keeps moving). Nothing when there is no clock. `base` is the env the process will otherwise get. */
export function clockEnv(clock, base = process.env, preload = PRELOAD) {
  if (!clock) return {};
  if (clock.since === undefined) throw new Error('clockEnv needs clock.since (the start time shared by every process); use anchored(clock) first');
  const zone = canonicalZone(clock.timeZone);
  const option = `--import ${pathToFileURL(preload).href}`;
  return {
    TZ: zone,
    A11Y_CLOCK: instantIn(clock.time, zone).toISOString(),
    A11Y_CLOCK_SINCE: String(clock.since),
    NODE_OPTIONS: base.NODE_OPTIONS ? `${base.NODE_OPTIONS} ${option}` : option,
  };
}

/** A browser context in the pinned zone whose pages see the pinned time (moving on, from `clock.since`) in Date and nothing else: Playwright's own clock fakes timers, rAF and performance.now too, which shifts when animations finish. */
export async function newContext(browser, options, clock) {
  const zone = clock && canonicalZone(clock.timeZone);
  const context = await browser.newContext({ ...options, ...(clock ? { timezoneId: zone } : {}) });
  if (clock) await context.addInitScript(shiftDate, instantIn(clock.time, zone).getTime() - (clock.since ?? Date.now()));
  return context;
}
