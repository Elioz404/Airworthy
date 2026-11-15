// Writer, permissions, mappers and event mapping against captured payload shapes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHttp } from "../../src/adapters/jira/http.js";
import { makeJiraWriter, partsToAdf } from "../../src/adapters/jira/writer.js";
import { makePermissions } from "../../src/adapters/jira/permissions.js";
import { mapHistory, normalizeInstant } from "../../src/adapters/jira/mappers.js";
import { mapIssueUpdated, mapVersionReleased } from "../../src/adapters/jira/eventMapper.js";
import { mockRequestJira, response, noSleep } from "../support/mockRequestJira.mjs";

const httpOf = (mock) => makeHttp({ requestJira: mock.requestJira, sleep: noSleep });

test("writer: user writes and app writes go to the right identity with the right bodies", async () => {
  const user = mockRequestJira(() => response(204));
  const app = mockRequestJira(() => response(204));
  const w = makeJiraWriter({ userHttp: httpOf(user), appHttp: httpOf(app) });
  await w.setFixVersions("PLN-215", { remove: ["4.4"], add: ["4.3"] });
  await w.addComment("PLN-215", ["Known issue withdrawn by ", { user: "acc-you" }]);
  await w.setIssueProperty("PLN-215", "knownIssue", { state: "holding" });
  await w.addLink("PLN-300", "PLN-212");
  assert.deepEqual(user.calls[0], {
    method: "PUT",
    path: "/rest/api/3/issue/PLN-215",
    body: { update: { fixVersions: [{ remove: { name: "4.4" } }, { add: { name: "4.3" } }] } },
  });
  assert.deepEqual(user.calls[1].body.body.content[0].content, [
    { type: "text", text: "Known issue withdrawn by " },
    { type: "mention", attrs: { id: "acc-you" } },
  ]);
  assert.deepEqual(app.calls.map((c) => c.path), ["/rest/api/3/issue/PLN-215/properties/knownIssue", "/rest/api/3/issueLink"]);
  assert.deepEqual(app.calls[1].body, { type: { name: "Relates" }, inwardIssue: { key: "PLN-300" }, outwardIssue: { key: "PLN-212" } });
});

test("ADF drops empty text nodes", () => {
  assert.deepEqual(partsToAdf(["", "a", { user: "" }]).content[0].content, [{ type: "text", text: "a" }]);
});

test("permissions: explicit yes only; 403/404 are a no; 5xx is an error", async () => {
  const yes = mockRequestJira(() => response(200, { permissions: { EDIT_ISSUES: { havePermission: true } } }));
  assert.equal(await makePermissions({ http: httpOf(yes) }).canEditIssue("PLN-1"), true);
  assert.equal(yes.calls[0].path, "/rest/api/3/mypermissions?issueKey=PLN-1&permissions=EDIT_ISSUES");
  const no = mockRequestJira(() => response(200, { permissions: {} }));
  assert.equal(await makePermissions({ http: httpOf(no) }).canEditIssue("PLN-1"), false);
  const denied = mockRequestJira(() => response(404, {}));
  assert.equal(await makePermissions({ http: httpOf(denied) }).canAdministerProject("10001"), false);
  const down = mockRequestJira(() => response(500, {}));
  await assert.rejects(makePermissions({ http: httpOf(down) }).canEditIssue("PLN-1"), { code: "UPSTREAM_UNAVAILABLE" });
});

test("mappers: Jira offsets normalize to strict ISO; status by field id; unpaired moves", () => {
  assert.equal(normalizeInstant("2026-11-16T10:15:00.000+0100"), "2026-11-16T09:15:00Z");
  assert.equal(normalizeInstant("nonsense"), null);
  const entries = mapHistory({
    author: { accountId: "a" },
    created: "2026-11-16T10:15:00.000+0000",
    items: [
      { fieldId: "status", field: "Estado", fromString: "Done", toString: "In Progress" },
      { fieldId: "fixVersions", fromString: "4.3", toString: null },
      { fieldId: "fixVersions", fromString: "4.4", toString: null },
      { fieldId: "fixVersions", fromString: null, toString: "4.5" },
    ],
  });
  assert.deepEqual(
    entries.map((e) => [e.field, e.from, e.to]),
    [
      ["status", "Done", "In Progress"],
      ["fixVersion", "4.3", "4.5"],
      ["fixVersion", "4.4", null],
    ],
  );
});

