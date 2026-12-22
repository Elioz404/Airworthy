// onIssueCreated / onIssueUpdated: the incoming-match rule and the incoming card (design notes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, names, PROJECT } from "../support/world.mjs";
import { incomingHeaderText, incomingLineParts, seenInText } from "../../src/domain/text/cardLines.js";
import { partsToText } from "../../src/domain/text/format.js";

const bug = (over = {}) => ({
  done: false,
  fixVersions: [],
  changelog: [],
  isBug: true,
  summary: "Events duplicated",
  labels: [],
  components: ["Google sync"],
  affectsVersions: ["4.2"],
  links: [],
  projectId: PROJECT,
  properties: {},
  ...over,
});

async function withBug(over, cards) {
  const env = await setup({ cards });
  env.jira.state.issues["PLN-300"] = bug(over);
  return env;
}
const CARDS = () => [card("PLN-212", { owner: "acc-ana" }), card("PLN-215")];
const ctxCreated = { key: "PLN-300", isBug: true, selfGenerated: false };

test("structured match (component + version): stored, property set, link added, card shows it", async () => {
  const { uc, jira } = await withBug({}, CARDS());
  const out = await uc.onIssueCreated(ctxCreated);
  assert.equal(out.matched, "c-PLN-212");
  const writes = jira.writes.filter((w) => w.key === "PLN-300" || w.type === "link");
  assert.deepEqual(
    writes.map((w) => w.type),
    ["link", "property"],
  );
  assert.deepEqual(jira.writes.find((w) => w.type === "link"), { type: "link", fromKey: "PLN-300", toKey: "PLN-212" });

  const vm = await uc.getCardForIssue({}, ctxFor("PLN-300"));
  assert.equal(vm.kind, "incoming");
  assert.equal(incomingHeaderText(vm), "Known issue in 4.2 · Google sync duplicates events after token refresh");
  assert.equal(partsToText(incomingLineParts(vm, "UTC"), names), "Workaround in place (PLN-7) · Fix in 4.3, due Dec 5 · Owner: Ana R");

  const defect = await uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.equal(seenInText(defect.incomingCount), "Seen in 1 incoming bug");
});

test("an explicit link wins over a structured match; no link is added twice", async () => {
  const { uc, jira } = await withBug({ components: ["Outlook sync"], links: [{ key: "PLN-215", isBug: true, done: false }] }, CARDS());
  const out = await uc.onIssueCreated(ctxCreated);
  assert.equal(out.matched, "c-PLN-215");
  assert.equal(jira.writes.filter((w) => w.type === "link").length, 0);
});

test("several structured candidates: requires a deliberate selection", async () => {
  const cards = [card("PLN-212"), card("PLN-118", { releases: ["4.2"] })];
  const { uc, jira } = await withBug({}, cards);
  jira.state.issues["PLN-118"].components = ["Google sync"];
  jira.state.issues["PLN-118"].done = false;
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, null);
  assert.deepEqual(jira.writes, []);
  const ctx = ctxFor("PLN-300");
  const vm = await uc.getCardForIssue({}, ctx);
  assert.equal(vm.kind, "review");
  assert.deepEqual(vm.options.map(o => o.defect), ["PLN-118", "PLN-212"]);
  await assert.rejects(uc.confirmIncoming({ defect: "PLN-999" }, ctx), { code: "CONFLICT" });
  assert.deepEqual(jira.writes, []);
  await uc.confirmIncoming({ defect: "PLN-212" }, ctx);
  assert.equal((await uc.getCardForIssue({}, ctx)).kind, "incoming");
  await assert.rejects(uc.confirmIncoming({ defect: "PLN-118" }, ctx), { code: "CONFLICT" });
  assert.deepEqual(jira.writes.filter(w => w.type === "link"), [{ type: "link", fromKey: "PLN-300", toKey: "PLN-212" }]);
});

test("closed cards never match; no match writes nothing", async () => {
  const { uc, jira } = await withBug({}, [card("PLN-212", { withdrawn: true })]);
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, null);
  assert.equal(jira.writes.length, 0);
});

test("a task, or an app-generated event, is not matched", async () => {
  const { uc } = await withBug({ isBug: false }, CARDS());
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, null);
  assert.equal((await uc.onIssueCreated({ ...ctxCreated, selfGenerated: true })).matched, null);
});

test("a viewer who cannot read the matched defect sees nothing about it", async () => {
  const env = await setup({ cards: CARDS(), hidden: ["PLN-212"] });
  env.jira.state.issues["PLN-300"] = bug();
  assert.equal((await env.uc.onIssueCreated(ctxCreated)).matched, "c-PLN-212");
  const vm = await env.uc.getCardForIssue({}, ctxFor("PLN-300"));
  assert.deepEqual(Object.keys(vm).sort(), ["evaluatedAt", "kind"]);
  assert.equal(vm.kind, "none");
});

