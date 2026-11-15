// Shared parts of `npm run eval`: loading the frozen battery (SPEC 7), the system clock and
// the effect of each event on the Jira world (SPEC 7.1). Both runners (the naive rule chain and
// the Airworthy replay) use these, so they see the same world after every step; they differ
// only in what they do with each delivered event.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const BATTERY_DIR = fileURLToPath(new URL("../../test/fixtures/battery/", import.meta.url));

/** The seven cases, in file order. */
export function loadBattery(dir = BATTERY_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({ file: f, ...JSON.parse(readFileSync(join(dir, f), "utf8")) }));
}

export const eventTime = (event) => (event.type === "clockAdvance" ? event.to : event.at);
export const laterOf = (a, b) => (a === null || Date.parse(b) > Date.parse(a) ? b : a);

/** The instant of the first step: where both runners start (naive-rules.md, "Start"). */
export const startInstant = (battery) => eventTime(battery.steps[0].event);

export const initialStatus = (issue) => issue.status ?? (issue.done ? "Done" : "Open");

function moveFix(issue, { from, to, actor, at }) {
  if (from !== null && from !== undefined) issue.fixVersions = issue.fixVersions.filter((v) => v !== from);
  if (to !== null && to !== undefined && !issue.fixVersions.includes(to)) issue.fixVersions = [...issue.fixVersions, to];
  issue.changelog.push({ field: "fixVersion", from: from ?? null, to: to ?? null, actor, at });
}

/**
 * Applies one event to `world` ({issues, versions}) as SPEC 7.1 states, mutating it, and returns
 * the payload a consumer receives (a transition gains `from`, the status it left). `newIssue`
 * builds the stored shape of a created issue, so each runner keeps the fields it needs.
 * Events that do not change the world (propertyTamper, clockAdvance) return the event as is.
 */
export function applyEvent(world, event, newIssue = (x) => x) {
  switch (event.type) {
    case "transition": {
      const issue = world.issues[event.key];
      const from = initialStatus(issue);
      issue.status = event.to;
      issue.done = event.to === "Done";
      issue.changelog.push({ field: "status", from, to: event.to, actor: event.actor, at: event.at });
      return { ...event, from };
    }
    case "fixVersionChange":
      moveFix(world.issues[event.key], event);
      return event;
    case "bulkMove":
      for (const key of event.keys) moveFix(world.issues[key], event);
      return event;
    case "release":
      world.versions[event.version] = { ...(world.versions[event.version] ?? {}), released: true };
      return event;
    case "createIssue":
      world.issues[event.key] = newIssue({
        type: event.issueType,
        summary: event.summary ?? "",
        components: event.components ?? [],
        affectsVersions: event.affectsVersions ?? [],
        fixVersions: event.fixVersions ?? [],
        links: event.links ?? [],
        done: false,
        status: "Open",
        changelog: [],
      });
      return event;
    case "propertyTamper":
    case "clockAdvance":
      return event;
    default:
      throw new Error(`unknown event type ${event.type}`);
  }
}

/**
 * Walks a case step by step. For each step yields {index, step, payload, duplicate, now}:
 * the world has already been changed (unless the eventId was seen before, SPEC 7.1: a repeated
 * eventId leaves the world alone; the same payload is delivered again) and `now` moved forward.
 */
export function* deliveries(battery, world, newIssue) {
  const seen = new Map();
  let now = startInstant(battery);
  for (const [index, step] of battery.steps.entries()) {
    const event = step.event;
    now = laterOf(now, eventTime(event));
    const id = event.eventId;
    const duplicate = id !== undefined && seen.has(id);
    const payload = duplicate ? seen.get(id) : applyEvent(world, event, newIssue);
    if (id !== undefined && !duplicate) seen.set(id, payload);
    yield { index, step, payload, duplicate, now };
  }
}

/** The step fields a runner can be compared on (SPEC 7.2, plus `holdingUpOwners` from the README). */
export const STEP_FIELDS = ["cards", "jqlNeedsDecisionCount", "holdingUp", "holdingUpOwners", "incoming", "auditEntries"];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Step fields a rule chain has no means to produce (naive-rules.md): nothing writes them. */
export const FEATURE_FIELDS = ["holdingUp", "holdingUpOwners", "incoming", "auditEntries"];

