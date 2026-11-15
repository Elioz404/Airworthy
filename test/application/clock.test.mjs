// "Advance clock" (design notes): per-project simulated days set from Setup, applied to evaluation
// only through the Clock port, shown on every card and the release list, flagged on the JQL
// properties, and used the same way by triggers and the scheduled reconcile.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, projectCtx, DUE, NOW, PROJECT } from "../support/world.mjs";
import { makeProjectClock } from "../../src/adapters/clock.js";
import { SCHEMAS } from "../../src/handlers/validation/schemas.js";
import { headerText, reasonParts } from "../../src/domain/text/cardLines.js";
import { partsToText } from "../../src/domain/text/format.js";
import { simulatedBadgeText } from "../../src/domain/text/actionLines.js";
import { SIMULATED_CLOCK } from "../../src/domain/constants.js";

const OTHER = "20002";
const CARDS = () => [card("PLN-212"), card("PLN-215")];
const advance = (uc, advanceDays, ctx = projectCtx()) => uc.advanceClock({ advanceDays }, ctx);

test("the project clock adapter shifts evaluation only, by whole days, per project", async () => {
  const offsets = { [PROJECT]: 14 };
  const clock = makeProjectClock({ base: { now: () => NOW }, settings: { getClockOffset: async (id) => offsets[id] ?? 0 } });
  assert.equal(clock.now(), NOW);
  assert.deepEqual(await clock.forProject(PROJECT), { now: "2026-11-28T14:00:00.000Z", simulatedDays: 14 });
  assert.deepEqual(await clock.forProject(OTHER), { now: NOW, simulatedDays: 0 });
});

test("advancing past the due date: needs a decision · past due, with the badge flag", async () => {
  const { uc } = await setup({ cards: CARDS() });
  assert.equal((await advance(uc, 14)).clock.simulatedDays, 14);
  let vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(vm.state, "HOLDING", "Nov 28 is still before the Dec 5 due date");
  assert.equal(vm.simulatedDays, 14);

  assert.equal((await advance(uc, 14)).clock.simulatedDays, 28);
  vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(vm.state, "NEEDS_DECISION");
  assert.equal(headerText(vm, "UTC"), "Known issue in 4.2 · Needs a decision");
  assert.equal(partsToText(reasonParts(vm.reasons[0], "UTC")), "Past due · Dec 5");
  assert.equal(vm.simulatedDays, 28);
  assert.equal(vm.evaluatedAt, NOW, "the simulated instant only decides what is past due");
  assert.equal(simulatedBadgeText(vm.simulatedDays), "SIMULATED +28 days");
  assert.equal(simulatedBadgeText(1), "SIMULATED +1 day");
});

test("every view carries the flag: defect, support and the release list", async () => {
  const { uc } = await setup({ cards: CARDS() });
  const before = await uc.listByRelease({}, projectCtx());
  assert.equal(before.simulatedDays, 0);
  assert.equal((await uc.getCardForIssue({}, ctxFor("PLN-212"))).simulatedDays, 0);

  await advance(uc, 7);
  assert.equal((await uc.getCardForIssue({}, ctxFor("PLN-212"))).simulatedDays, 7);
  assert.equal((await uc.getHoldingUp({}, ctxFor("PLN-7"))).simulatedDays, 7);
  const list = await uc.listByRelease({}, projectCtx());
  assert.equal(list.simulatedDays, 7);
  assert.equal(list.evaluatedAt, NOW);
  const setupView = await uc.getSetup({}, projectCtx());
  assert.deepEqual(setupView.clock, { simulatedDays: 7, steps: [1, 7, 14], maxDays: SIMULATED_CLOCK.MAX_DAYS });
});

test("an incoming bug matched to a simulated card shows the flag too", async () => {
  const env = await setup({ cards: CARDS() });
  env.jira.state.issues["PLN-300"] = { ...env.jira.state.issues["PLN-215"], summary: "Outlook resend", fixVersions: [], properties: {} };
  await advance(env.uc, 1);
  assert.equal((await env.uc.onIssueCreated({ key: "PLN-300" })).matched, "c-PLN-215");
  const vm = await env.uc.getCardForIssue({}, ctxFor("PLN-300"));
  assert.equal(vm.kind, "incoming");
  assert.equal(vm.simulatedDays, 1);
});

test("without Administer project the clock does not move", async () => {
  const { uc, jira, settings } = await setup({ cards: CARDS() });
  jira.deny(`project:${PROJECT}`);
  await assert.rejects(advance(uc, 14), { code: "FORBIDDEN" });
  await assert.rejects(uc.advanceClock({ reset: true }, projectCtx()), { code: "FORBIDDEN" });
  assert.equal(await settings.getClockOffset(PROJECT), 0);
  assert.equal(jira.writes.length, 0);
});

test("reset returns to the real clock: badge gone, state and property back", async () => {
  const { uc, jira, settings, kvs } = await setup({ cards: CARDS() });
  await advance(uc, 14);
  await advance(uc, 14);
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "needs-decision");
  const reset = await uc.advanceClock({ reset: true }, projectCtx());
  assert.equal(reset.clock.simulatedDays, 0);
  assert.equal(await settings.getClockOffset(PROJECT), 0);
  assert.ok(![...kvs.store.keys()].some((k) => k.startsWith("settings:clock:")), "reset deletes the key");
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(vm.state, "HOLDING");
  assert.equal(vm.simulatedDays, 0);
  assert.equal(vm.evaluatedAt, NOW);
  const prop = jira.state.issues["PLN-215"].properties.knownIssue;
  assert.equal(prop.state, "holding");
  assert.equal("simulated" in prop, false);
  assert.equal("simulated" in jira.state.issues["PLN-7"].properties.holdingUp, false);
});

