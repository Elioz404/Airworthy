// setUpExampleProject / cleanUpExample (design notes): preview before writes, a few resumable
// phases, exact cleanup of Jira and of what the app stores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, projectCtx } from "../support/world.mjs";
import { readMoveLog } from "../../src/application/moveLog.js";
import {
  cleanupConfirmText,
  cleanupResultText,
  exampleKeyTakenText,
  releaseRowText,
  setupCreatedText,
  setupPreviewText,
  setupProgressText,
} from "../../src/domain/text/actionLines.js";
import { makeUseCases } from "../../src/application/index.js";
import { EXAMPLE_KEY_CANDIDATES } from "../../src/application/example/seed.js";
import { makeExampleGateway } from "../../src/adapters/jira/exampleGateway.js";
import { makeHttp } from "../../src/adapters/jira/http.js";
import { makeHttpJira } from "../support/fakes/httpJira.mjs";
import { noSleep } from "../support/mockRequestJira.mjs";

const EXAMPLE_ID = "20001";

/**
 * Gateway stand-in. `failOn` makes the nth call of one kind fail once; with `landed`, Jira did
 * the work before the failure (a call that timed out after Jira answered).
 */
function fakeGateway(jira) {
  const calls = [];
  let n = 0;
  const gw = {
    calls,
    takenKeys: new Set(),
    projects: {},
    failOn: null,
    count: (kind) => calls.filter(([k]) => k === kind).length,
    maybeFail(kind, done = () => {}) {
      const f = gw.failOn;
      if (!f || f.kind !== kind || gw.count(kind) !== f.nth) return;
      gw.failOn = null;
      if (f.landed) done();
      throw Object.assign(new Error("upstream"), { code: "UPSTREAM_UNAVAILABLE" });
    },
    async isProjectKeyTaken(key) {
      calls.push(["validate", key]);
      return gw.takenKeys.has(key) || Boolean(gw.projects[key]);
    },
    async findProject(key) {
      calls.push(["find", key]);
      return gw.projects[key] ?? null;
    },
    async createProject(p) {
      calls.push(["project", p.key]);
      const create = () => {
        gw.projects[p.key] = { id: EXAMPLE_ID, key: p.key, name: p.name, leadAccountId: p.leadAccountId };
        jira.state.projectVersions[EXAMPLE_ID] = [];
        gw.components = [];
      };
      gw.maybeFail("project", create);
      create();
      return { id: EXAMPLE_ID, key: p.key };
    },
    // Jira refuses a second component or version with the same name.
    refuseDuplicate(exists) {
      if (exists) throw Object.assign(new Error("duplicate name"), { code: "INVALID_INPUT" });
    },
    async listComponents() {
      calls.push(["list-components"]);
      return gw.components.map((name) => ({ id: name, name }));
    },
    async listVersions(projectId) {
      calls.push(["list-versions"]);
      return jira.state.projectVersions[projectId].map((v) => ({ id: v.id, name: v.name }));
    },
    async findLabelledIssues(projectId, label) {
      calls.push(["search"]);
      return Object.entries(jira.state.issues)
        .filter(([, i]) => i.projectId === projectId && i.labels.includes(label))
        .map(([key, i]) => ({ id: gw.issueIds[key], key, summary: i.summary }));
    },
    components: [],
    issueIds: {},
    async createComponent(_k, name) {
      calls.push(["component", name]);
      gw.refuseDuplicate(gw.components.includes(name));
      const create = () => gw.components.push(name);
      gw.maybeFail("component", create);
      create();
      return { id: name };
    },
    async createVersion(projectId, name) {
      calls.push(["version", name]);
      const list = jira.state.projectVersions[projectId];
      gw.refuseDuplicate(list.some((v) => v.name === name));
      const create = () => {
        list.push({ id: `v${name}`, name, released: false, releaseDate: null, order: list.length });
        jira.state.versions[name] = { released: false, releaseDate: null };
      };
      gw.maybeFail("version", create);
      create();
      return { id: `v${name}` };
    },
    async releaseVersion(id) {
      calls.push(["release", id]);
      gw.maybeFail("release");
      const v = jira.state.projectVersions[EXAMPLE_ID].find((x) => x.id === id);
      v.released = true;
      jira.state.versions[v.name].released = true;
    },
    async createIssue(f) {
      calls.push(["issue"]);
      let created;
      const create = () => {
        n++;
        const key = `${Object.values(gw.projects)[0].key}-${n}`;
        jira.state.issues[key] = {
          done: false, fixVersions: f.fixVersions, changelog: [], isBug: f.type === "Bug", summary: f.summary,
          labels: f.labels, components: f.components, affectsVersions: f.affectsVersions, links: [], projectId: EXAMPLE_ID, properties: {},
        };
        created = { id: String(1000 + n), key };
        gw.issueIds[key] = created.id;
      };
      gw.maybeFail("issue", create);
      create();
      return created;
    },
    async transitionToDone(key) {
      calls.push(["done", key]);
      jira.state.issues[key].done = true;
      return true;
    },
    async linkRelates(from) {
      calls.push(["link", from]);
    },
    async moveFixVersionAsApp(key, change) {
      calls.push(["move", key]);
      const iss = jira.state.issues[key];
      iss.fixVersions = [...iss.fixVersions.filter((v) => !change.remove.includes(v)), ...change.add];
    },
    async deleteIssue(id) {
      calls.push(["delete-issue", id]);
      return true;
    },
    async deleteProject(id) {
      calls.push(["delete-project", id]);
      for (const [k, p] of Object.entries(gw.projects)) if (p.id === id) delete gw.projects[k];
      return true;
    },
  };
  return gw;
}

