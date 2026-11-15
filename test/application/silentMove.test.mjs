// onIssueUpdated: silent-move detector (SPEC 8.1), grouping (SPEC 8.2), re-evaluation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, names, NOW, PROJECT, plannerIssues } from "../support/world.mjs";
import { readMoveLog } from "../../src/application/moveLog.js";
import { headerText, reasonParts } from "../../src/domain/text/cardLines.js";
import { moveLogParts } from "../../src/domain/text/actionLines.js";
import { partsToText } from "../../src/domain/text/format.js";

const move = (key, from, to, over = {}) => ({
  eventId: `${key}:${over.id ?? 1}`,
  key,
  projectId: PROJECT,
  actor: "acc-sam",
  at: NOW,
  selfGenerated: false,
  statusChanged: false,
  removedFixVersions: from ? [from] : [],
  addedFixVersions: to ? [to] : [],
  ...over,
});

const bulkIssues = (n) => {
  const issues = plannerIssues();
  for (let i = 1; i <= n; i++) issues[`PLN-${300 + i}`] = { ...issues["PLN-215"], fixVersions: ["4.4"], summary: `Bug ${i}` };
  return issues;
};

test("a silent move on a bug with no card creates a NO_OWNER card", async () => {
  const { uc, repo } = await setup({ cards: [] });
  await uc.onIssueUpdated(move("PLN-240", "4.3", "4.4"));
  const created = await repo.getCardByDefect("PLN-240");
  assert.equal(created.id, "auto-PLN-240");
  assert.equal(created.origin, "silent-move");
  assert.equal(created.owner, null);
  assert.deepEqual(created.releases, ["4.3"]);
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-240"));
  assert.equal(headerText(vm, "UTC"), "Known issue in 4.3 · No owner yet");
  assert.equal(vm.canOwn, true);
});

test("moves by one actor within 120 s group into one entry; another actor starts a new one", async () => {
  const { uc, repo, clock } = await setup({ cards: [], issues: bulkIssues(3) });
  for (let i = 1; i <= 3; i++) await uc.onIssueUpdated(move(`PLN-30${i}`, "4.3", "4.4", { at: `2026-11-14T14:00:${10 * i}Z` }));
  let log = await readMoveLog(repo, PROJECT);
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].keys, ["PLN-301", "PLN-302", "PLN-303"]);
  assert.equal(partsToText(moveLogParts({ ...log[0], noOwnerCount: 3 }, "UTC"), names), "3 moved out of 4.3 by Sam at 14:00 · no owner yet");

  clock.set("2026-11-14T15:00:00Z");
  await uc.onIssueUpdated(move("PLN-240", "4.3", "4.4", { actor: "acc-ana", at: "2026-11-14T15:00:00Z" }));
  log = await readMoveLog(repo, PROJECT);
  assert.equal(log.length, 2);
});

test("moves right after a release join one release entry, whoever moves", async () => {
  const issues = bulkIssues(2);
  const versions = { "4.3": { released: true, releaseDate: "2026-11-14" }, "4.4": { released: false, releaseDate: null } };
  const { uc, repo } = await setup({ cards: [], issues, versions });
  await uc.onVersionReleased({ version: "4.3", projectId: PROJECT, at: "2026-11-14T14:00:00Z" });
  await uc.onIssueUpdated(move("PLN-301", "4.3", "4.4", { at: "2026-11-14T14:00:30Z" }));
  await uc.onIssueUpdated(move("PLN-302", "4.3", "4.4", { actor: "acc-ana", at: "2026-11-14T14:01:30Z" }));
  const log = await readMoveLog(repo, PROJECT);
  assert.equal(log.length, 1);
  assert.equal(log[0].cause, "release");
  assert.equal(log[0].keys.length, 2);
});

test("a fix move on an open card: no new card, the card asks for a decision, cache follows", async () => {
  const { uc, repo, jira } = await setup({ cards: [card("PLN-215")] });
  jira.state.issues["PLN-215"].fixVersions = ["4.4"];
  jira.state.issues["PLN-215"].changelog = [{ field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-you", at: NOW }];
  const out = await uc.onIssueUpdated(move("PLN-215", "4.3", "4.4", { actor: "acc-you" }));
  assert.equal(out.refreshed, 1);
  assert.equal((await repo.getCardByDefect("PLN-215")).id, "c-PLN-215");
  assert.equal(jira.state.issues["PLN-215"].properties.knownIssue.state, "needs-decision");
  const vm = await uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(partsToText(reasonParts(vm.reasons[0], "UTC"), names), "Fix moved 4.3 → 4.4 by You at 14:00 · nobody decided");
});

test("a repeated eventId is ignored entirely", async () => {
  const { uc, repo } = await setup({ cards: [card("PLN-215")] });
  const evt = move("PLN-240", "4.3", "4.4");
  await uc.onIssueUpdated(evt);
  const second = await uc.onIssueUpdated(evt);
  assert.equal(second.refreshed, 0);
  assert.equal((await readMoveLog(repo, PROJECT)).length, 1);
});

test("released versions, done bugs and tasks are not silent moves", async () => {
  const issues = plannerIssues();
  const { uc, repo } = await setup({ cards: [], issues });
  await uc.onIssueUpdated(move("PLN-240", "4.2", "4.4"));
  await uc.onIssueUpdated(move("PLN-118", "4.3", "4.4"));
  await uc.onIssueUpdated(move("PLN-7", "4.3", null));
  assert.equal(await repo.getCardByDefect("PLN-240"), null);
  assert.equal(await repo.getCardByDefect("PLN-118"), null);
  assert.equal((await readMoveLog(repo, PROJECT)).length, 0);
});

test("an app-assisted change (stored intent) is not logged as a silent move", async () => {
  const { uc, repo } = await setup({ cards: [] });
  await repo.setIntent("PLN-240", { field: "fixVersion", remove: ["4.3"], add: ["4.4"], at: NOW });
  await uc.onIssueUpdated(move("PLN-240", "4.3", "4.4"));
  assert.equal(await repo.getCardByDefect("PLN-240"), null);
  assert.equal(await repo.getIntent("PLN-240"), null);
});
