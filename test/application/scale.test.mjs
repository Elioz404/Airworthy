// Bounded work on large projects: chunked reconcile with a resumable cursor, batched storage
// reads, triggers that read only what they need, and move rows that concurrent events cannot
// overwrite.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, NOW, PROJECT, plannerIssues } from "../support/world.mjs";
import { readMoveLog } from "../../src/application/moveLog.js";
import { releaseListPartialText } from "../../src/domain/text/actionLines.js";
import { AppError, ERROR_CODES } from "../../src/domain/errors.js";
import { LIMITS } from "../../src/domain/constants.js";
import * as seed from "../../src/application/example/seed.js";

const manyBugs = (n, over = {}) => {
  const issues = plannerIssues();
  for (let i = 1; i <= n; i++) issues[`PLN-${1000 + i}`] = { ...issues["PLN-215"], summary: `Bug ${i}`, ...over };
  return issues;
};
const manyCards = (n, over = {}) => Array.from({ length: n }, (_, i) => card(`PLN-${1000 + i + 1}`, over));

/** A clock that moves forward by `stepMs` every time it is read. */
function tickingClock(clock, stepMs) {
  let ms = Date.parse(clock.now());
  const now = () => {
    ms += stepMs;
    return new Date(ms).toISOString().replace(".000Z", "Z");
  };
  return { now, forProject: (projectId, at = now()) => clock.forProject(projectId, at) };
}

async function runUntilDone(uc, max = 20) {
  for (let i = 1; i <= max; i++) if ((await uc.reconcile()).done) return i;
  return -1;
}

test("reconcile on a large project pauses inside its budget and resumes at the stored card offset", async () => {
  const env = await setup({ cards: manyCards(300), issues: manyBugs(300) });
  const { makeUseCases } = await import("../../src/application/index.js");
  const uc = makeUseCases({ ...env.ports, clock: tickingClock(env.clock, 4_000) });

  const first = await uc.reconcile();
  assert.equal(first.done, false);
  const cursor = await env.settings.getCursor();
  assert.equal(cursor.project, 0);
  assert.ok(cursor.card > 0 && cursor.card < 300, "stopped inside the project, not at its start");

  assert.ok((await runUntilDone(uc)) > 0, "later runs finish the project instead of starting over");
  assert.equal(await env.settings.getCursor(), null);
  for (let i = 1; i <= 300; i++) assert.equal(env.jira.state.issues[`PLN-${1000 + i}`].properties.knownIssue.state, "holding");
});

test("a Jira time-budget error in a chunk saves the cursor at that chunk", async () => {
  const env = await setup({ cards: manyCards(60), issues: manyBugs(60) });
  const reader = env.ports.appReader;
  let failures = 1;
  env.ports.appReader = {
    ...reader,
    async readWorld(req) {
      if (failures-- > 0) throw new AppError(ERROR_CODES.UPSTREAM_UNAVAILABLE, { reason: "time-budget" });
      return reader.readWorld(req);
    },
  };
  const { makeUseCases } = await import("../../src/application/index.js");
  const uc = makeUseCases(env.ports);
  assert.equal((await uc.reconcile()).done, false);
  assert.deepEqual(await env.settings.getCursor(), { project: 0, card: 0 });
  assert.equal((await uc.reconcile()).done, true);
});

test("index checks are batched: far fewer storage reads than cards", async () => {
  const env = await setup({ cards: manyCards(100), issues: manyBugs(100) });
  env.kvs.calls.get = 0;
  await env.uc.reconcile();
  assert.ok(env.kvs.calls.batchGet > 0);
  assert.ok(env.kvs.calls.get < 30, `single reads: ${env.kvs.calls.get}`);
});

test("a new bug evaluates only the candidate cards, never the whole project", async () => {
  const cards = [...manyCards(60, { releases: ["4.1"] }), card("PLN-212")];
  const env = await setup({ cards, issues: manyBugs(60) });
  env.jira.state.issues["PLN-300"] = { ...plannerIssues()["PLN-215"], components: ["Google sync"], affectsVersions: ["4.2"] };
  const out = await env.uc.onIssueCreated({ key: "PLN-300", isBug: true, selfGenerated: false });
  assert.equal(out.matched, "c-PLN-212");
  const evaluatedKeys = env.jira.calls.readWorldKeys.slice(1).flat();
  assert.ok(!evaluatedKeys.some((k) => k.startsWith("PLN-10")), "cards in other releases are never read");
});

