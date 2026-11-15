// JiraReader with a mocked requestJira: batching, pagination, unreadable mapping, call budget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHttp } from "../../src/adapters/jira/http.js";
import { makeJiraReader } from "../../src/adapters/jira/reader.js";
import { evaluate } from "../../src/domain/evaluate.js";
import { mockRequestJira, response, noSleep } from "../support/mockRequestJira.mjs";
import { silentLogger } from "../support/fakes/fakeJira.mjs";

const rawIssue = (id, key, over = {}) => ({
  id,
  key,
  fields: {
    status: { name: over.done ? "Done" : "In Progress", statusCategory: { key: over.done ? "done" : "indeterminate" } },
    fixVersions: over.fixVersions ?? [],
    issuetype: over.typeId ? { id: over.typeId, name: over.type } : { name: over.type ?? "Bug" },
    labels: [],
    components: [{ name: "Google sync" }],
    versions: [{ name: "4.2" }],
    issuelinks: [],
    project: { id: "10001" },
    summary: `Summary ${key}`,
  },
  properties: over.properties ?? {},
});
const v = (name, released) => ({ id: name, name, released, releaseDate: null });

function jira({ issues, histories = {}, versions = [], issueErrors = [], changelogPages = 1, issueTypes = null, statuses = null }) {
  return mockRequestJira(({ method, path, body }) => {
    if (path === "/rest/api/3/status") return statuses ? response(200, statuses) : response(404, {});
    if (path === "/rest/api/3/issuetype") return issueTypes ? response(200, issueTypes) : response(404, {});
    if (path === "/rest/api/3/issue/bulkfetch") {
      return response(200, { issues: issues.filter((i) => body.issueIdsOrKeys.includes(i.key)), issueErrors });
    }
    if (path === "/rest/api/3/changelog/bulkfetch") {
      const page = body.nextPageToken ? Number(body.nextPageToken) : 0;
      const logs = body.issueIdsOrKeys.map((id) => ({ issueId: id, changeHistories: page === 0 ? (histories[id] ?? []) : [] }));
      return response(200, { issueChangeLogs: logs, nextPageToken: page + 1 < changelogPages ? String(page + 1) : undefined });
    }
    if (method === "GET" && path.startsWith("/rest/api/3/project/10001/version")) {
      const startAt = Number(new URLSearchParams(path.split("?")[1]).get("startAt"));
      const values = versions.slice(startAt, startAt + 2);
      return response(200, { values, isLast: startAt + 2 >= versions.length });
    }
    return response(404, {});
  });
}
const readerFor = (mock) => makeJiraReader({ http: makeHttp({ requestJira: mock.requestJira, sleep: noSleep }), logger: silentLogger() });

test("one card: bulkfetch + changelog (merged fix version move) + nothing else", async () => {
  const mock = jira({
    issues: [rawIssue("1", "PLN-215", { fixVersions: [v("4.4", false)] }), rawIssue("2", "PLN-7", { done: true, type: "Task" })],
    histories: {
      1: [
        {
          author: { accountId: "acc-sam" },
          created: "2026-11-16T10:15:00.000+0000",
          items: [
            { fieldId: "fixVersions", fromString: "4.3", toString: null },
            { fieldId: "fixVersions", fromString: null, toString: "4.4" },
            { fieldId: "summary", fromString: "a", toString: "b" },
          ],
        },
      ],
    },
  });
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-215", "PLN-7"], defectKeys: ["PLN-215"], versionNames: ["4.4"] });
  const lookups = new Set(["/rest/api/3/issuetype", "/rest/api/3/status"]);
  const calls = mock.calls.filter((c) => !lookups.has(c.path));
  assert.equal(mock.calls.length - calls.length, 2, "issue types and statuses are read once per invocation");
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body.properties, ["knownIssue", "holdingUp"]);
  assert.deepEqual(calls[1].body.issueIdsOrKeys, ["1"], "Done non-defect issues need no changelog");
  assert.deepEqual(world.issues["PLN-215"].changelog, [
    { field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-sam", at: "2026-11-16T10:15:00Z" },
  ]);
  assert.equal(world.issues["PLN-7"].done, true);
  assert.deepEqual(world.versions["4.4"], { released: false, releaseDate: null });
  const card = { defect: "PLN-215", owner: "a", withdrawn: false, restsOn: [{ kind: "done", key: "PLN-7" }, { kind: "fixIn", version: "4.3" }] };
  world.versions["4.3"] = { released: false };
  assert.equal(evaluate(card, world, "2026-11-20T00:00:00Z").reasons[0].to, "4.4");
});

test("keys missing from the response or in issueErrors are unreadable, never thrown", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215")], issueErrors: [{ issueIdsOrKeys: ["PLN-9"] }] });
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-215", "PLN-9"] });
  assert.deepEqual(world.unreadable, ["PLN-9"]);
});

