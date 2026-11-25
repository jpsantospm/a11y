// Triage: pick the a11y track from three answers. Pure, no I/O.
// Rules live in docs/decisions.md § Triage and references/triage.md.

const AUDIENCES = ['public', 'business', 'staff'];
const OPERATORS = ['private', 'public-body'];

/**
 * @param {{audience: string[], operator: 'private'|'public-body', euConsumers?: boolean, resold?: boolean}} a
 * @returns {{track: 'full'|'middle'|'light', reasons: string[]}}
 */
export function decideTrack({ audience, operator, euConsumers = false, resold = false } = {}) {
  if (!Array.isArray(audience) || audience.length === 0 || !audience.every((x) => AUDIENCES.includes(x))) {
    throw new Error(`audience must be a non-empty list of: ${AUDIENCES.join(', ')}`);
  }
  if (!OPERATORS.includes(operator)) throw new Error(`operator must be one of: ${OPERATORS.join(', ')}`);

  const reasons = [];
  if (operator === 'public-body') {
    reasons.push('Run by a public body: Directive 2016/2102 covers its sites and apps, intranets and extranets included. Public bodies never get Light.');
    return { track: 'full', reasons };
  }
  if (audience.includes('public')) {
    reasons.push('Used by the general public: the strongest track applies.');
    if (euConsumers) reasons.push('Offered to EU consumers: the European Accessibility Act may apply.');
    return { track: 'full', reasons };
  }
  if (resold) {
    reasons.push('Resold or white-labelled to consumers (B2B2C): the end users are the public, so Full.');
    return { track: 'full', reasons };
  }
  if (audience.includes('business')) {
    reasons.push('Used by business customers: check contracts and tenders (EN 301 549 is often required in them).');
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
