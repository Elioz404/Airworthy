// proposeTerms / shipAsKnownIssue (design notes): proposals, policy, permissions, terms checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, terms } from "../support/world.mjs";
import { headerText } from "../../src/domain/text/cardLines.js";

const shipInput = () => ({ restsOn: terms(), releases: ["4.2"], customerNote: "" });

test("proposed terms: Done non-bug links, earliest unreleased fix, due from today + 21 days", async () => {
  const { uc, jira } = await setup();
  jira.state.issues["PLN-215"].links = [
    { key: "PLN-7", isBug: false, done: true },
    { key: "PLN-212", isBug: true, done: true },
  ];
  const out = await uc.proposeTerms({}, ctxFor("PLN-215"));
  assert.deepEqual(out.restsOn, [
    { kind: "done", key: "PLN-7" },
    { kind: "fixIn", version: "4.3" },
    { kind: "due", at: "2026-12-05T17:00:00Z" },
  ]);
  assert.deepEqual(out.releases, ["4.2"]);
  assert.equal(out.blocked, false);
  assert.equal(out.hasOpenCard, false);
});

test("ship creates an explicit card owned by the shipper and evaluates it", async () => {
  const { uc, repo, jira } = await setup();
  const vm = await uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215"));
  assert.equal(headerText(vm, "UTC"), "Known issue in 4.2 · Holding");
  const saved = await repo.getCardByDefect("PLN-215");
  assert.equal(saved.owner, "acc-you");
  assert.equal(saved.origin, "explicit");
  assert.deepEqual((await repo.listCardsRestingOn("PLN-7")).map((c) => c.id), ["c-PLN-215"]);
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "holding");
});

test("policy: a bug labelled security cannot be shipped", async () => {
  const { uc, repo, jira } = await setup();
  jira.state.issues["PLN-215"].labels = ["security"];
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "POLICY_BLOCKED" });
  assert.equal(await repo.getCardByDefect("PLN-215"), null);
  assert.equal((await uc.proposeTerms({}, ctxFor("PLN-215"))).blocked, true);
});

test("policy edited in Setup applies to components too", async () => {
  const { uc, jira, settings } = await setup();
  await uc.savePolicy({ labels: [], components: [" Outlook sync "] }, { accountId: "acc-you", projectId: "10001" });
  assert.deepEqual((await settings.getPolicy("10001")).components, ["Outlook sync"]);
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "POLICY_BLOCKED" });
  jira.deny("project:10001");
  await assert.rejects(uc.savePolicy({ labels: [], components: [] }, { accountId: "acc-x", projectId: "10001" }), { code: "FORBIDDEN" });
});

test("policy is per project: an admin of another project cannot loosen this project's policy", async () => {
  const { uc, jira, settings } = await setup();
  jira.state.issues["PLN-215"].labels = ["security"];
  await uc.savePolicy({ labels: [], components: [] }, { accountId: "acc-you", projectId: "20002" });
  assert.deepEqual((await settings.getPolicy("20002")).labels, []);
  assert.deepEqual((await settings.getPolicy("10001")).labels, ["security", "data-loss"]);
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "POLICY_BLOCKED" });
  assert.equal((await uc.proposeTerms({}, ctxFor("PLN-215"))).blocked, true);
  assert.deepEqual((await uc.getSetup({}, { accountId: "acc-you", projectId: "20002" })).policy.labels, []);
});

test("permission denial: no Edit issues, no card", async () => {
  const { uc, repo, jira } = await setup();
  jira.deny("PLN-215");
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "FORBIDDEN" });
  assert.equal(await repo.getCardByDefect("PLN-215"), null);
});

test("a defect the viewer cannot read is not found", async () => {
  const { uc } = await setup({ hidden: ["PLN-215"] });
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "NOT_FOUND" });
});

test("only open bugs, once, with known versions and not resting on itself", async () => {
  const { uc } = await setup({ cards: [card("PLN-212")] });
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-7")), { code: "CONFLICT" });
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-118")), { code: "CONFLICT" });
  await assert.rejects(uc.shipAsKnownIssue({ ...shipInput(), releases: ["9.9"] }, ctxFor("PLN-215")), { code: "INVALID_INPUT" });
  await assert.rejects(uc.shipAsKnownIssue({ ...shipInput(), restsOn: terms("PLN-215") }, ctxFor("PLN-215")), { code: "INVALID_INPUT" });
  await uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215"));
  await assert.rejects(uc.shipAsKnownIssue(shipInput(), ctxFor("PLN-215")), { code: "CONFLICT" });
});
