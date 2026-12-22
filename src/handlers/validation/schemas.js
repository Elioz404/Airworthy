// Payload validators per resolver (ARCHITECTURE 6). Small and dependency-free: each returns
// the cleaned value or throws INVALID_INPUT. Unknown fields are rejected, so a payload can never
// carry an issue key, project or actor: those come from the Forge context only.
import { AppError, ERROR_CODES } from "../../domain/errors.js";
import { ACTIONS, DECISION_ACTIONS, LIMITS, SIMULATED_CLOCK, SUPPORT_KINDS } from "../../domain/constants.js";
import { isInstant, isIssueKey, isVersionName } from "./patterns.js";

const fail = (field) => {
  throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: field });
};
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function onlyFields(payload, allowed) {
  const value = payload ?? {};
  if (!isPlainObject(value)) fail("payload");
  for (const k of Object.keys(value)) if (!allowed.includes(k)) fail(k);
  return value;
}

const SUPPORT_RULES = {
  [SUPPORT_KINDS.DONE]: (s) => isIssueKey(s.key) && Object.keys(s).length === 2 && { kind: s.kind, key: s.key },
  [SUPPORT_KINDS.FIX_IN]: (s) => isVersionName(s.version) && Object.keys(s).length === 2 && { kind: s.kind, version: s.version },
  [SUPPORT_KINDS.DUE]: (s) => isInstant(s.at) && Object.keys(s).length === 2 && { kind: s.kind, at: s.at },
};

export function restsOn(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > LIMITS.MAX_SUPPORTS) fail("restsOn");
  return value.map((s) => {
    const rule = isPlainObject(s) ? SUPPORT_RULES[s.kind] : null;
    return (rule && rule(s)) || fail("restsOn");
  });
}

function releases(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > LIMITS.MAX_RELEASES) fail("releases");
  if (!value.every(isVersionName)) fail("releases");
  return [...new Set(value)];
}

function customerNote(value) {
  if (value === undefined) return "";
  if (typeof value !== "string") fail("customerNote");
  const trimmed = value.trim();
  if (trimmed.length > LIMITS.MAX_NOTE_LENGTH) fail("customerNote");
  return trimmed;
}

const bool = (value, field) => (typeof value === "boolean" ? value : fail(field));

function names(value, field) {
  if (!Array.isArray(value) || value.length > LIMITS.MAX_POLICY_ENTRIES) fail(field);
  if (!value.every((v) => typeof v === "string" && v.trim().length > 0 && v.length <= LIMITS.MAX_VERSION_NAME)) fail(field);
  return value;
}

export const SCHEMAS = Object.freeze({
  incoming(payload) {
    const { defect } = onlyFields(payload, ["defect"]);
    if (!isIssueKey(defect)) fail("defect");
    return { defect };
  },
  empty: (p) => (onlyFields(p, []), {}),
  ship(p) {
    const v = onlyFields(p, ["restsOn", "releases", "customerNote"]);
    return { restsOn: restsOn(v.restsOn), releases: releases(v.releases), customerNote: customerNote(v.customerNote) };
  },
  own(p) {
    const v = onlyFields(p, ["restsOn", "confirm"]);
    return { restsOn: restsOn(v.restsOn), confirm: bool(v.confirm, "confirm") };
  },
  decide(p) {
    const v = onlyFields(p, ["action", "confirm", "restsOn"]);
    if (!DECISION_ACTIONS.includes(v.action)) fail("action");
    if (v.restsOn !== undefined && v.action !== ACTIONS.KEEP) fail("restsOn");
    const out = { action: v.action, confirm: bool(v.confirm, "confirm") };
    if (v.restsOn !== undefined) out.restsOn = restsOn(v.restsOn);
    return out;
  },
  confirm(p) {
    const v = onlyFields(p, ["confirm"]);
    return { confirm: bool(v.confirm, "confirm") };
  },
  // Exactly one of {advanceDays: an allowed step} or {reset: true}.
  clock(p) {
    const v = onlyFields(p, ["advanceDays", "reset"]);
    if (v.reset !== undefined) {
      if (v.reset !== true || v.advanceDays !== undefined) fail("reset");
      return { reset: true };
    }
    if (!SIMULATED_CLOCK.STEPS_DAYS.includes(v.advanceDays)) fail("advanceDays");
    return { advanceDays: v.advanceDays };
  },
  graphPublishing(p) {
    const v = onlyFields(p, ["publish"]);
    return { publish: bool(v.publish, "publish") };
  },
  policy(p) {
    const v = onlyFields(p, ["labels", "components"]);
    return { labels: names(v.labels, "labels"), components: names(v.components, "components") };
  },
});