async function exampleEnv() {
  const env = await setup({ cards: [], issues: {}, versions: {} });
  env.ports.example = fakeGateway(env.jira);
  env.uc = makeUseCases(env.ports);
  env.storedKeys = () => [...env.kvs.store.keys()].sort();
  return env;
}

/** Calls the setup the way the Setup tab does, until it is done; returns every answer. */
async function runSetup(uc, limit = 8) {
  const answers = [];
  for (let i = 0; i < limit; i++) {
    const out = await uc.setUpExampleProject({ confirm: true }, projectCtx());
    answers.push(out);
    if (out.done) break;
  }
  return answers;
}

test("setup: preview first, then four short calls build the example", async () => {
  const env = await exampleEnv();
  const { uc } = env;
  const asked = await uc.setUpExampleProject({ confirm: false }, projectCtx());
  assert.equal(setupPreviewText(asked.counts), "Will create: 1 project, 4 versions, 5 issues");
  assert.equal(env.ports.example.calls.length, 0, "nothing is created before confirm");

  const answers = await runSetup(uc);
  assert.deepEqual(answers.map((a) => [a.step, a.steps, a.phase, a.done]), [
    [1, 4, "issues", false],
    [2, 4, "workflow", false],
    [3, 4, "cards", false],
    [4, 4, "done", true],
  ]);
  const last = answers.at(-1);
  assert.equal(setupCreatedText(last.projectName, last.projectKey), "Created Planner Web (PLN). Open it: Apps > Known issues by release");
  const list = await uc.listByRelease({}, { ...projectCtx(), projectId: EXAMPLE_ID });
  assert.deepEqual(list.rows.map(releaseRowText), [
    "4.1 · 1 known issue · holding",
    "4.2 · 2 known issues · holding",
    "4.3 · upcoming · 1 with no owner yet",
  ]);
  assert.equal((await readMoveLog(env.repo, EXAMPLE_ID)).length, 1);
  const shown = (await uc.getSetup({}, projectCtx())).example;
  assert.deepEqual([shown.exists, shown.complete, shown.projectKey], [true, true, "PLN"]);
  await assert.rejects(uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "CONFLICT", details: { reason: "example-exists" } });
});

test("progress lines name the phase that runs", () => {
  assert.equal(setupProgressText(0, 4, "project"), "Setting up the example, step 1 of 4: the project, versions and components");
  assert.equal(setupProgressText(3, 4, "cards"), "Setting up the example, step 4 of 4: the known issues");
});

