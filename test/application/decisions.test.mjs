// decide / ownIt (design notes): exact preview, exactly the intended writes, denial paths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, names, NOW } from "../support/world.mjs";
import { previewParts } from "../../src/domain/text/actionLines.js";
import { partsToText } from "../../src/domain/text/format.js";

const preview = (out) => partsToText(previewParts(out.preview, "UTC"), names);
const jiraWrites = (jira) => jira.writes.filter((w) => w.type !== "property");

async function fixMoved(over = {}) {
  const env = await setup({ cards: [card("PLN-215", over)] });
  env.jira.state.issues["PLN-215"].fixVersions = ["4.4"];
  env.jira.state.issues["PLN-215"].changelog = [{ field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-sam", at: NOW }];
  return env;
}

test("Bring the fix forward: preview, then exactly one fix version write; card unchanged", async () => {
  const { uc, jira, repo } = await fixMoved();
  const before = await repo.getCardByDefect("PLN-215");
  const asked = await uc.decide({ action: "bring-forward", confirm: false }, ctxFor("PLN-215"));
  assert.equal(preview(asked), "Will change: PLN-215 Fix version 4.4 → 4.3");
  assert.equal(jiraWrites(jira).length, 0, "nothing is written before confirm");

  const done = await uc.decide({ action: "bring-forward", confirm: true }, ctxFor("PLN-215"));
  assert.equal(done.confirmed, true);
  assert.deepEqual(jiraWrites(jira), [{ type: "fixVersions", key: "PLN-215", remove: ["4.4"], add: ["4.3"] }]);
  assert.deepEqual((await repo.getCardByDefect("PLN-215")).restsOn, before.restsOn);
  assert.equal((await repo.lastDecision("c-PLN-215")).action, "bring-forward");
  assert.equal("simulated" in (await repo.lastDecision("c-PLN-215")), false, "real clock: no simulated flag");
  assert.equal(done.card.state, "HOLDING");
  assert.ok(await repo.getIntent("PLN-215"), "app-assisted change is marked for the detector");
});

test("Bring the fix forward with the fix removed: 'Fix version → 4.3', nothing removed", async () => {
  const { uc, jira } = await fixMoved();
  jira.state.issues["PLN-215"].fixVersions = [];
  jira.state.issues["PLN-215"].changelog = [{ field: "fixVersion", from: "4.3", to: null, actor: "acc-sam", at: NOW }];
  const asked = await uc.decide({ action: "bring-forward", confirm: false }, ctxFor("PLN-215"));
  assert.equal(preview(asked), "Will change: PLN-215 Fix version → 4.3");
  await uc.decide({ action: "bring-forward", confirm: true }, ctxFor("PLN-215"));
  assert.deepEqual(jiraWrites(jira), [{ type: "fixVersions", key: "PLN-215", remove: [], add: ["4.3"] }]);
});

test("Bring the fix forward is refused when the original version is already released", async () => {
  const { uc, jira } = await fixMoved();
  jira.state.versions["4.3"].released = true;
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(vm.decisions.bringForward.disabled, "already-released");
  await assert.rejects(uc.decide({ action: "bring-forward", confirm: true }, ctxFor("PLN-215")), { code: "CONFLICT" });
  assert.equal(jiraWrites(jira).length, 0);
});

test("Keep, with new terms: the documented prefill, one comment, owner becomes you", async () => {
  const { uc, jira, repo } = await fixMoved();
  const asked = await uc.decide({ action: "keep", confirm: false }, ctxFor("PLN-215"));
  assert.equal(preview(asked), "Will change: PLN-215 terms → PLN-7 stays in Done · fix ships in 4.4 · due Jan 16 · owner You");
  const done = await uc.decide({ action: "keep", confirm: true, restsOn: asked.terms }, ctxFor("PLN-215"));
  const writes = jiraWrites(jira);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].type, "comment");
  assert.equal(partsToText(writes[0].parts, names), "Known issue terms changed by You: PLN-7 stays in Done · fix ships in 4.4 · due Jan 16");
  const saved = await repo.getCardByDefect("PLN-215");
  assert.equal(saved.owner, "acc-you");
  assert.deepEqual(saved.restsOn, asked.terms);
  assert.equal(done.card.state, "HOLDING");
});

