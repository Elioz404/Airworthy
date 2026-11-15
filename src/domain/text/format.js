// Shared formatting rules (SPEC 2.5). Pure; the viewer's time zone is an argument ("UTC" in
// tests). Text that names a person is returned as parts: a string, or {user: accountId}
// rendered by the UI as a Jira user (no user-read scope needed), or by a comment as a mention.
import { ACTORS, COUNT_KEYS, STATES } from "../constants.js";

const formatters = new Map();
function formatter(kind, timeZone) {
  const id = `${kind}|${timeZone}`;
  if (!formatters.has(id)) {
    const options =
      kind === "time"
        ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }
        : { month: "short", day: "numeric", timeZone };
    let f;
    try {
      f = new Intl.DateTimeFormat("en-US", options);
    } catch {
      f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    }
    formatters.set(id, f);
  }
  return formatters.get(id);
}

const validDate = (iso) => {
  const d = typeof iso === "string" ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

// "HH:MM" (24 h) in the viewer's zone; "--:--" when the instant cannot be read.
export function hhmm(iso, timeZone = "UTC") {
  const d = validDate(iso);
  return d ? formatter("time", timeZone).format(d) : "--:--";
}

// "MMM D" (e.g. "Dec 4") in the viewer's zone.
export function mmmd(iso, timeZone = "UTC") {
  const d = validDate(iso);
  return d ? formatter("date", timeZone).format(d) : "--";
}

// 1 -> "4.2"; 2 -> "4.1 and 4.2"; 3+ -> "4.1, 4.2 and 4.3".
export function joinReleases(list) {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

export const plural = (n, one, many) => (n === 1 ? one : many);
export const knownIssues = (n) => `${n} ${plural(n, "known issue", "known issues")}`;
export const incomingBugs = (n) => `${n} ${plural(n, "incoming bug", "incoming bugs")}`;

const BREAKDOWN = {
  [COUNT_KEYS[STATES.HOLDING]]: (n) => `${n} holding`,
  [COUNT_KEYS[STATES.NEEDS_DECISION]]: (n) => `${n} ${plural(n, "needs", "need")} a decision`,
  [COUNT_KEYS[STATES.NO_OWNER]]: (n) => `${n} with no owner yet`,
  [COUNT_KEYS[STATES.CHECKING]]: (n) => `${n} can't be checked`,
};

// Fragments for n >= 1 in the given order, zero counts omitted (SPEC 2.5).
export function breakdownFragments(counts, order) {
  return order.filter((k) => (counts[k] ?? 0) >= 1).map((k) => BREAKDOWN[k](counts[k]));
}

// A person in text: the stored example label, a fixed pseudo actor, or a Jira user.
const PSEUDO_ACTORS = { [ACTORS.APP]: "Airworthy", [ACTORS.EXAMPLE_SETUP]: "example setup" };
export function personPart(accountId, label = null) {
  if (label) return label;
  if (accountId && PSEUDO_ACTORS[accountId]) return PSEUDO_ACTORS[accountId];
  return accountId ? { user: accountId } : "someone";
}

// Joins part lists with a separator string.
export function joinParts(lists, separator) {
  return lists.flatMap((parts, i) => (i === 0 ? parts : [separator, ...parts]));
}

// Parts -> plain text, with `nameOf(accountId)` for users (tests, logs never call this).
export function partsToText(parts, nameOf = (id) => id) {
  return parts.map((p) => (typeof p === "string" ? p : nameOf(p.user))).join("");
}
