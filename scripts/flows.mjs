// Shared rules for flows that run `after` a setup flow (used by the config validator and the walk).

/**
 * The ids of `flowId` and the setup flows it runs after, nearest first: [flowId, its setup, that one's setup, ...].
 * `byId` maps flow id → flow. Throws on an unknown setup flow (`code: 'unknown'`) or a cycle (`code: 'cycle'`).
 */
export function afterChain(flowId, byId) {
  const chain = [flowId];
  for (let f = byId.get(flowId); f?.after;) {
    const next = byId.get(f.after);
    if (!next) throw Object.assign(new Error(`Flow "${f.id}" runs after "${f.after}", which is not in the config`), { code: 'unknown' });
    if (chain.includes(next.id)) throw Object.assign(new Error(`Flows run after each other in a cycle: ${[...chain, next.id].join(' -> ')}`), { code: 'cycle' });
    chain.push(next.id);
    f = next;
  }
  return chain;
}
