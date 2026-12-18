// Preloaded into Node processes the gate starts (node --import): moves `Date` to A11Y_CLOCK and lets it keep running.
// The offset is measured from A11Y_CLOCK_SINCE (when the gate started), so a restarted process does not jump back.
import { shiftDate } from './clock-date.mjs';

const target = Date.parse(process.env.A11Y_CLOCK ?? '');
if (!Number.isNaN(target)) {
  const since = Number(process.env.A11Y_CLOCK_SINCE);
  shiftDate(target - (Number.isFinite(since) && process.env.A11Y_CLOCK_SINCE ? since : Date.now()));
}
