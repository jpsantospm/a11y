// Triage: pick the a11y track from three answers. Pure, no I/O.
// Rules: references/triage.md.

import { runIfMain } from '../cli.mjs';

const AUDIENCES = ['public', 'business', 'staff'];
const OPERATORS = ['private', 'public-body'];
export const EU_MEMBERS = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

/** Derived, never asked: markets include EU or an EU member code AND the audience includes the public. */
export function deriveEuConsumers(markets = [], audience = []) {
  return audience.includes('public') && markets.some((m) => m === 'EU' || EU_MEMBERS.includes(m));
}

const hasEuMarket = (markets) => markets.some((m) => m === 'EU' || EU_MEMBERS.includes(m));

/**
 * @param {{audience: string[], operator: 'private'|'public-body', markets?: string[], resold?: boolean}} a
 * @returns {{track: 'full'|'middle'|'light', reasons: string[]}}
 */
export function decideTrack({ audience, operator, markets = [], resold = false } = {}) {
  if (!Array.isArray(audience) || audience.length === 0 || !audience.every((x) => AUDIENCES.includes(x))) {
    throw new Error(`audience must be a non-empty list of: ${AUDIENCES.join(', ')}`);
  }
  if (!OPERATORS.includes(operator)) throw new Error(`operator must be one of: ${OPERATORS.join(', ')}`);

  const reasons = [];
  if (operator === 'public-body') {
    reasons.push(hasEuMarket(markets)
      ? 'Run by a public body in the EU: Directive (EU) 2016/2102 applies, intranets and extranets published or substantially revised after 23 September 2019 included. Public bodies never get Light.'
      : 'Run by a public body: public-sector accessibility law in your market applies; check it. Public bodies never get Light.');
    return { track: 'full', reasons };
  }
  if (audience.includes('public')) {
    reasons.push('Used by the general public: the strongest track applies.');
    if (deriveEuConsumers(markets, audience)) reasons.push('Offered to EU consumers: the European Accessibility Act may apply.');
    if (markets.includes('BR')) reasons.push('Offered in Brazil: LBI art. 63 may apply if the company has a seat or commercial representation there.');
    return { track: 'full', reasons };
  }
  if (resold) {
    reasons.push('Resold or white-labelled to consumers (B2B2C): the end users are the public, so Full.');
    return { track: 'full', reasons };
  }
  if (audience.includes('business')) {
    reasons.push('Used by business customers: contracts and tenders may require EN 301 549.');
    return { track: 'middle', reasons };
  }
  reasons.push("A private company's internal tool for its own staff.");
  return { track: 'light', reasons };
}

/** True when the decision is over 12 months old, missing or not a date. */
export function isTriageStale(decidedOn, today) {
  const d = Date.parse(decidedOn);
  const n = Date.parse(today);
  if (Number.isNaN(d) || Number.isNaN(n)) return true;
  const limit = new Date(d);
  limit.setUTCFullYear(limit.getUTCFullYear() + 1);
  return n > limit.getTime();
}

// CLI: node triage.mjs --audience public,business --operator private --markets PT,ES [--resold yes] [--decided-on YYYY-MM-DD]
// Prints {track, reasons, stale}; stale is null when --decided-on is not given. Exit 1 on invalid input.
export function main(argv = process.argv.slice(2)) {
  const get = (name) => { const i = argv.indexOf(`--${name}`); return i === -1 ? undefined : argv[i + 1]; };
  try {
    const { track, reasons } = decideTrack({
      audience: (get('audience') ?? '').split(',').map((x) => x.trim()).filter(Boolean),
      operator: get('operator'),
      markets: (get('markets') ?? '').split(',').map((x) => x.trim()).filter(Boolean),
      resold: get('resold') === 'yes',
    });
    const decidedOn = get('decided-on');
    const stale = decidedOn === undefined ? null : isTriageStale(decidedOn, new Date().toISOString().slice(0, 10));
    console.log(JSON.stringify({ track, reasons, stale }, null, 2));
    return 0;
  } catch (e) {
    console.error(e.message);
    return 1;
  }
}

runIfMain(import.meta.url, main, { prefix: 'a11y triage: ' });
