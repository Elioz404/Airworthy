// listByRelease, onVersionReleased and the scheduled reconcile (design notes).
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, projectCtx, PROJECT } from "../support/world.mjs";
import { releaseFooterText, releaseRowText } from "../../src/domain/text/actionLines.js";
import { headerText, reasonParts } from "../../src/domain/text/cardLines.js";
import { partsToText } from "../../src/domain/text/format.js";

const EXAMPLE_CARDS = () => [
  card("PLN-118", { owner: "acc-luis", releases: ["4.1"] }),
  card("PLN-212"),
  card("PLN-215"),
  card("PLN-240", { id: "auto-PLN-240", owner: null, origin: "silent-move", releases: ["4.3"], restsOn: [] }),
];

test("release list rows in project version order", async () => {
  const { uc } = await setup({ cards: EXAMPLE_CARDS() });
  const out = await uc.listByRelease({}, projectCtx());
  assert.deepEqual(out.rows.map(releaseRowText), [
    "4.1 · 1 known issue · holding",
    "4.2 · 2 known issues · holding",
    "4.3 · upcoming · 1 with no owner yet",
  ]);
  assert.equal(releaseFooterText(out.evaluatedAt, "UTC"), "as of 14:00 · computed when you open it");
});

test("release list omits defects the viewer cannot read", async () => {
  const { uc } = await setup({ cards: EXAMPLE_CARDS(), hidden: ["PLN-118", "PLN-212"] });
  const out = await uc.listByRelease({}, projectCtx());
  assert.deepEqual(out.rows.map(releaseRowText), [
    "4.2 · 1 known issue · holding",
    "4.3 · upcoming · 1 with no owner yet",
  ]);
  assert.equal(out.shown, 2);
  assert.equal(out.total, 2);
});

test("release of 4.3: partial closure, 'also in 4.3' on the open card, list follows", async () => {
  const { uc, jira, repo } = await setup({ cards: EXAMPLE_CARDS() });
  jira.state.versions["4.3"].released = true;
  jira.state.projectVersions[PROJECT].find((v) => v.name === "4.3").released = true;
  const out = await uc.onVersionReleased({ version: "4.3", projectId: PROJECT, at: "2026-11-14T14:00:00Z" });
  assert.equal(out.updated, 1, "only PLN-215 grows: PLN-240 is already in 4.3");

  assert.equal(headerText(await uc.getCardForIssue({}, ctxFor("PLN-212")), "UTC"), "Fixed in 4.3");
  const open = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(headerText(open, "UTC"), "Known issue in 4.2 and 4.3 · Needs a decision · also in 4.3");
  assert.equal(partsToText(reasonParts(open.reasons[0], "UTC")), "4.3 released without the fix");
  assert.equal(jira.state.issues["PLN-212"].properties.knownIssue.state, "fixed");
  assert.equal(jira.state.issues["PLN-7"].properties.holdingUp.holdingUpCount, 1);
  assert.deepEqual((await repo.getCardByDefect("PLN-118")).releases, ["4.1"], "closed cards keep their releases");

  const list = await uc.listByRelease({}, projectCtx());
  assert.deepEqual(list.rows.map(releaseRowText), [
    "4.1 · 0 known issues · 1 fixed in 4.3",
    "4.2 · 1 known issue · 1 needs a decision · 1 fixed in 4.3",
    "4.3 · 2 known issues · 1 needs a decision · 1 with no owner yet",
  ]);
});

test("reconcile: a due date passing with no human event surfaces past-due in the cache", async () => {
  const { uc, jira, clock } = await setup({ cards: [card("PLN-215")] });
  await uc.reconcile();
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "holding");
  assert.equal(jira.state.issues["PLN-7"].properties.holdingUp.holdingUpCount, 1);
  clock.set("2026-12-06T09:00:00Z");
  const out = await uc.reconcile();
  assert.equal(out.done, true);
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "needs-decision");
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(partsToText(reasonParts(vm.reasons[0], "UTC")), "Past due · Dec 5");
});

test("reconcile repairs a missing index from the card itself", async () => {
  const { uc, repo, kvs } = await setup({ cards: [card("PLN-215")] });
  kvs.store.delete("rests-on:PLN-7");
  await uc.reconcile();
  assert.deepEqual((await repo.listCardsRestingOn("PLN-7")).map((c) => c.id), ["c-PLN-215"]);
});

test("reconcile prunes idempotency markers older than 30 days", async () => {
  const { uc, repo, kvs, clock } = await setup({ cards: [] });
  await repo.markEvent("e-old", "c-1", "2026-09-01T00:00:00Z");
  await repo.markEvent("e-new", "c-1", "2026-11-14T00:00:00Z");
  clock.set("2026-11-14T14:00:00Z");
  await uc.reconcile();
  assert.deepEqual([...kvs.store.keys()].filter((k) => k.startsWith("event:")), ["event:e-new:c-1"]);
});
