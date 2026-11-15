// setUpExampleProject / cleanUpExample (SPEC 11): preview before writes, exact cleanup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, projectCtx } from "../support/world.mjs";
import { readMoveLog } from "../../src/application/moveLog.js";
import { cleanupResultText, releaseRowText, setupPreviewText } from "../../src/domain/text/actionLines.js";

function fakeGateway(jira) {
  const calls = [];
  let n = 0;
  const gw = {
    calls,
    takenKeys: new Set(),
    async isProjectKeyTaken(key) {
      return gw.takenKeys.has(key);
    },
    async createProject(p) {
      calls.push(["project", p.key]);
      jira.state.projectVersions["20001"] = [];
      return { id: "20001", key: p.key };
    },
    async createComponent(_k, name) {
      calls.push(["component", name]);
      return { id: name };
    },
    async createVersion(projectId, name) {
      calls.push(["version", name]);
      const list = jira.state.projectVersions[projectId];
      list.push({ id: `v${name}`, name, released: false, releaseDate: null, order: list.length });
      jira.state.versions[name] = { released: false, releaseDate: null };
      return { id: `v${name}` };
    },
    async releaseVersion(id) {
      calls.push(["release", id]);
      const v = jira.state.projectVersions["20001"].find((x) => x.id === id);
      v.released = true;
      jira.state.versions[v.name].released = true;
    },
    async createIssue(f) {
      n++;
      const key = `PLN-${n}`;
      calls.push(["issue", key]);
      jira.state.issues[key] = {
        done: false, fixVersions: f.fixVersions, changelog: [], isBug: f.type === "Bug", summary: f.summary,
        labels: f.labels, components: f.components, affectsVersions: f.affectsVersions, links: [], projectId: "20001", properties: {},
      };
      return { id: String(1000 + n), key };
    },
    async transitionToDone(key) {
      jira.state.issues[key].done = true;
      return true;
    },
    async linkRelates() {},
    async moveFixVersionAsApp(key, change) {
      const iss = jira.state.issues[key];
      iss.fixVersions = [...iss.fixVersions.filter((v) => !change.remove.includes(v)), ...change.add];
    },
    async deleteIssue(id) {
      calls.push(["delete-issue", id]);
      return true;
    },
    async deleteProject(id) {
      calls.push(["delete-project", id]);
      return true;
    },
  };
  return gw;
}

test("setup: preview first, then the example list from SPEC 11.2 step 1", async () => {
  const env = await setup({ cards: [], issues: {}, versions: {} });
  env.ports.example = fakeGateway(env.jira);
  const { makeUseCases } = await import("../../src/application/index.js");
  const uc = makeUseCases(env.ports);

  const asked = await uc.setUpExampleProject({ confirm: false }, projectCtx());
  assert.equal(setupPreviewText(asked.counts), "Will create: 1 project, 4 versions, 5 issues");
  assert.equal(env.ports.example.calls.length, 0, "nothing is created before confirm");

  const done = await uc.setUpExampleProject({ confirm: true }, projectCtx());
  assert.equal(done.confirmed, true);
  const list = await uc.listByRelease({}, { ...projectCtx(), projectId: "20001" });
  assert.deepEqual(list.rows.map(releaseRowText), [
    "4.1 · 1 known issue · holding",
    "4.2 · 2 known issues · holding",
    "4.3 · upcoming · 1 with no owner yet",
  ]);
  assert.equal((await readMoveLog(env.repo, "20001")).length, 1);
  await assert.rejects(uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "CONFLICT" });

  const cleaned = await uc.cleanUpExample({}, projectCtx());
  assert.equal(cleanupResultText(cleaned.left), "Nothing left behind");
  const deleted = env.ports.example.calls.filter(([t]) => t.startsWith("delete")).map(([, id]) => id);
  assert.deepEqual(deleted, ["1001", "1002", "1003", "1004", "1005", "20001"], "exactly the recorded ids");
  assert.deepEqual(await env.repo.listProjectCards("20001"), []);
  assert.equal((await uc.getSetup({}, projectCtx())).example.exists, false);
});

test("setup stops before any write when the example key is already used on the site", async () => {
  const env = await setup({ cards: [], issues: {}, versions: {} });
  env.ports.example = fakeGateway(env.jira);
  env.ports.example.takenKeys.add("PLN");
  const { makeUseCases } = await import("../../src/application/index.js");
  const uc = makeUseCases(env.ports);
  await assert.rejects(uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "CONFLICT", details: { reason: "example-key-taken" } });
  assert.equal(env.ports.example.calls.length, 0);
  assert.equal((await uc.getSetup({}, projectCtx())).example.exists, false);
});

test("cleanup needs Administer project", async () => {
  const env = await setup({ cards: [], issues: {}, versions: {} });
  env.ports.example = fakeGateway(env.jira);
  const { makeUseCases } = await import("../../src/application/index.js");
  const uc = makeUseCases(env.ports);
  await uc.setUpExampleProject({ confirm: true }, projectCtx());
  env.jira.deny("project:20001");
  await assert.rejects(uc.cleanUpExample({}, projectCtx()), { code: "FORBIDDEN" });
});
