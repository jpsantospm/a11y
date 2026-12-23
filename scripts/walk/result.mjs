// @ts-check
// The walk's result contract: how a walk's return value is read, and when it is valid.
import { failureText } from './steps.mjs';

/**
 * @typedef {{ flow: string, findings: import('../findings.mjs').Finding[], checkpoints: string[], errors?: string[], snapshots?: import('./snapshot.mjs').SnapshotResult[], orphans?: string[], html?: { name: string, content: string }[], notes?: import('./scroll-notes.mjs').ScrollNote[] }} FlowResult
 *   One flow's walk: its findings, the checkpoints scanned, the errors that stopped it, the snapshot files it matched or wrote, orphan snapshot files and the rendered HTML.
 * @typedef {{ state?: string | null, flows: string[], count?: number, error?: string, skipped?: boolean }} Group  One data state of a managed walk: the flow ids it walked and the error that stopped it.
 * @typedef {FlowResult[] | { results?: FlowResult[], groups?: Group[], warnings?: string[] }} WalkReturn  What a walk returns (see `asWalk`).
 * @typedef {{ results?: FlowResult[], groups: Group[], warnings: string[] }} Walk  A normalised walk (see `asWalk`); `results` is missing when the walk returned something else.
 */

/** A walk returns the results (unmanaged) or { results, groups } (managed, per data state).
 * @param {WalkReturn} w @returns {Walk} */
export const asWalk = (w) => (Array.isArray(w) ? { results: w, groups: [], warnings: [] } : { results: w?.results, groups: w?.groups ?? [], warnings: w?.warnings ?? [] });

/** Problems of one normalised walk ({ results, groups }): a failed group, a flow with errors, no findings list or no scan checkpoint; with `flows` (the ids asked for), also a flow that returned no result. Throws when the walk returned no flows.
 * @param {Walk} walk
 * @param {{ flows?: string[] }} [opts]
 * @returns {string[]}
 */
export function walkProblems({ results, groups }, { flows } = {}) {
  const problems = groups.flatMap((g) => (g.error ? [g.error] : []));
  if (!Array.isArray(results) || (!results.length && !problems.length)) throw new Error('the walk returned no flows');
  for (const r of results) {
    const alsoLocales = r.flow.includes('@') ? '' : ` (it also walks the locale runs \`${r.flow}\` lists, if any; the plain run cannot be selected alone)`;
    const look = `run \`a11y walk --flow ${r.flow}\`${alsoLocales} and open its summary.md in the evidence folder for what it reached`;
    if (r.errors?.length) problems.push(...r.errors.map((e, i) => `${r.flow}: ${failureText(e)}${i ? '' : `\n    ${look}`}`));
    else if (!Array.isArray(r.findings)) problems.push(`the walk of "${r.flow}" returned no findings list`);
    else if (!r.checkpoints?.length) problems.push(`the walk of "${r.flow}" reached no scan checkpoint: ${look}`);
  }
  const got = new Set(results.map((r) => r.flow));
  for (const id of flows ?? []) if (!got.has(id)) problems.push(`no result for flow "${id}"`);
  return problems;
}