test("a 403 on bulkfetch makes every key in that chunk unreadable", async () => {
  const mock = mockRequestJira(() => response(403, {}));
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-1", "PLN-2"] });
  assert.deepEqual(world.unreadable, ["PLN-1", "PLN-2"]);
});

test("more than 100 keys are fetched in chunks of 100", async () => {
  const keys = Array.from({ length: 205 }, (_, i) => `PLN-${i + 1}`);
  const mock = jira({ issues: keys.map((k, i) => rawIssue(String(i + 1), k, { done: true })) });
  const world = await readerFor(mock).readWorld({ issueKeys: keys });
  const bulk = mock.calls.filter((c) => c.path === "/rest/api/3/issue/bulkfetch");
  assert.deepEqual(bulk.map((c) => c.body.issueIdsOrKeys.length), [100, 100, 5]);
  assert.equal(Object.keys(world.issues).length, 205);
});

test("changelog pages follow nextPageToken", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215")], changelogPages: 3 });
  await readerFor(mock).readWorld({ issueKeys: ["PLN-215"] });
  const pages = mock.calls.filter((c) => c.path === "/rest/api/3/changelog/bulkfetch").map((c) => c.body.nextPageToken);
  assert.deepEqual(pages, [undefined, "1", "2"]);
});

test("a fixIn version not on any issue is read from the project versions (paginated)", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215")], versions: [v("4.1", true), v("4.2", true), v("4.3", false)] });
  const reader = readerFor(mock);
  const world = await reader.readWorld({ issueKeys: ["PLN-215"], defectKeys: ["PLN-215"], versionNames: ["4.3"] });
  assert.deepEqual(world.versions["4.3"], { released: false, releaseDate: null });
  const list = await reader.listProjectVersions("10001");
  assert.deepEqual(list.map((x) => [x.name, x.order]), [["4.1", 0], ["4.2", 1], ["4.3", 2]]);
});

test("a changelog failure makes the affected issues unreadable (fail closed)", async () => {
  const mock = mockRequestJira(({ path }) =>
    path === "/rest/api/3/issue/bulkfetch" ? response(200, { issues: [rawIssue("1", "PLN-215")] }) : response(500, {}),
  );
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-215"] });
  assert.deepEqual(world.unreadable, ["PLN-215"]);
  assert.equal(world.issues["PLN-215"], undefined);
});

test("a bug is recognised by its untranslated type, whatever the site language", async () => {
  const mock = jira({
    issues: [rawIssue("1", "PLN-6", { typeId: "10005", type: "Error" }), rawIssue("2", "PLN-7", { typeId: "10003", type: "Tarea", done: true })],
    issueTypes: [
      { id: "10005", name: "Error", untranslatedName: "Bug" },
      { id: "10003", name: "Tarea", untranslatedName: "Task" },
    ],
  });
  const reader = readerFor(mock);
  const world = await reader.readWorld({ issueKeys: ["PLN-6", "PLN-7"], withChangelog: false });
  assert.equal(world.issues["PLN-6"].isBug, true);
  assert.equal(world.issues["PLN-7"].isBug, false);
  await reader.readWorld({ issueKeys: ["PLN-6"], withChangelog: false });
  assert.equal(mock.calls.filter((c) => c.path === "/rest/api/3/issuetype").length, 1, "cached per reader");
});

test("if issue types cannot be read, only the English name counts (never a crash)", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-6", { type: "Bug" }), rawIssue("2", "PLN-8", { typeId: "10005", type: "Error" })] });
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-6", "PLN-8"], withChangelog: false });
  assert.equal(world.issues["PLN-6"].isBug, true);
  assert.equal(world.issues["PLN-8"].isBug, false);
});

test("leaving a localized done status counts as leaving Done, with actor and time", async () => {
  const mock = jira({
    issues: [rawIssue("7", "PLN-1", { type: "Task" })],
    statuses: [
      { id: "10002", name: "Finalizada", statusCategory: { key: "done" } },
      { id: "3", name: "En curso", statusCategory: { key: "indeterminate" } },
    ],
    histories: {
      7: [
        {
          author: { accountId: "acc-eng" },
          created: "2026-11-18T14:02:00.000+0000",
          items: [{ fieldId: "status", from: "10002", fromString: "Finalizada", to: "3", toString: "En curso" }],
        },
      ],
    },
  });
  const world = await readerFor(mock).readWorld({ issueKeys: ["PLN-1"], defectKeys: ["PLN-1"] });
  assert.deepEqual(world.issues["PLN-1"].changelog, [
    { field: "status", from: "Done", to: "En curso", actor: "acc-eng", at: "2026-11-18T14:02:00Z" },
  ]);
  const card = { defect: "PLN-9", owner: "a", withdrawn: false, restsOn: [{ kind: "done", key: "PLN-1" }] };
  world.issues["PLN-9"] = { done: false, fixVersions: [], changelog: [] };
  const r = evaluate(card, world, "2026-11-18T15:00:00Z");
  assert.deepEqual(r.reasons, [{ code: "left-done", key: "PLN-1", actor: "acc-eng", at: "2026-11-18T14:02:00Z" }]);
});

