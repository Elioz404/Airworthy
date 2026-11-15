// In-memory stand-in for the `kvs` object of @forge/kvs: get/set/delete, batchGet/batchDelete
// (at most 20 keys, like the platform), prefix query with cursor pagination, and transactions
// applied all-or-nothing. Counts calls so tests can check how a path reads storage.
export function makeMemoryKvs() {
  const store = new Map();
  const clone = (v) => (v === undefined ? undefined : structuredClone(v));
  const calls = { get: 0, batchGet: 0, batchDelete: 0 };
  const BATCH_MAX = 20;
  const kvs = {
    store,
    calls,
    async get(key) {
      calls.get++;
      return clone(store.get(key));
    },
    async batchGet(items) {
      calls.batchGet++;
      if (items.length > BATCH_MAX) throw new Error("batchGet: too many keys");
      const successfulKeys = items.filter(({ key }) => store.has(key)).map(({ key }) => ({ key, value: clone(store.get(key)) }));
      return { successfulKeys, failedKeys: [] };
    },
    async batchDelete(items) {
      calls.batchDelete++;
      if (items.length > BATCH_MAX) throw new Error("batchDelete: too many keys");
      for (const { key } of items) store.delete(key);
      return { successfulKeys: items.map(({ key }) => ({ key })), failedKeys: [] };
    },
    async set(key, value) {
      store.set(key, clone(value));
    },
    async delete(key) {
      store.delete(key);
    },
    query() {
      const q = { prefix: "", limit: 20, cursor: 0 };
      const builder = {
        where(_field, clause) {
          q.prefix = clause.values[0];
          return builder;
        },
        limit(n) {
          q.limit = n;
          return builder;
        },
        cursor(c) {
          q.cursor = Number(c);
          return builder;
        },
        async getMany() {
          const keys = [...store.keys()].filter((k) => k.startsWith(q.prefix)).sort();
          const page = keys.slice(q.cursor, q.cursor + q.limit);
          const next = q.cursor + q.limit < keys.length ? String(q.cursor + q.limit) : undefined;
          return { results: page.map((key) => ({ key, value: clone(store.get(key)) })), nextCursor: next };
        },
      };
      return builder;
    },
    transact() {
      const ops = [];
      const tx = {
        set(key, value) {
          ops.push(["set", key, clone(value)]);
          return tx;
        },
        delete(key) {
          ops.push(["delete", key]);
          return tx;
        },
        async execute() {
          for (const [op, key, value] of ops) op === "set" ? store.set(key, value) : store.delete(key);
        },
      };
      return tx;
    },
  };
  return kvs;
}