test("bounds: only the listed steps, never beyond the maximum", async () => {
  const { uc, settings } = await setup({ cards: CARDS() });
  for (let total = 0; total + 14 <= SIMULATED_CLOCK.MAX_DAYS; total += 14) await advance(uc, 14);
  const at = await settings.getClockOffset(PROJECT);
  assert.ok(at <= SIMULATED_CLOCK.MAX_DAYS && at + 14 > SIMULATED_CLOCK.MAX_DAYS);
  await assert.rejects(advance(uc, 14), { code: "CONFLICT", details: { reason: "simulated-limit" } });
  assert.equal(await settings.getClockOffset(PROJECT), at);

  assert.deepEqual(SCHEMAS.clock({ advanceDays: 7 }), { advanceDays: 7 });
  assert.deepEqual(SCHEMAS.clock({ reset: true }), { reset: true });
  for (const bad of [{}, { advanceDays: 3 }, { advanceDays: -7 }, { advanceDays: "14" }, { reset: false }, { reset: true, advanceDays: 1 }, { days: 1 }]) {
    assert.throws(() => SCHEMAS.clock(bad), { code: "INVALID_INPUT" }, JSON.stringify(bad));
  }
});

test("properties written while simulated carry simulated:true", async () => {
  const { uc, jira } = await setup({ cards: CARDS() });
  await advance(uc, 14);
  await advance(uc, 14);
  const known = jira.state.issues["PLN-215"].properties.knownIssue;
  assert.equal(known.simulated, true);
  assert.equal(known.state, "needs-decision");
  assert.equal(known.evaluatedAt, NOW, "times written to Jira stay real while days are added");
  assert.equal(jira.state.issues["PLN-7"].properties.holdingUp.evaluatedAt, NOW);
  assert.equal(jira.state.issues["PLN-7"].properties.holdingUp.simulated, true);
  // Opening the card again with the same state and flag writes nothing new.
  const before = jira.writes.length;
  await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(jira.writes.length, before);
});

test("reconcile and triggers evaluate each project at its own simulated instant", async () => {
  const restsOn = [{ kind: "done", key: "PLN-7" }, { kind: "due", at: DUE }];
  const other = card("PLN-240", { id: "c-other", projectId: OTHER, releases: ["4.3"], restsOn });
  const { uc, jira, settings } = await setup({ cards: [...CARDS(), other] });
  jira.state.issues["PLN-240"].projectId = OTHER;
  await settings.saveClockOffset(PROJECT, 28); // set directly: no refresh from the Setup action
  await uc.reconcile();
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "needs-decision");
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.simulated, true);
  assert.equal(jira.state.issues["PLN-240"].properties.knownIssue.state, "holding", "the other project keeps the real clock");
  assert.equal("simulated" in jira.state.issues["PLN-240"].properties.knownIssue, false);

  await settings.saveClockOffset(PROJECT, 0);
  await uc.onIssueUpdated({
    key: "PLN-215",
    eventId: "e-1",
    at: NOW,
    actor: "acc-you",
    statusChanged: true,
    removedFixVersions: [],
    addedFixVersions: [],
  });
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "holding");
  assert.equal("simulated" in jira.state.issues["PLN-215"].properties.knownIssue, false);
});

test("a decision taken while simulated keeps the real time in its row", async () => {
  const { uc, repo } = await setup({ cards: CARDS() });
  await advance(uc, 14);
  await advance(uc, 14);
  const done = await uc.decide({ action: "withdraw", confirm: true }, ctxFor("PLN-215"));
  assert.equal(done.confirmed, true);
  assert.equal(done.card.simulatedDays, 28);
  const row = await repo.lastDecision("c-PLN-215");
  assert.equal(row.at, NOW);
  assert.equal(row.simulated, true, "a reset does not hide that the state was simulated");
  assert.equal(row.simulatedDays, 28);
});

test("the preview tells the person deciding that the state is simulated", async () => {
  const { uc, repo } = await setup({ cards: CARDS() });
  await advance(uc, 14);
  await advance(uc, 14);
  const preview = await uc.decide({ action: "withdraw", confirm: false }, ctxFor("PLN-215"));
  assert.equal(preview.simulatedDays, 28);
  assert.equal(await repo.lastDecision("c-PLN-215"), null, "a preview stores nothing");
});

test("one invocation reads a project's simulated days once; a save in it is seen at once", async () => {
  const { makeSettings } = await import("../../src/adapters/kvs/settings.js");
  const { makeMemoryKvs } = await import("../support/fakes/memoryKvs.mjs");
  const inner = makeMemoryKvs();
  let gets = 0;
  const kvs = { ...inner, get: (k) => (gets++, inner.get(k)), set: inner.set, delete: inner.delete };
  const settings = makeSettings({ kvs });
  const clock = makeProjectClock({ base: { now: () => NOW }, settings });
  await clock.forProject(PROJECT);
  await clock.forProject(PROJECT);
  assert.equal(gets, 1);
  await settings.saveClockOffset(PROJECT, 7);
  assert.deepEqual(await clock.forProject(PROJECT), { now: "2026-11-21T14:00:00.000Z", simulatedDays: 7 });
  await settings.saveClockOffset(PROJECT, 0);
  assert.equal((await clock.forProject(PROJECT)).simulatedDays, 0);
  assert.equal(gets, 1);
});