test("one reader keeps what it read: the same issues are fetched once per invocation", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215"), rawIssue("2", "PLN-7", { done: true, type: "Task" })] });
  const reader = readerFor(mock);
  const req = { issueKeys: ["PLN-215", "PLN-7"], defectKeys: ["PLN-215"] };
  const first = await reader.readWorld(req);
  const sent = mock.calls.length;
  const again = await reader.readWorld(req);
  assert.equal(mock.calls.length, sent, "nothing is fetched twice");
  assert.deepEqual(again, first);
  await reader.readWorld({ issueKeys: ["PLN-215", "PLN-300"], defectKeys: ["PLN-215"] });
  const bulk = mock.calls.filter((c) => c.path === "/rest/api/3/issue/bulkfetch");
  assert.deepEqual(bulk.at(-1).body.issueIdsOrKeys, ["PLN-300"], "only keys not read yet are fetched");
});

test("forget and noteProperty keep a write of the same invocation visible", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215")] });
  const reader = readerFor(mock);
  const req = { issueKeys: ["PLN-215"], defectKeys: ["PLN-215"] };
  await reader.readWorld(req);
  reader.noteProperty("PLN-215", "knownIssue", { hash: "h1" });
  const sent = mock.calls.length;
  assert.deepEqual((await reader.readWorld(req)).issues["PLN-215"].properties.knownIssue, { hash: "h1" });
  assert.equal(mock.calls.length, sent);
  reader.forget(["PLN-215"]);
  await reader.readWorld(req);
  assert.deepEqual(
    mock.calls.slice(sent).map((c) => c.path),
    ["/rest/api/3/issue/bulkfetch", "/rest/api/3/changelog/bulkfetch"],
    "a forgotten issue is fetched again with its changelog",
  );
});

test("issue types and statuses are requested beside the first issue read, not after it", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-215")], issueTypes: [], statuses: [] });
  await readerFor(mock).readWorld({ issueKeys: ["PLN-215"], defectKeys: ["PLN-215"] });
  const paths = mock.calls.map((c) => c.path);
  assert.equal(paths.at(-1), "/rest/api/3/changelog/bulkfetch");
  assert.deepEqual(new Set(paths.slice(0, 3)), new Set(["/rest/api/3/issue/bulkfetch", "/rest/api/3/issuetype", "/rest/api/3/status"]));
});

test("project versions are read once per invocation and a failed read is tried again", async () => {
  let fail = true;
  const mock = mockRequestJira(({ path }) => {
    if (path.startsWith("/rest/api/3/project/10001/version")) {
      if (fail) return response(500, {});
      return response(200, { values: [v("4.3", false)], isLast: true });
    }
    return response(404, {});
  });
  const reader = readerFor(mock);
  await assert.rejects(reader.listProjectVersions("10001"));
  fail = false;
  assert.equal((await reader.listProjectVersions("10001")).length, 1);
  await reader.listProjectVersions("10001");
  assert.equal(mock.calls.length, 2);
});

const consentOn = (failing) =>
  mockRequestJira(({ path }) => {
    if (path.startsWith(failing)) {
      const e = new Error("consent");
      e.name = "NEEDS_AUTHENTICATION_ERR";
      throw e;
    }
    if (path === "/rest/api/3/issue/bulkfetch") return response(200, { issues: [rawIssue("1", "PLN-1")] });
    if (path === "/rest/api/3/changelog/bulkfetch") return response(200, { issueChangeLogs: [] });
    return response(404, {});
  });

for (const failing of ["/rest/api/3/issue/bulkfetch", "/rest/api/3/changelog/bulkfetch", "/rest/api/3/issuetype", "/rest/api/3/status"]) {
  test(`the consent error from ${failing} reaches the caller untouched`, async () => {
    const reader = readerFor(consentOn(failing));
    await assert.rejects(reader.readWorld({ issueKeys: ["PLN-1"], defectKeys: ["PLN-1"] }), { name: "NEEDS_AUTHENTICATION_ERR" });
  });
}

test("a spent time budget is passed on, not counted as unreadable", async () => {
  const mock = jira({ issues: [rawIssue("1", "PLN-1")] });
  const http = makeHttp({ requestJira: mock.requestJira, sleep: noSleep, budgetMs: 0 });
  const reader = makeJiraReader({ http, logger: silentLogger() });
  await assert.rejects(reader.readWorld({ issueKeys: ["PLN-1"] }), (e) => e.details?.reason === "time-budget");
});
