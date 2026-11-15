// Settings on Forge KVS: ship policy (one per project), example-project manifest, reconcile
// cursor and the last prune time.
import { DEFAULT_POLICY } from "../../domain/constants.js";
import { KEYS } from "./keys.js";

/** @param {{kvs}} deps */
export function makeSettings({ kvs }) {
  return {
    getPolicy: async (projectId) =>
      (await kvs.get(KEYS.policy(projectId))) ?? { labels: [...DEFAULT_POLICY.labels], components: [...DEFAULT_POLICY.components] },
    savePolicy: (projectId, policy) => kvs.set(KEYS.policy(projectId), policy),
    getExample: async (projectKey) => (await kvs.get(KEYS.example(projectKey))) ?? null,
    saveExample: (projectKey, manifest) =>
      manifest === null ? kvs.delete(KEYS.example(projectKey)) : kvs.set(KEYS.example(projectKey), manifest),
    getCursor: async () => (await kvs.get(KEYS.cursor())) ?? null,
    saveCursor: (cursor) => (cursor === null ? kvs.delete(KEYS.cursor()) : kvs.set(KEYS.cursor(), cursor)),
    getLastPrune: async () => (await kvs.get(KEYS.lastPrune())) ?? null,
    saveLastPrune: (at) => kvs.set(KEYS.lastPrune(), at),
  };
}