test("a release reads the world once per chunk and evaluates the grown cards in memory", async () => {
  const env = await setup({ cards: [card("PLN-215"), card("PLN-212")] });
  env.jira.state.versions["4.3"].released = true;
  const out = await env.uc.onVersionReleased({ version: "4.3", projectId: PROJECT, at: NOW });
  assert.equal(out.updated, 1);
  assert.equal(env.jira.calls.readWorld, 1);
  assert.equal(env.jira.state.issues["PLN-215"].properties.knownIssue.state, "needs-decision");
});

test("a release too large for one trigger is finished by the scheduled reconcile", async () => {
  const env = await setup({ cards: manyCards(120), issues: manyBugs(120) });
  env.jira.state.versions["4.3"].released = true;
  const { makeUseCases } = await import("../../src/application/index.js");
  const slow = makeUseCases({ ...env.ports, clock: tickingClock(env.clock, 4_000) });
  const out = await slow.onVersionReleased({ version: "4.3", projectId: PROJECT, at: NOW });
  assert.equal(out.done, false);
  assert.equal((await env.repo.listPendingReleases()).length, 1);

  assert.ok((await runUntilDone(slow)) > 0);
  assert.deepEqual(await env.repo.listPendingReleases(), []);
  for (const c of await env.repo.listProjectCards(PROJECT)) assert.deepEqual(c.alsoIn, ["4.3"], c.defect);
});

test("silent-move detection reads only the removed version and skips the changelog", async () => {
  const env = await setup({ cards: [] });
  const out = await env.uc.onIssueUpdated({
    eventId: "x:1",
    key: "PLN-240",
    projectId: PROJECT,
    actor: "acc-sam",
    at: NOW,
    selfGenerated: false,
    statusChanged: false,
    removedFixVersions: ["4.3"],
    removedVersionIds: { "4.3": "102" },
    addedFixVersions: ["4.4"],
  });
  assert.equal(out.refreshed, 1);
  assert.equal(env.jira.calls.getVersion, 1);
  assert.equal(env.jira.calls.listProjectVersions, 0);
  assert.equal((await env.repo.getCardByDefect("PLN-240")).origin, "silent-move");
});

test("concurrent fix version moves all land in the move log", async () => {
  const env = await setup({ cards: [], issues: manyBugs(5, { fixVersions: ["4.4"] }) });
  const move = (i) => ({
    eventId: `m:${i}`,
    key: `PLN-${1000 + i}`,
    projectId: PROJECT,
    actor: "acc-sam",
    at: `2026-11-14T14:00:0${i}Z`,
    selfGenerated: false,
    statusChanged: false,
    removedFixVersions: ["4.3"],
    addedFixVersions: ["4.4"],
  });
  await Promise.all([1, 2, 3, 4, 5].map((i) => env.uc.onIssueUpdated(move(i))));
  const log = await readMoveLog(env.repo, PROJECT);
  assert.equal(log.length, 1);
  assert.equal(log[0].keys.length, 5);
});

test("the release list evaluates at most the newest cards and says so", async () => {
  const total = LIMITS.RELEASE_LIST_CARDS + 10;
  const env = await setup({ cards: manyCards(total), issues: manyBugs(total) });
  const out = await env.uc.listByRelease({}, { accountId: "acc-you", projectId: PROJECT, timezone: "UTC" });
  assert.equal(out.shown, LIMITS.RELEASE_LIST_CARDS);
  assert.equal(out.total, total);
  assert.equal(releaseListPartialText(out.shown, out.total), `Counting the ${out.shown} newest of ${total} known issues`);
});

test("example card terms name an issue and a version the seed creates", () => {
  const { doneRef, fixIn } = seed.EXAMPLE_CARD_TERMS;
  assert.ok(seed.EXAMPLE_ISSUES.some((s) => s.ref === doneRef && s.done));
  assert.ok(seed.EXAMPLE_VERSIONS.some((v) => v.name === fixIn && !v.released));
});

test("a second matching defect in a later batch prevents automatic linking", async () => {
  const n = LIMITS.TRIGGER_CARD_BATCH + 1;
  const issues = manyBugs(n, {components:["Other"]});
  for (const i of [1,n]) issues["PLN-"+(1000+i)].components = ["Shared"];
  issues["PLN-300"] = {...issues["PLN-215"], links:[], components:["Shared"], affectsVersions:["4.2"]};
  const env = await setup({cards:manyCards(n, {releases:["4.2"]}), issues});
  assert.equal((await env.uc.onIssueCreated({key:"PLN-300"})).matched, null);
  assert.deepEqual(env.jira.writes, []);
  assert.equal((await env.uc.getCardForIssue({}, {issueKey:"PLN-300"})).options.length, 2);
});
