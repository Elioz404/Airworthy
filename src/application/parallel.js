// Bounded parallelism for independent port calls (cache writes): at most `limit` in flight,
// started in input order, so a large batch neither runs one call at a time nor floods Jira.
export const IN_FLIGHT = 4;

/** Runs `fn(item)` for every item, at most `limit` at a time; resolves when all are settled. */
export async function forEachLimited(items, fn, limit = IN_FLIGHT) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
