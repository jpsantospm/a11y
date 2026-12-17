// The walk's result contract: how a walk's return value is read, and when it is valid.

/** A walk returns the results (unmanaged) or { results, groups } (managed, per data state). */
export const asWalk = (w) => (Array.isArray(w) ? { results: w, groups: [] } : { results: w?.results, groups: w?.groups ?? [] });

/** Problems of one normalised walk ({ results, groups }): a failed group, a flow with errors, no findings list or no scan checkpoint; with `flows` (the ids asked for), also a flow that returned no result. Throws when the walk returned no flows. */
export function walkProblems({ results, groups }, { flows } = {}) {
  const problems = groups.filter((g) => g.error).map((g) => g.error);
  if (!Array.isArray(results) || (!results.length && !problems.length)) throw new Error('the walk returned no flows');
  for (const r of results) {
    const look = `run \`a11y walk --flow ${r.flow}\` and open its summary.md in the evidence folder to see the step`;
    if (r.errors?.length) problems.push(...r.errors.map((e, i) => `${r.flow}: ${e}${i ? '' : `\n    ${look}`}`));
    else if (!Array.isArray(r.findings)) problems.push(`the walk of "${r.flow}" returned no findings list`);
    else if (!r.checkpoints?.length) problems.push(`the walk of "${r.flow}" reached no scan checkpoint: ${look}`);
  }
  const got = new Set(results.map((r) => r.flow));
  for (const id of flows ?? []) if (!got.has(id)) problems.push(`the second walk returned no result for flow "${id}"`);
  return problems;
}
