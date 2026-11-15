// Grouping rule for the move log (SPEC 8.2). Returns a new log; the input is not mutated.
import { LIMITS, MOVE_CAUSE } from "./constants.js";
import { msBetween } from "./instant.js";
import { releasedRecently, withinWindow } from "./silentMove.js";

const later = (a, b) => ((msBetween(a, b) ?? 0) > 0 ? b : a);

/**
 * @param {{actor, version, firstAt, lastAt, keys: string[], cause}[]} log newest last
 * @param {{actor:string|null, version:string, at:string, key:string}} move
 * @param {{version:string, at:string}[]} recentReleases
 */
export function groupMove(log, move, recentReleases) {
  const afterRelease = releasedRecently(move.version, move.at, recentReleases);
  const index = log.findIndex((e) =>
    afterRelease
      ? e.cause === MOVE_CAUSE.RELEASE && e.version === move.version
      : e.cause === MOVE_CAUSE.MANUAL && e.actor === move.actor && withinWindow(e.firstAt, move.at),
  );
  if (index === -1) {
    const entry = {
      actor: move.actor,
      version: move.version,
      firstAt: move.at,
      lastAt: move.at,
      keys: [move.key],
      cause: afterRelease ? MOVE_CAUSE.RELEASE : MOVE_CAUSE.MANUAL,
    };
    return [...log, entry].slice(-LIMITS.MOVE_LOG_SIZE);
  }
  const e = log[index];
  const joined = {
    ...e,
    lastAt: later(e.lastAt, move.at),
    keys: e.keys.includes(move.key) ? e.keys : [...e.keys, move.key],
  };
  return log.map((x, i) => (i === index ? joined : x));
}
