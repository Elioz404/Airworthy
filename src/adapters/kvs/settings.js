// Settings on Forge KVS: ship policy, simulated clock days and whether the project is written to
// the Teamwork Graph (one each per project),
// example-project manifest (with the setup's progress), reconcile cursor and the last prune time.
import { DEFAULT_POLICY } from "../../domain/constants.js";
import { KEYS } from "./keys.js";

/**
 * One settings object serves one invocation (composition root). The simulated days of a project
 * are read at most once per invocation: every evaluation asks for them, and a change made in the
 * same invocation goes through `saveClockOffset`, which keeps the kept value current.
 * @param {{kvs}} deps
 */
export function makeSettings({ kvs }) {
  const clockOffsets = new Map(); // projectId -> pending days
  const readClockOffset = async (projectId) => {
    const stored = await kvs.get(KEYS.clockOffset(projectId));
    return Number.isInteger(stored?.days) && stored.days > 0 ? stored.days : 0;
  };
  return {
    getPolicy: async (projectId) =>
      (await kvs.get(KEYS.policy(projectId))) ?? { labels: [...DEFAULT_POLICY.labels], components: [...DEFAULT_POLICY.components] },
    savePolicy: (projectId, policy) => kvs.set(KEYS.policy(projectId), policy),
    // Whole simulated days ("Advance clock"); 0 means the real clock and deletes the key.
    getClockOffset: (projectId) => {
      if (!clockOffsets.has(projectId)) {
        const pending = readClockOffset(projectId);
        clockOffsets.set(projectId, pending);
        pending.catch(() => clockOffsets.delete(projectId)); // a failed read is not kept
      }
      return clockOffsets.get(projectId);
    },
    saveClockOffset: async (projectId, days) => {
      clockOffsets.delete(projectId);
      await (days > 0 ? kvs.set(KEYS.clockOffset(projectId), { days }) : kvs.delete(KEYS.clockOffset(projectId)));
      clockOffsets.set(projectId, Promise.resolve(days > 0 ? days : 0));
    },
    // Teamwork Graph (layer 2): off unless an admin of the project turns it on.
    getGraphPublishing: async (projectId) => (await kvs.get(KEYS.graphProject(projectId)))?.publish === true,
    saveGraphPublishing: (projectId, publish, by, at) =>
      publish ? kvs.set(KEYS.graphProject(projectId), { publish: true, by, at }) : kvs.delete(KEYS.graphProject(projectId)),
    /** Deletes the policy, simulated clock and Teamwork Graph choice of a project. */
    clearProject: async (projectId) => {
      clockOffsets.delete(projectId);
      for (const key of [KEYS.policy(projectId), KEYS.clockOffset(projectId), KEYS.graphProject(projectId)]) await kvs.delete(key);
    },
    getExample: async (projectKey) => (await kvs.get(KEYS.example(projectKey))) ?? null,
    saveExample: (projectKey, manifest) =>
      manifest === null ? kvs.delete(KEYS.example(projectKey)) : kvs.set(KEYS.example(projectKey), manifest),
    getCursor: async () => (await kvs.get(KEYS.cursor())) ?? null,
    saveCursor: (cursor) => (cursor === null ? kvs.delete(KEYS.cursor()) : kvs.set(KEYS.cursor(), cursor)),
    getLastPrune: async () => (await kvs.get(KEYS.lastPrune())) ?? null,
    saveLastPrune: (at) => kvs.set(KEYS.lastPrune(), at),
  };
}
