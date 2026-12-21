// Card lines from structured view models. Exact strings live here only.
import { COUNT_KEYS, COUNT_ORDER, REASON_CODES, STATES, SUPPORT_KINDS } from "../constants.js";
import {
  breakdownFragments,
  hhmm,
  incomingBugs,
  joinParts,
  joinReleases,
  knownIssues,
  mmmd,
  personPart,
  plural,
} from "./format.js";

export function supportFragment(s, tz) {
  if (s.kind === SUPPORT_KINDS.DONE) return `${s.key} stays in Done`;
  if (s.kind === SUPPORT_KINDS.FIX_IN) return `fix ships in ${s.version}`;
  return `due ${mmmd(s.at, tz)}`;
}
export const restsOnText = (restsOn, tz) => restsOn.map((s) => supportFragment(s, tz)).join(" · ");

const firstUnreadable = (reasons) => reasons.find((r) => r.code === REASON_CODES.UNREADABLE)?.key ?? "";

export function stateLabel(state, { fixedIn, reasons = [], evaluatedAt }, tz) {
  const labels = {
    [STATES.NO_OWNER]: "No owner yet",
    [STATES.HOLDING]: "Holding",
    [STATES.NEEDS_DECISION]: "Needs a decision",
    [STATES.FIXED]: `Fixed in ${fixedIn}`,
    [STATES.WITHDRAWN]: "Withdrawn",
    [STATES.CHECKING]: `Can't check ${firstUnreadable(reasons)} · as of ${hhmm(evaluatedAt, tz)}`,
  };
  return labels[state] ?? state;
}

// "Known issue in 4.2 · Needs a decision · also in 4.3"; closed cards read "Fixed in V" / "Withdrawn".
export function headerText(vm, tz) {
  if (vm.state === STATES.FIXED || vm.state === STATES.WITHDRAWN) return stateLabel(vm.state, vm, tz);
  const also = vm.state === STATES.NEEDS_DECISION ? (vm.alsoIn ?? []).map((v) => ` · also in ${v}`).join("") : "";
  return `Known issue in ${joinReleases(vm.releases)} · ${stateLabel(vm.state, vm, tz)}${also}`;
}

const byAt = (actor, at, tz) => (actor && at ? [" by ", personPart(actor), ` at ${hhmm(at, tz)}`] : []);

export function reasonParts(r, tz) {
  switch (r.code) {
    case REASON_CODES.LEFT_DONE:
      return r.actor && r.at ? [`${r.key} left Done · by `, personPart(r.actor), ` at ${hhmm(r.at, tz)}`] : [`${r.key} is not in Done`];
    case REASON_CODES.FIX_MOVED:
      return [
        r.to === null ? `Fix removed from ${r.from}` : `Fix moved ${r.from} → ${r.to}`,
        ...byAt(r.actor, r.at, tz),
        " · nobody decided",
      ];
    case REASON_CODES.RELEASED_WITHOUT_FIX:
      return [`${r.version} released without the fix`];
    case REASON_CODES.PAST_DUE:
      return [`Past due · ${mmmd(r.at, tz)}`];
    default:
      return [`Can't check ${r.key}`];
  }
}

export const ownerParts = (vm) => (vm.owner ? ["Owner: ", personPart(vm.owner, vm.ownerLabel)] : ["No owner yet"]);
export const seenInText = (n) => (n >= 1 ? `Seen in ${incomingBugs(n)}` : null);
export const asOfText = (iso, tz) => `as of ${hhmm(iso, tz)}`;

// "Fixed in 4.3 · seen in 2 incoming bugs while it was live · decided by <name>".
export function fixedOutcomeParts(vm) {
  const seen = vm.incomingCount >= 1 ? ` · seen in ${incomingBugs(vm.incomingCount)} while it was live` : "";
  const decider = vm.lastDecider ?? vm.owner;
  return [`Fixed in ${vm.fixedIn}${seen} · decided by `, personPart(decider, vm.lastDecider ? null : vm.ownerLabel)];
}

// Support issue.
export function supportHeaderText(vm) {
  const { count, counts, releases } = vm;
  if (counts[COUNT_KEYS[STATES.HOLDING]] === count) return `Holding up ${knownIssues(count)} in ${joinReleases(releases)}`;
  if (counts[COUNT_KEYS[STATES.NEEDS_DECISION]] === count) return `${knownIssues(count)} ${plural(count, "needs", "need")} a decision`;
  return breakdownFragments(counts, COUNT_ORDER).join(" · ");
}
export const supportItemText = (item, tz) => `${item.defect} · ${stateLabel(item.state, item, tz)}`;
export const ownersParts = (owners) => ["Owners: ", ...joinParts(owners.map((o) => [personPart(o.accountId, o.label)]), ", ")];
export const SUPPORT_FOOTER = "Moving this out of Done asks them to decide.";

// Sentence end after a name, without doubling a name's own final dot ("Ana R.").
const endsSentence = (owner) => (typeof owner === "string" && owner.endsWith(".") ? [owner] : [owner, "."]);

// Incoming bug, line 2.
export function incomingLineParts(vm, tz) {
  const owner = personPart(vm.owner, vm.ownerLabel);
  switch (vm.state) {
    case STATES.HOLDING: {
      const done = vm.restsOn.find((s) => s.kind === SUPPORT_KINDS.DONE);
      const fix = vm.restsOn.find((s) => s.kind === SUPPORT_KINDS.FIX_IN);
      const due = vm.restsOn.find((s) => s.kind === SUPPORT_KINDS.DUE);
      const fixText = [fix && `Fix in ${fix.version}`, due && `due ${mmmd(due.at, tz)}`].filter(Boolean).join(", ");
      const frags = [done && `Workaround in place (${done.key})`, fixText].filter(Boolean);
      return [...frags.map((f) => `${f} · `), "Owner: ", owner];
    }
    case STATES.NEEDS_DECISION: {
      const left = vm.reasons.find((r) => r.code === REASON_CODES.LEFT_DONE);
      if (!left) return ["Needs a decision · escalate to ", ...endsSentence(owner)];
      const since = left.at ? ` since ${hhmm(left.at, tz)}` : "";
      return [`Workaround not holding${since} · escalate to `, ...endsSentence(owner)];
    }
    case STATES.NO_OWNER:
      return [`No owner yet · Own it on ${vm.defect}.`];
    case STATES.CHECKING:
      return [`Can't check ${firstUnreadable(vm.reasons)} · as of ${hhmm(vm.evaluatedAt, tz)}`];
    default:
      return [stateLabel(vm.state, vm, tz)];
  }
}
export const incomingHeaderText = (vm) => `Known issue in ${joinReleases(vm.releases)} · ${vm.summary}`;
