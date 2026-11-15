// The naive rule chain of test/fixtures/battery/naive-rules.md, run over a battery case.
//
// Five event-driven rules, last write wins, no memory between runs beyond the issue fields
// and properties a rule can set:
//   R1 transitioned from Done to another status -> linked bugs with knownIssueState set: needs-decision
//   R2 transitioned to Done                     -> linked bugs with knownIssueState set: holding
//   R3 a fix version removed                    -> one audit line; trigger issue, if set: needs-decision
//   R4 version released                         -> issues with that fix version and state set:
//                                                  Done ? fixed : needs-decision
//   R5 scheduled                                -> knownIssueState = holding AND "Known issue due" <= now:
//                                                  needs-decision
//
// How the eval runs the chain (naive-rules.md), followed here point by point:
// - Start: each card's knownIssueState is its state evaluated (SPEC 5, the real `evaluate`) on
//   the initial world at the first step's instant; HOLDING/NEEDS_DECISION/FIXED map to
//   holding/needs-decision/fixed, any other state leaves it unset. Unset matches no state.
// - Events in arrival order, one rule run per event per issue (a bulk move of 30 is 30 R3 runs).
// - A run sees the event payload and the current issue fields only.
// - No event id check: a repeated delivery runs the rules again. The world itself is not
//   changed twice (SPEC 7.1), so the rule sees the same payload against the current fields.
// - A property write by REST fires no rule: propertyTamper overwrites knownIssueState (property
//   knownIssue, with value.state) or the chain's holdingUp (property holdingUp, with
//   value.holdingUpCount) and nothing else.
// - clockAdvance runs R5 once at the new time (no hour of schedule delay is modelled).
// - No rule writes on the task a bug rests on: holdingUp reads 0 unless edited by REST, and no
//   owners are listed. No rule reacts to a new bug: incoming matches read null.
// - Reasons are not compared for the chain; only states and counts.
//
// Readings chosen where naive-rules.md leaves room (all but the last are the reading most
// favourable to the rules):
// - "Linked issues" is read in both directions (a link stored on either issue counts), as Jira
//   shows a link on both ends.
// - "Transitioned from Done" uses the status the issue left, carried in the event payload; a
//   repeated delivery carries the original payload (that is what a duplicate delivery is).
// - The "Known issue due" field holds the instant of the card's first `due` support, copied at
//   ship time; a card with no `due` support has no value and R5 never selects it.
// - R5 runs only on clockAdvance, the battery's stand-in for the schedule; running it after
//   every event instead would change nothing in the seven cases (checked: no non-clock step
//   happens after a due instant).
// - R3 fires only when the payload removes a value (`from` not null); an addition alone is not
//   "a value removed".
// - "Whose knownIssueState is set" includes `fixed`. This follows the frozen B-3 row of
//   naive-rules.md (R1 reopens PLN-118 and PLN-212) and is NOT the reading most favourable to
//   the rules: leaving fixed bugs out of R1/R2 scope makes B-3 pass on states only (the
//   states-only score goes from 2/7 to 3/7; the full score stays 1/7). Measure it with
//   `node scripts/eval.mjs --fixed-out-of-scope` ({ fixedInScope: false }).
import { evaluate } from "../../src/domain/evaluate.js";
import { deliveries, startInstant, askedKeys } from "./battery.mjs";

const TO_RULE_STATE = { HOLDING: "holding", NEEDS_DECISION: "needs-decision", FIXED: "fixed" };
const FROM_RULE_STATE = { holding: "HOLDING", "needs-decision": "NEEDS_DECISION", fixed: "FIXED" };

/** Runs the chain over one case. Returns one observation per step. */
export function runNaiveRules(battery, { fixedInScope = true } = {}) {
  const world = structuredClone(battery.initial.world);
  const start = startInstant(battery);
  const state = {}; // issue key -> knownIssueState (the only value the chain keeps per bug)
  const dueField = {}; // issue key -> "Known issue due"
  const holdingUp = {}; // issue key -> holdingUp, only ever written by REST
  let auditLines = 0;

  const defectOf = new Map(battery.initial.cards.map((c) => [c.id, c.defect]));
  for (const card of battery.initial.cards) {
    const result = evaluate(card, battery.initial.world, start);
    const value = TO_RULE_STATE[result.state];
    if (value) state[card.defect] = value;
    const due = (card.restsOn ?? []).find((s) => s.kind === "due");
    if (due) dueField[card.defect] = due.at;
  }

  const linkedBugs = (key) =>
    Object.entries(world.issues)
      .filter(([k, issue]) => k !== key)
      .filter(([k, issue]) => (issue.links ?? []).some((l) => l.key === key) || (world.issues[key]?.links ?? []).some((l) => l.key === k))
      .filter(([k, issue]) => issue.type === "bug" && state[k] !== undefined && (fixedInScope || state[k] !== "fixed"))
      .map(([k]) => k);

  const r3 = (key) => {
    auditLines++;
    if (state[key] !== undefined) state[key] = "needs-decision";
  };

  const observations = [];
  for (const { step, payload, now } of deliveries(battery, world)) {
    switch (payload.type) {
      case "transition":
        if (payload.from === "Done" && payload.to !== "Done") for (const k of linkedBugs(payload.key)) state[k] = "needs-decision"; // R1
        if (payload.to === "Done") for (const k of linkedBugs(payload.key)) state[k] = "holding"; // R2
        break;
      case "fixVersionChange":
        if (payload.from !== null && payload.from !== undefined) r3(payload.key);
        break;
      case "bulkMove":
        if (payload.from !== null && payload.from !== undefined) for (const k of payload.keys) r3(k);
        break;
      case "release": // R4
        for (const [k, issue] of Object.entries(world.issues))
          if (state[k] !== undefined && issue.fixVersions.includes(payload.version)) state[k] = issue.done ? "fixed" : "needs-decision";
        break;
      case "propertyTamper":
        if (payload.property === "knownIssue") state[payload.key] = payload.value?.state;
        if (payload.property === "holdingUp") holdingUp[payload.key] = payload.value?.holdingUpCount;
        break;
      case "clockAdvance": // R5
        for (const [k, value] of Object.entries(state))
          if (value === "holding" && dueField[k] !== undefined && Date.parse(dueField[k]) <= Date.parse(now)) state[k] = "needs-decision";
        break;
      case "createIssue": // no rule reacts to a new bug
        break;
    }

    const asked = askedKeys(step.expect);
    const cards = {};
    for (const id of asked.cards) {
      const defect = defectOf.get(id) ?? (id.startsWith("auto-") ? id.slice(5) : null);
      cards[id] = { state: FROM_RULE_STATE[state[defect]] ?? null };
    }
    observations.push({
      cards,
      jqlNeedsDecisionCount: Object.values(state).filter((v) => v === "needs-decision").length,
      holdingUp: Object.fromEntries(asked.holdingUp.map((k) => [k, holdingUp[k] ?? 0])),
      holdingUpOwners: Object.fromEntries(asked.holdingUp.map((k) => [k, []])),
      incoming: Object.fromEntries(asked.incoming.map((k) => [k, null])),
      auditEntries: auditLines,
    });
  }
  return observations;
}