test("NEEDS_DECISION with a left-done reason tells support to escalate", async () => {
  const { uc, jira } = await withBug({}, CARDS());
  await uc.onIssueCreated(ctxCreated);
  jira.state.issues["PLN-7"].done = false;
  jira.state.issues["PLN-7"].changelog = [{ field: "status", from: "Done", to: "In Progress", actor: "acc-sam", at: "2026-11-14T15:30:00Z" }];
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-300"));
  assert.equal(partsToText(incomingLineParts(vm, "UTC"), names), "Workaround not holding since 15:30 · escalate to Ana R.");
});

// A bug created without component or affects version (an inline create on a board) is matched on
// the first update that gives it what the rule reads.
const fieldsAdded = (n = 1, over = {}) => ({
  eventId: `300:${n}`,
  key: "PLN-300",
  projectId: PROJECT,
  actor: "acc-sam",
  at: "2026-11-14T14:05:00Z",
  selfGenerated: false,
  statusChanged: false,
  matchFieldsChanged: true,
  removedFixVersions: [],
  addedFixVersions: [],
  ...over,
});

test("first update that adds the component and affects version matches the bug, once", async () => {
  const { uc, jira } = await withBug({ components: [], affectsVersions: [] }, CARDS());
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, null, "nothing to match on at create");
  jira.state.issues["PLN-300"].components = ["Google sync"];
  jira.state.issues["PLN-300"].affectsVersions = ["4.2"];
  assert.equal((await uc.onIssueUpdated(fieldsAdded(1))).matched, "c-PLN-212");
  assert.deepEqual(jira.writes.filter((w) => w.type === "link"), [{ type: "link", fromKey: "PLN-300", toKey: "PLN-212" }]);
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-300"));
  assert.equal(vm.kind, "incoming");

  // The same event again, and a later edit of the same fields, change nothing.
  assert.equal((await uc.onIssueUpdated(fieldsAdded(1))).matched, undefined);
  assert.equal((await uc.onIssueUpdated(fieldsAdded(2))).matched, undefined);
  assert.equal(jira.writes.filter((w) => w.type === "link").length, 1);
  assert.equal(jira.writes.filter((w) => w.key === "PLN-300" && w.type === "property").length, 1);
});

test("an update is matched step by step: component first, affects version later", async () => {
  const { uc, jira } = await withBug({ components: [], affectsVersions: [] }, CARDS());
  jira.state.issues["PLN-300"].components = ["Google sync"];
  assert.equal((await uc.onIssueUpdated(fieldsAdded(1))).matched, undefined, "no shared release yet");
  jira.state.issues["PLN-300"].affectsVersions = ["4.2"];
  assert.equal((await uc.onIssueUpdated(fieldsAdded(2))).matched, "c-PLN-212");
});

test("updates that touch other fields, or a card's own defect, never match", async () => {
  const { uc, jira } = await withBug({}, CARDS());
  assert.equal((await uc.onIssueUpdated(fieldsAdded(1, { matchFieldsChanged: false }))).matched, undefined);
  jira.state.issues["PLN-215"].components = ["Google sync"];
  const defect = fieldsAdded(2, { key: "PLN-215", eventId: "215:2" });
  assert.equal((await uc.onIssueUpdated(defect)).matched, undefined);
  assert.equal(jira.writes.length, 0);
});

test("multiple explicit links require a choice and do not add another link", async () => {
  const { uc, jira } = await withBug({ links: [{key:"PLN-212"}, {key:"PLN-215"}] }, CARDS());
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, null);
  await uc.confirmIncoming({defect:"PLN-215"}, ctxFor("PLN-300"));
  assert.deepEqual(jira.writes.map(w => w.type), ["property"]);
});

test("a stale or unauthorized confirmation never writes", async () => {
  const { uc, jira, ports } = await withBug({}, CARDS());
  const ctx = ctxFor("PLN-300");
  const choice = {defect:"PLN-212"};
  jira.state.issues["PLN-300"].components = [];
  await assert.rejects(uc.confirmIncoming(choice, ctx), {code:"CONFLICT"});
  ports.permissions.canEditIssue = async () => false;
  await assert.rejects(uc.confirmIncoming(choice, ctx), {code:"FORBIDDEN"});
  assert.deepEqual(jira.writes, []);
});

test("hidden candidates are never disclosed or selectable", async () => {
  const { uc, jira } = await setup({cards:CARDS(),hidden:["PLN-212"]});
  jira.state.issues["PLN-300"] = bug();
  assert.equal((await uc.getCardForIssue({}, ctxFor("PLN-300"))).kind, "none");
  await assert.rejects(uc.confirmIncoming({defect:"PLN-212"}, ctxFor("PLN-300")), {code:"CONFLICT"});
  assert.deepEqual(jira.writes, []);
});