/**
 * Compares an observation with a step's `expect`. `observed.cards[id]` is {state, reasons?}
 * (reasons are compared only when the expectation lists them and the runner reports them).
 * With `stateOnly`, only card states and `jqlNeedsDecisionCount` are compared.
 * Returns the differences as {field, id, text}, empty when the step matches.
 */
export function compareStepDetailed(expect, observed, { compareReasons, stateOnly = false }) {
  const diffs = [];
  const add = (field, id, text) => diffs.push({ field, id, text });
  for (const [id, want] of Object.entries(expect.cards ?? {})) {
    const got = observed.cards[id] ?? { state: null };
    if (got.state !== want.state) add("cards", id, `${id}: state ${got.state ?? "unset"}, expected ${want.state}`);
    else if (stateOnly) continue;
    else if (compareReasons && want.reasons && !same(got.reasons, want.reasons))
      add("cards", id, `${id}: reasons ${JSON.stringify((got.reasons ?? []).map((r) => r.code))}, expected ${JSON.stringify(want.reasons.map((r) => r.code))}`);
    else if (compareReasons && want.fixedIn !== undefined && got.fixedIn !== want.fixedIn)
      add("cards", id, `${id}: fixedIn ${got.fixedIn}, expected ${want.fixedIn}`);
    if (!stateOnly && got.cachedState !== undefined && got.cachedState !== got.jqlState)
      add("cards", id, `${id}: stored state ${got.cachedState ?? "missing"}, computed ${got.jqlState}`);
  }
  if ("jqlNeedsDecisionCount" in expect && observed.jqlNeedsDecisionCount !== expect.jqlNeedsDecisionCount)
    add("jqlNeedsDecisionCount", null, `jqlNeedsDecisionCount ${observed.jqlNeedsDecisionCount}, expected ${expect.jqlNeedsDecisionCount}`);
  if (stateOnly) return diffs;
  for (const [k, n] of Object.entries(expect.holdingUp ?? {}))
    if (observed.holdingUp[k] !== n) add("holdingUp", k, `holdingUp ${k} ${observed.holdingUp[k]}, expected ${n}`);
  for (const [k, owners] of Object.entries(expect.holdingUpOwners ?? {}))
    if (!same(observed.holdingUpOwners[k], owners))
      add("holdingUpOwners", k, `holdingUpOwners ${k} ${JSON.stringify(observed.holdingUpOwners[k])}, expected ${JSON.stringify(owners)}`);
  for (const [k, want] of Object.entries(expect.incoming ?? {}))
    if (observed.incoming[k] !== want.matchedCard) add("incoming", k, `incoming ${k} ${observed.incoming[k]}, expected ${want.matchedCard}`);
  if ("auditEntries" in expect && observed.auditEntries !== expect.auditEntries)
    add("auditEntries", null, `auditEntries ${observed.auditEntries}, expected ${expect.auditEntries}`);
  return diffs;
}

/** compareStepDetailed, as text lines. */
export const compareStep = (expect, observed, options) => compareStepDetailed(expect, observed, options).map((d) => d.text);

/**
 * True when a difference is on something the rule chain has no means to produce: a field no rule
 * writes (FEATURE_FIELDS), or a card that was not among the initial cards (the detector's
 * auto-created cards; no rule creates a card).
 */
export const isMissingFeature = (diff, initialCardIds) =>
  FEATURE_FIELDS.includes(diff.field) || (diff.field === "cards" && !initialCardIds.has(diff.id));

/** Keys each step asks about, so a runner observes only what is checked. */
export function askedKeys(expect) {
  return {
    cards: Object.keys(expect.cards ?? {}),
    holdingUp: [...new Set([...Object.keys(expect.holdingUp ?? {}), ...Object.keys(expect.holdingUpOwners ?? {})])],
    incoming: Object.keys(expect.incoming ?? {}),
  };
}