test("clean up deletes the recorded ids, the project, and everything stored for it", async () => {
  const env = await exampleEnv();
  const before = env.storedKeys();
  await runSetup(env.uc);
  // What a person may add while trying the example: a policy, the clock, graph publishing, a
  // decision, an incoming match and a pending intent.
  await env.settings.savePolicy(EXAMPLE_ID, { labels: ["x"], components: [] });
  await env.settings.saveClockOffset(EXAMPLE_ID, 30);
  await env.settings.saveGraphPublishing(EXAMPLE_ID, true, "acc-you", "2026-11-14T14:00:00Z");
  await env.repo.logDecision({ cardId: "c-PLN-3", action: "keep", at: "2026-11-14T15:00:00Z" });
  await env.repo.saveMatch({ cardId: "c-PLN-3", incomingKey: "PLN-6", matchedBy: "structured", at: "2026-11-14T15:00:00Z" });
  await env.repo.setIntent("PLN-4", { remove: ["4.4"], add: ["4.3"], at: "2026-11-14T15:00:00Z" });
  await env.repo.saveRecentReleases(EXAMPLE_ID, [{ version: "4.3", at: "2026-11-14T15:00:00Z" }]);
  await env.repo.savePendingRelease({ projectId: EXAMPLE_ID, version: "4.3", at: "2026-11-14T15:00:00Z" });

  assert.equal(
    cleanupConfirmText("PLN"),
    "This permanently deletes the PLN project and everything in it, including issues you added, and removes what Airworthy keeps for it: its known issues with their Teamwork Graph documents, decisions, policy and clock. It can't be undone.",
  );
  const cleaned = await env.uc.cleanUpExample({}, projectCtx());
  assert.equal(cleanupResultText(cleaned.left), "Nothing left behind");
  const deleted = env.ports.example.calls.filter(([t]) => t.startsWith("delete")).map(([, id]) => id);
  assert.deepEqual(deleted, [EXAMPLE_ID], "only the recorded project: Jira deletes its issues with it");
  assert.deepEqual(env.storedKeys(), before, "no card, index, decision, match, move row, release or setting is left");
  assert.equal((await env.uc.getSetup({}, projectCtx())).example.exists, false);
});

test("clean up keeps what another project stored", async () => {
  const env = await exampleEnv();
  await env.settings.savePolicy("10001", { labels: ["keep"], components: [] });
  await runSetup(env.uc);
  await env.uc.cleanUpExample({}, projectCtx());
  assert.deepEqual(env.storedKeys(), ["settings:policy:10001"]);
});

test("a key Jira still holds moves the example to the next free key", async () => {
  const env = await exampleEnv();
  env.ports.example.takenKeys.add("PLN");
  env.ports.example.takenKeys.add("PLN2");
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.projectKey, "PLN3");
  assert.equal(env.ports.example.calls.find(([k]) => k === "project")[1], "PLN3");
  assert.equal((await env.uc.getSetup({}, projectCtx())).example.projectKey, "PLN3");
  assert.equal(setupCreatedText(last.projectName, last.projectKey), "Created Planner Web (PLN3). Open it: Apps > Known issues by release");
});

test("setup stops before any write when every example key is held", async () => {
  const env = await exampleEnv();
  for (const key of EXAMPLE_KEY_CANDIDATES) env.ports.example.takenKeys.add(key);
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "CONFLICT", details: { reason: "example-key-taken" } });
  assert.deepEqual(env.ports.example.calls.map(([k]) => k), Array(9).fill("validate"), "only key checks");
  assert.equal((await env.uc.getSetup({}, projectCtx())).example.exists, false);
  assert.equal(
    exampleKeyTakenText(EXAMPLE_KEY_CANDIDATES),
    "Keys PLN to PLN9 are all used on this site. Renaming a project doesn't free its key: delete one of those projects, then delete it permanently from the trash, and set up the example again.",
  );
});

