// The pure engine (SPEC sections 3-5): evaluate(card, world, now).
// No I/O, no clock, no randomness, no mutation of inputs, no dependence on the host time zone.
import { hashOf } from "./hash.js";
import { parseInstant } from "./instant.js";
import { makeWorldReader, buildChangelogIndex } from "./worldReader.js";
import { classifySupport, malformedKey, REASON_HANDLERS } from "./supports.js";
import { REASON_CODES, STATES, SUPPORT_KINDS } from "./constants.js";

export { canonicalJson } from "./canonicalJson.js";

// Values read (SPEC 5 `values`), collected for every card regardless of the final state.
function collectReadValues(read, defectKey, classified, defectFixVersions) {
  const issues = Object.create(null);
  const versions = Object.create(null);
  const recordIssue = (key) => {
    if (typeof key !== "string") return;
    const iss = read.issue(key);
    issues[key] = iss
      ? { done: iss.done === true, fixVersions: Array.isArray(iss.fixVersions) ? iss.fixVersions.slice() : [] }
      : null;
  };
  const recordVersion = (name) => {
    if (typeof name !== "string") return;
    const ver = read.version(name);
    versions[name] = ver ? { released: ver.released === true } : null;
  };
  recordIssue(defectKey);
  for (const s of classified) {
    if (s?.kind === SUPPORT_KINDS.DONE) recordIssue(s.key);
    else if (s?.kind === SUPPORT_KINDS.FIX_IN) recordVersion(s.version);
  }
  for (const v of defectFixVersions) recordVersion(v);
  return { issues, versions };
}

// Reasons in support order; unreadable keys de-duplicated at their first position (SPEC 4).
function reasonsFor(supports, classified, env) {
  const reasons = [];
  const unreadableSeen = new Set();
  let anyUnreadable = false;
  const out = {
    reason: (r) => reasons.push(r),
    unreadable: (key) => {
      anyUnreadable = true;
      if (unreadableSeen.has(key)) return;
      unreadableSeen.add(key);
      reasons.push({ code: REASON_CODES.UNREADABLE, key });
    },
  };
  for (let i = 0; i < supports.length; i++) {
    const s = classified[i];
    // Not one of the three kinds, or its reference is missing or invalid: it cannot be checked.
    if (s === null) out.unreadable(malformedKey(supports[i]));
    else REASON_HANDLERS[s.kind](s, env, out);
  }
  return { reasons, anyUnreadable };
}

// Precedence (SPEC 3), first match wins.
function resolveState(card, env, reasons, anyUnreadable) {
  if (card?.withdrawn === true) return { state: STATES.WITHDRAWN };
  let fixedIn;
  if (env.defect && env.defect.done === true) {
    fixedIn = env.defectFixVersions.find((v) => env.read.version(v)?.released === true);
  }
  if (fixedIn !== undefined) return { state: STATES.FIXED, fixedIn };
  if (card?.owner === null) return { state: STATES.NO_OWNER };
  if (anyUnreadable) return { state: STATES.CHECKING };
  if (reasons.length > 0) return { state: STATES.NEEDS_DECISION };
  return { state: STATES.HOLDING };
}

export function evaluate(card, world, now) {
  const nowT = parseInstant(now);
  if (nowT === null) throw new TypeError("evaluate: `now` must be an ISO-8601 instant with a zone");

  const read = makeWorldReader(world);
  const givenSupports = card?.restsOn; // hashed exactly as given (SPEC 5)
  const supports = Array.isArray(givenSupports) ? givenSupports : [];
  const classified = supports.map(classifySupport);
  const defectKey = typeof card?.defect === "string" ? card.defect : null;
  const defect = read.issue(defectKey);
  const defectFixVersions = defect && Array.isArray(defect.fixVersions) ? defect.fixVersions : [];

  const values = collectReadValues(read, defectKey, classified, defectFixVersions);
  const indexes = new Map();
  const changelogOf = (key, iss) => {
    if (!indexes.has(key)) indexes.set(key, buildChangelogIndex(iss.changelog));
    return indexes.get(key);
  };
  const env = { read, defect, defectKey, defectFixVersions, nowT, changelogOf };
  const { reasons, anyUnreadable } = reasonsFor(supports, classified, env);
  const { state, fixedIn } = resolveState(card, env, reasons, anyUnreadable);

  const keepsReasons = state === STATES.CHECKING || state === STATES.NEEDS_DECISION;
  const result = { state, reasons: keepsReasons ? reasons : [] };
  if (state === STATES.FIXED) result.fixedIn = fixedIn;
  result.evaluatedAt = now;
  result.hash = hashOf({ supports: givenSupports, values, state });
  return result;
}
