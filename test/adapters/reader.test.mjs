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
    issuetype: { name: over.type ?? "Bug" },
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

function jira({ issues, histories = {}, versions = [], issueErrors = [], changelogPages = 1 }) {
  return mockRequestJira(({ method, path, body }) => {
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
  assert.equal(mock.calls.length, 2);
  assert.deepEqual(mock.calls[0].body.properties, ["knownIssue", "holdingUp"]);
  assert.deepEqual(mock.calls[1].body.issueIdsOrKeys, ["1"], "Done non-defect issues need no changelog");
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
