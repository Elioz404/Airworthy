// Supports (SPEC 4): classification and one reason handler per kind.
import { parseInstant, compareInstants } from "./instant.js";
import { isRecord } from "./worldReader.js";
import { REASON_CODES, SUPPORT_KINDS } from "./constants.js";

// A support of one of the three SPEC 4 kinds with a usable reference -> normalized; else null.
export function classifySupport(s) {
  if (!isRecord(s)) return null;
  if (s.kind === SUPPORT_KINDS.DONE) return typeof s.key === "string" ? { kind: s.kind, key: s.key } : null;
  if (s.kind === SUPPORT_KINDS.FIX_IN) {
    return typeof s.version === "string" ? { kind: s.kind, version: s.version } : null;
  }
  if (s.kind === SUPPORT_KINDS.DUE) {
    const t = parseInstant(s.at);
    return t ? { kind: s.kind, at: s.at, t } : null;
  }
  return null;
}

// Key reported for a support that cannot be checked: its own reference when that is a string.
export function malformedKey(s) {
  if (!isRecord(s)) return null;
  const ref = s.kind === SUPPORT_KINDS.FIX_IN ? s.version : s.kind === SUPPORT_KINDS.DUE ? s.at : s.key;
  return typeof ref === "string" ? ref : null;
}

const fromEntry = (e, field) => (e ? (e[field] ?? null) : null);

// Each handler pushes reasons through `out` = {reason(r), unreadable(key)}.
// `env` = {read, defect, defectKey, defectFixVersions, nowT, changelogOf(key, issue)}.
export const REASON_HANDLERS = Object.freeze({
  [SUPPORT_KINDS.DONE](s, env, out) {
    const iss = env.read.issue(s.key);
    if (!iss) return out.unreadable(s.key);
    if (iss.done === true) return;
    const e = env.changelogOf(s.key, iss).leftDone();
    out.reason({ code: REASON_CODES.LEFT_DONE, key: s.key, actor: fromEntry(e, "actor"), at: fromEntry(e, "at") });
  },
  [SUPPORT_KINDS.FIX_IN](s, env, out) {
    if (!env.defect) return out.unreadable(env.defectKey);
    const V = s.version;
    if (!env.defectFixVersions.includes(V)) {
      const e = env.changelogOf(env.defectKey, env.defect).fixMovedFrom(V);
      out.reason({
        code: REASON_CODES.FIX_MOVED,
        from: V,
        to: fromEntry(e, "to"),
        actor: fromEntry(e, "actor"),
        at: fromEntry(e, "at"),
      });
    }
    const ver = env.read.version(V);
    if (!ver) out.unreadable(V);
    else if (ver.released === true && env.defect.done !== true) {
      out.reason({ code: REASON_CODES.RELEASED_WITHOUT_FIX, version: V });
    }
  },
  [SUPPORT_KINDS.DUE](s, env, out) {
    if (compareInstants(env.nowT, s.t) >= 0) out.reason({ code: REASON_CODES.PAST_DUE, at: s.at });
  },
});