test("a failed call is resumed where it stopped, with nothing created twice", async () => {
  const env = await exampleEnv();
  const gw = env.ports.example;
  gw.failOn = { kind: "issue", nth: 3 };
  await env.uc.setUpExampleProject({ confirm: true }, projectCtx());
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "UPSTREAM_UNAVAILABLE" });
  const stopped = (await env.uc.getSetup({}, projectCtx())).example;
  assert.deepEqual([stopped.exists, stopped.complete, stopped.progress], [true, false, { step: 1, steps: 4, phase: "issues" }]);

  gw.failOn = { kind: "release", nth: 2 };
  await assert.rejects(runSetup(env.uc), { code: "UPSTREAM_UNAVAILABLE" });
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.done, true);
  assert.equal(gw.count("project"), 1);
  assert.equal(gw.count("component"), 4);
  assert.equal(gw.count("version"), 4);
  assert.equal(gw.count("issue"), 6, "5 issues plus the one failed attempt");
  assert.equal(gw.count("done"), 3, "each transition once");
  assert.equal(gw.count("link"), 3);
  assert.equal(gw.count("release"), 3, "the failed release is sent again, the finished one is not");
  assert.equal(Object.keys(env.jira.state.issues).length, 5);
  const list = await env.uc.listByRelease({}, { ...projectCtx(), projectId: EXAMPLE_ID });
  assert.equal(list.rows.length, 3);
});

test("a project created by a call that ended before storing it is adopted, not created again", async () => {
  const env = await exampleEnv();
  const gw = env.ports.example;
  gw.failOn = { kind: "project", nth: 1, landed: true };
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()));
  assert.equal((await env.uc.getSetup({}, projectCtx())).example.complete, false);
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.projectKey, "PLN");
  assert.equal(gw.count("project"), 1);
});

test("clean up after a stopped setup removes the project it was creating", async () => {
  const env = await exampleEnv();
  const before = env.storedKeys();
  env.ports.example.failOn = { kind: "project", nth: 1, landed: true };
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()));
  assert.deepEqual(await env.uc.cleanUpExample({}, projectCtx()), { left: 0 });
  assert.deepEqual(env.ports.example.projects, {});
  assert.deepEqual(env.storedKeys(), before);
});

test("clean up after a setup that stopped part way leaves nothing behind", async () => {
  const env = await exampleEnv();
  const before = env.storedKeys();
  env.ports.example.failOn = { kind: "release", nth: 1 };
  await assert.rejects(runSetup(env.uc));
  assert.deepEqual(await env.uc.cleanUpExample({}, projectCtx()), { left: 0 });
  assert.deepEqual(env.ports.example.projects, {});
  assert.deepEqual(env.storedKeys(), before);
  // A new setup starts from the beginning.
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.done, true);
});

test("a project with the example name but another lead is never adopted or deleted", async () => {
  const env = await exampleEnv();
  const gw = env.ports.example;
  await env.settings.saveExample("PLN", { phase: "project", creating: "PLN", projectId: null, leadAccountId: "acc-you", issueIds: [], components: [], versionIds: {}, keys: {}, finished: [], createdAt: "2026-11-14T14:00:00Z" });
  gw.projects.PLN = { id: "777", key: "PLN", name: "Planner Web", leadAccountId: "acc-someone-else" };
  assert.deepEqual(await env.uc.cleanUpExample({}, projectCtx()), { left: 0 });
  assert.equal(gw.count("delete-project"), 0);
  assert.ok(gw.projects.PLN);
});

test("cleanup needs Administer project", async () => {
  const env = await exampleEnv();
  await runSetup(env.uc);
  env.jira.deny(`project:${EXAMPLE_ID}`);
  await assert.rejects(env.uc.cleanUpExample({}, projectCtx()), { code: "FORBIDDEN" });
});

test("setup needs a Jira admin, and refuses before anything is stored or created", async () => {
  const env = await exampleEnv();
  const before = env.storedKeys();
  env.jira.deny("jira-admin");
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "FORBIDDEN", details: { reason: "not-jira-admin" } });
  assert.equal(env.ports.example.calls.length, 0);
  assert.deepEqual(env.storedKeys(), before);
  const asked = await env.uc.setUpExampleProject({ confirm: false }, projectCtx());
  assert.equal(asked.confirmed, false, "the preview stays open to everyone");
});