test("Withdraw it: one comment, card closed", async () => {
  const { uc, jira, repo } = await fixMoved();
  const asked = await uc.decide({ action: "withdraw", confirm: false }, ctxFor("PLN-215"));
  assert.equal(preview(asked), "Will change: PLN-215 known issue → withdrawn");
  const done = await uc.decide({ action: "withdraw", confirm: true }, ctxFor("PLN-215"));
  assert.deepEqual(
    jiraWrites(jira).map((w) => partsToText(w.parts, names)),
    ["Known issue withdrawn by You"],
  );
  assert.equal((await repo.getCardByDefect("PLN-215")).withdrawn, true);
  assert.equal(done.card.state, "WITHDRAWN");
});

test("no decision is offered or accepted on a holding card", async () => {
  const { uc } = await setup({ cards: [card("PLN-215")] });
  await assert.rejects(uc.decide({ action: "withdraw", confirm: false }, ctxFor("PLN-215")), { code: "CONFLICT" });
});

test("permission denial: FORBIDDEN and no writes", async () => {
  const { uc, jira } = await fixMoved();
  jira.deny("PLN-215");
  await assert.rejects(uc.decide({ action: "withdraw", confirm: true }, ctxFor("PLN-215")), { code: "FORBIDDEN" });
  assert.equal(jira.writes.length, 0);
});

test("a failed Jira write leaves the card unchanged (PENDING_WRITE)", async () => {
  const { uc, jira, repo } = await fixMoved();
  jira.state.failWrites = true;
  await assert.rejects(uc.decide({ action: "withdraw", confirm: true }, ctxFor("PLN-215")), { code: "PENDING_WRITE" });
  assert.equal((await repo.getCardByDefect("PLN-215")).withdrawn, false);
  assert.equal(await repo.lastDecision("c-PLN-215"), null);
});

test("Own it on a NO_OWNER card: preview, then owner and terms saved, no Jira write", async () => {
  const { uc, jira, repo } = await setup({ cards: [card("PLN-240", { id: "auto-PLN-240", owner: null, origin: "silent-move", releases: ["4.3"], restsOn: [] })] });
  const restsOn = [{ kind: "fixIn", version: "4.4" }];
  const asked = await uc.ownIt({ restsOn, confirm: false }, ctxFor("PLN-240"));
  assert.equal(preview(asked), "Will change: PLN-240 owner → You · rests on fix ships in 4.4");
  const done = await uc.ownIt({ restsOn, confirm: true }, ctxFor("PLN-240"));
  assert.equal(done.card.state, "HOLDING");
  assert.equal((await repo.getCardByDefect("PLN-240")).owner, "acc-you");
  assert.equal(jiraWrites(jira).length, 0);
  await assert.rejects(uc.ownIt({ restsOn, confirm: true }, ctxFor("PLN-240")), { code: "CONFLICT" });
});

test("Own it is refused under the policy and for unknown versions", async () => {
  const { uc, jira } = await setup({ cards: [card("PLN-240", { owner: null, restsOn: [] })] });
  await assert.rejects(uc.ownIt({ restsOn: [{ kind: "fixIn", version: "9.9" }], confirm: false }, ctxFor("PLN-240")), {
    code: "INVALID_INPUT",
  });
  jira.state.issues["PLN-240"].labels = ["Security"];
  await assert.rejects(uc.ownIt({ restsOn: [{ kind: "fixIn", version: "4.4" }], confirm: false }, ctxFor("PLN-240")), {
    code: "POLICY_BLOCKED",
  });
});
