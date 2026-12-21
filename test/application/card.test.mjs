// getCardForIssue / getHoldingUp: defect, support and empty variants, cache and permissions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, names, NOW } from "../support/world.mjs";
import { headerText, ownerParts, restsOnText, supportHeaderText, supportItemText, ownersParts, reasonParts } from "../../src/domain/text/cardLines.js";
import { partsToText } from "../../src/domain/text/format.js";

const PLANNER_CARDS = () => [
  card("PLN-118", { owner: "acc-luis", releases: ["4.1"] }),
  card("PLN-212", { customerNote: "duplicates merge by themselves within 30 min; don't delete them." }),
  card("PLN-215"),
];

test("card on the defect: HOLDING with the frozen card lines, cache written once", async () => {
  const { uc, jira } = await setup({ cards: PLANNER_CARDS() });
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.equal(vm.kind, "defect");
  assert.equal(vm.state, "HOLDING");
  assert.equal(headerText(vm, "UTC"), "Known issue in 4.2 · Holding");
  assert.equal(partsToText(ownerParts(vm), names), "Owner: Ana R");
  assert.equal(restsOnText(vm.restsOn, "UTC"), "PLN-7 stays in Done · fix ships in 4.3 · due Dec 5");
  assert.equal(vm.evaluatedAt, NOW);
  assert.equal(vm.decisions, null);
  const props = jira.writes.filter((w) => w.type === "property");
  assert.deepEqual(props.map((w) => [w.key, w.propertyKey, w.value.state]), [["PLN-212", "knownIssue", "holding"]]);
  assert.equal(vm.recomputed, false);

  await uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.equal(jira.writes.length, 1, "same hash: no second write");
});

test("an edited cached property is rewritten and flagged on the next read", async () => {
  const { uc, jira } = await setup({ cards: PLANNER_CARDS() });
  await uc.getCardForIssue({}, ctxFor("PLN-212"));
  jira.state.issues["PLN-212"].properties.knownIssue = { state: "needs-decision", hash: "x" };
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.equal(vm.recomputed, true);
  assert.equal(jira.state.issues["PLN-212"].properties.knownIssue.state, "holding");
});

test("one world read per card open (call budget)", async () => {
  const { uc, jira } = await setup({ cards: PLANNER_CARDS() });
  await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(jira.calls.readWorld, 1);
});

test("a support the viewer cannot read: CHECKING, no cache write, no hidden data", async () => {
  const { uc, jira } = await setup({ cards: PLANNER_CARDS(), hidden: ["PLN-7"] });
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(vm.state, "CHECKING");
  assert.equal(partsToText(reasonParts(vm.reasons[0], "UTC")), "Can't check PLN-7");
  assert.equal(jira.writes.length, 0);
  assert.ok(!JSON.stringify(vm).includes("Sync retry job"));
});

test("holding-up count on the support issue, then a decision for all three", async () => {
  const { uc, jira } = await setup({ cards: PLANNER_CARDS() });
  let vm = await uc.getCardForIssue({}, ctxFor("PLN-7"));
  assert.equal(vm.kind, "support");
  assert.equal(vm.count, 3);
  assert.equal(supportHeaderText(vm), "Holding up 3 known issues in 4.1 and 4.2");
  assert.equal(partsToText(ownersParts(vm.owners), names), "Owners: Ana R, acc-luis");

  jira.state.issues["PLN-7"].done = false;
  vm = await uc.getHoldingUp({}, ctxFor("PLN-7"));
  assert.equal(supportHeaderText(vm), "3 known issues need a decision");

  jira.state.issues["PLN-7"].done = true;
  jira.state.issues["PLN-215"].fixVersions = ["4.4"];
  vm = await uc.getHoldingUp({}, ctxFor("PLN-7"));
  assert.equal(supportHeaderText(vm), "2 holding · 1 needs a decision");
  assert.deepEqual(
    vm.items.map((item) => supportItemText(item, "UTC")),
    ["PLN-215 · Needs a decision", "PLN-118 · Holding", "PLN-212 · Holding"],
  );
});

test("support card omits defects the viewer cannot read from counts, owners and links", async () => {
  const { uc } = await setup({ cards: PLANNER_CARDS(), hidden: ["PLN-118"] });
  const vm = await uc.getHoldingUp({}, ctxFor("PLN-7"));
  assert.equal(vm.count, 2);
  assert.equal(supportHeaderText(vm), "Holding up 2 known issues in 4.2");
  assert.deepEqual(vm.items.map((i) => i.defect), ["PLN-212", "PLN-215"]);
  assert.ok(!JSON.stringify(vm).includes("PLN-118"));
  assert.ok(!JSON.stringify(vm).includes("acc-luis"));
});

test("closed cards do not count as holding up", async () => {
  const cards = PLANNER_CARDS();
  cards[2].withdrawn = true;
  const { uc } = await setup({ cards });
  const vm = await uc.getHoldingUp({}, ctxFor("PLN-7"));
  assert.equal(vm.count, 2);
});

test("an issue with no card, match or support gets the empty state", async () => {
  const { uc } = await setup({ cards: PLANNER_CARDS() });
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-240"));
  assert.deepEqual(vm, { kind: "none", evaluatedAt: NOW });
});