for (const kind of ["component", "version"]) {
  test(`a ${kind} Jira created before the call ended is adopted on resume, not created twice`, async () => {
    const env = await exampleEnv();
    const gw = env.ports.example;
    gw.failOn = { kind, nth: 2, landed: true };
    await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "UPSTREAM_UNAVAILABLE" });
    const last = (await runSetup(env.uc)).at(-1);
    assert.equal(last.done, true, "Jira's duplicate-name refusal is never hit");
    assert.equal(gw.count(kind), 4, "the landed one is not sent again");
    assert.equal(gw.count(`list-${kind}s`), 1, "read once, on the resumed call");
    assert.deepEqual(gw.components, ["Google sync", "Outlook sync", "Recurring events", "Notifications"]);
    assert.deepEqual(env.jira.state.projectVersions[EXAMPLE_ID].map((v) => v.name), ["4.1", "4.2", "4.3", "4.4"]);
  });
}

test("an issue Jira created before the call ended is adopted on resume: keys follow the judge path", async () => {
  const env = await exampleEnv();
  const gw = env.ports.example;
  gw.failOn = { kind: "issue", nth: 3, landed: true };
  await env.uc.setUpExampleProject({ confirm: true }, projectCtx());
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx()), { code: "UPSTREAM_UNAVAILABLE" });
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.done, true);
  assert.equal(gw.count("issue"), 5, "the landed issue is not sent again");
  assert.equal(gw.count("search"), 1);
  assert.deepEqual(last.keys, { workaround: "PLN-1", recurring: "PLN-2", google: "PLN-3", outlook: "PLN-4", reminder: "PLN-5" });
  assert.deepEqual(Object.keys(env.jira.state.issues).sort(), ["PLN-1", "PLN-2", "PLN-3", "PLN-4", "PLN-5"]);
  const cleaned = await env.uc.cleanUpExample({}, projectCtx());
  assert.equal(cleaned.left, 0);
  assert.equal(gw.calls.filter(([t]) => t === "delete-issue").length, 0, "issues go with the project");
  assert.equal(gw.calls.filter(([t]) => t === "delete-project").length, 1, "the adopted project is deleted");
});

test("when an earlier attempt never created the project, the admin who resumes becomes its lead", async () => {
  const env = await exampleEnv();
  const gw = env.ports.example;
  gw.failOn = { kind: "project", nth: 1 };
  await assert.rejects(env.uc.setUpExampleProject({ confirm: true }, projectCtx("acc-sam")));
  const last = (await runSetup(env.uc)).at(-1);
  assert.equal(last.done, true);
  assert.equal(gw.projects.PLN.leadAccountId, "acc-you");
  assert.deepEqual(await env.uc.cleanUpExample({}, projectCtx()), { left: 0 }, "the project is still recognised as the example");
  assert.deepEqual(gw.projects, {});
});

test("gateway: the reads a resumed setup adopts from, and Jira's duplicate-name refusal", async () => {
  const jira = makeHttpJira({ issues: {}, versions: {}, projectVersions: {} });
  const http = makeHttp({ requestJira: jira.requestJira, sleep: noSleep });
  const gw = makeExampleGateway({ http, appHttp: http });
  const { id, key } = await gw.createProject({ key: "PLN", name: "Planner Web", leadAccountId: "acc-you" });
  await gw.createComponent(key, "Google sync");
  await assert.rejects(gw.createComponent(key, "Google sync"), { code: "INVALID_INPUT" });
  assert.deepEqual((await gw.listComponents(key)).map((c) => c.name), ["Google sync"]);
  const v = await gw.createVersion(id, "4.1");
  await assert.rejects(gw.createVersion(id, "4.1"), { code: "INVALID_INPUT" });
  assert.deepEqual(await gw.listVersions(id), [{ id: v.id, name: "4.1" }]);
  const issue = await gw.createIssue({ projectId: id, summary: "S", type: "Task", labels: ["airworthy-example"], components: [], affectsVersions: [], fixVersions: [] });
  await gw.createIssue({ projectId: id, summary: "Other", type: "Task", labels: [], components: [], affectsVersions: [], fixVersions: [] });
  assert.deepEqual(await gw.findLabelledIssues(id, "airworthy-example"), [{ id: issue.id, key: issue.key, summary: "S" }]);
});
