import { createHash } from 'node:crypto';

/** Stable finding id: sha1 of `flow|checkpoint|rule|target` (docs/decisions.md, Findings). */
export function fingerprint({ flow, checkpoint, rule, target }) {
  return createHash('sha1').update([flow, checkpoint, rule, target].join('|')).digest('hex');
}
