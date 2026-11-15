// World access (SPEC 5): readable iff present and not listed in `world.unreadable`.
// A `world.unreadable` that is present but not an array cannot be interpreted, so nothing is
// readable (fail closed: CHECKING, never a silent HOLDING). Issue keys and version names share
// one namespace, as `world.unreadable` itself does (SPEC 6).
import { parseInstant, compareInstants } from "./instant.js";
import { DONE_STATUS_NAME } from "./constants.js";

export const hasOwn = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
export const isRecord = (o) => o !== null && typeof o === "object" && !Array.isArray(o);

export function makeWorldReader(world) {
  const issues = isRecord(world?.issues) ? world.issues : {};
  const versions = isRecord(world?.versions) ? world.versions : {};
  const rawUnreadable = world?.unreadable;
  const allUnreadable = rawUnreadable != null && !Array.isArray(rawUnreadable);
  const unreadable = new Set(Array.isArray(rawUnreadable) ? rawUnreadable : []);
  const get = (table, key) => {
    if (allUnreadable || typeof key !== "string" || !hasOwn(table, key) || unreadable.has(key)) return null;
    const v = table[key];
    return isRecord(v) ? v : null;
  };
  return {
    issue: (key) => get(issues, key),
    version: (name) => get(versions, name),
  };
}

// Changelog index, built once per issue. LAST matching entry (SPEC 4): latest `at` by instant;
// the same `at` is broken by array order (the later index wins). An entry whose `at` is not an
// instant sorts before every entry that has one (deterministic, host-independent).
export function buildChangelogIndex(changelog) {
  const list = Array.isArray(changelog) ? changelog : [];
  let leftDone = null;
  let leftDoneT = null;
  const fixFrom = new Map(); // from version -> {e, t}
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!isRecord(e)) continue;
    if (e.field === "status" && e.from === DONE_STATUS_NAME && e.to !== DONE_STATUS_NAME) {
      const t = parseInstant(e.at);
      if (leftDone === null || compareInstants(t, leftDoneT) >= 0) {
        leftDone = e;
        leftDoneT = t;
      }
    } else if (e.field === "fixVersion" && typeof e.from === "string") {
      const t = parseInstant(e.at);
      const cur = fixFrom.get(e.from);
      if (cur === undefined || compareInstants(t, cur.t) >= 0) fixFrom.set(e.from, { e, t });
    }
  }
  return {
    leftDone: () => leftDone,
    fixMovedFrom: (v) => fixFrom.get(v)?.e ?? null,
  };
}