test("events: updated:issue and released:version payloads map to domain events", () => {
  const e = mapIssueUpdated(
    {
      issue: { id: "1", key: "PLN-215", fields: { project: { id: 10001 }, updated: "2026-11-16T10:15:00.000+0000" } },
      changelog: { id: "77", items: [{ fieldId: "fixVersions", from: "10043", fromString: "4.3", to: "10044", toString: "4.4" }, { field: "status" }] },
      atlassianId: "acc-sam",
    },
    "2026-01-01T00:00:00Z",
  );
  assert.deepEqual(e, {
    eventId: "1:77",
    key: "PLN-215",
    projectId: "10001",
    actor: "acc-sam",
    at: "2026-11-16T10:15:00Z",
    selfGenerated: false,
    statusChanged: true,
    matchFieldsChanged: false,
    removedFixVersions: ["4.3"],
    removedVersionIds: { "4.3": "10043" },
    addedFixVersions: ["4.4"],
  });
  const changed = (items) => mapIssueUpdated({ issue: { id: "2", key: "PLN-300", fields: {} }, changelog: { id: "9", items } }, "T").matchFieldsChanged;
  assert.equal(changed([{ fieldId: "components", toString: "Google sync" }]), true);
  assert.equal(changed([{ field: "Version", toString: "4.2" }]), true, "affects version, by field name");
  assert.equal(changed([{ fieldId: "fixVersions", toString: "4.3" }]), false);
  assert.deepEqual(mapVersionReleased({ version: { id: 5, name: "4.3", projectId: 10001 } }, "T"), {
    versionId: "5",
    version: "4.3",
    projectId: "10001",
    actor: null,
    at: "T",
  });
});

test("writer: every write reaches the readers of the same invocation", async () => {
  const seen = [];
  const reader = { forget: (keys) => seen.push(["forget", ...keys]), noteProperty: (key, p) => seen.push(["note", key, p]) };
  const ok = mockRequestJira(() => response(204));
  const w = makeJiraWriter({ userHttp: httpOf(ok), appHttp: httpOf(ok), readers: [reader] });
  await w.setIssueProperty("PLN-215", "knownIssue", { hash: "h" });
  await w.setFixVersions("PLN-215", { remove: [], add: ["4.3"] });
  await w.addLink("PLN-300", "PLN-212");
  await w.addComment("PLN-215", ["x"]);
  const down = mockRequestJira(() => response(500, {}));
  const failing = makeJiraWriter({ userHttp: httpOf(down), appHttp: httpOf(down), readers: [reader] });
  await assert.rejects(failing.setIssueProperty("PLN-9", "knownIssue", {}));
  assert.deepEqual(seen, [
    ["note", "PLN-215", "knownIssue"],
    ["forget", "PLN-215"],
    ["forget", "PLN-300", "PLN-212"],
    ["forget", "PLN-9"],
  ]);
});

test("permissions: a Jira admin without the project role can administer the project", async () => {
  const admin = mockRequestJira(() =>
    response(200, { permissions: { ADMINISTER_PROJECTS: { havePermission: false }, ADMINISTER: { havePermission: true } } }),
  );
  assert.equal(await makePermissions({ http: makeHttp({ requestJira: admin.requestJira, sleep: noSleep }) }).canAdministerProject("10202"), true);
  assert.equal(admin.calls.length, 1, "one call checks both permissions");
  const neither = mockRequestJira(() =>
    response(200, { permissions: { ADMINISTER_PROJECTS: { havePermission: false }, ADMINISTER: { havePermission: false } } }),
  );
  assert.equal(await makePermissions({ http: makeHttp({ requestJira: neither.requestJira, sleep: noSleep }) }).canAdministerProject("10202"), false);
});

test("permissions: Jira admin is the global ADMINISTER permission, explicit yes only", async () => {
  const admin = mockRequestJira(() => response(200, { permissions: { ADMINISTER: { havePermission: true } } }));
  assert.equal(await makePermissions({ http: makeHttp({ requestJira: admin.requestJira, sleep: noSleep }) }).isJiraAdmin(), true);
  assert.equal(admin.calls[0].path, "/rest/api/3/mypermissions?permissions=ADMINISTER");
  const no = mockRequestJira(() => response(200, { permissions: {} }));
  assert.equal(await makePermissions({ http: makeHttp({ requestJira: no.requestJira, sleep: noSleep }) }).isJiraAdmin(), false);
});

test("changelog bulkfetch payload as Jira sends it: epoch-ms time, missing toString", () => {
  // Shape captured from a live site: `created` is a number and the removal item has no toString.
  const history = {
    author: { accountId: "acc-elioz" },
    created: 1794716420020,
    items: [
      { field: "Fix Version", fieldId: "fixVersions", from: "10102", fromString: "4.3" },
      { field: "Fix Version", fieldId: "fixVersions", to: "10103", toString: "4.4" },
    ],
  };
  assert.deepEqual(mapHistory(history), [
    { field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-elioz", at: new Date(1794716420020).toISOString().replace(".000Z", "Z") },
  ]);
  assert.equal(normalizeInstant(1794716420020), new Date(1794716420020).toISOString().replace(".000Z", "Z"));
  assert.equal(normalizeInstant(Number.NaN), null);
});
