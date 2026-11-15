// onIssueCreated: incoming-match rule (SPEC 8.4) and the incoming card (SPEC 2.3).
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
    ["property", "link"],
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

test("several structured candidates: the lowest defect number wins", async () => {
  const cards = [card("PLN-212"), card("PLN-118", { releases: ["4.2"] })];
  const { uc, jira } = await withBug({}, cards);
  jira.state.issues["PLN-118"].components = ["Google sync"];
  jira.state.issues["PLN-118"].done = false;
  assert.equal((await uc.onIssueCreated(ctxCreated)).matched, "c-PLN-118");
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
