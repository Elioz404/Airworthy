// Rovo agent actions: get_known_issues and before_you_touch on the example world, input
// validation at the handler, "not found" for what the person cannot see, the payload cap, and
// no writes anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, DUE, NOW, PROJECT } from "../support/world.mjs";
import { makeRovoActions } from "../../src/handlers/rovo.js";
import { capAnswer } from "../../src/application/agentAnswers.js";
import { AGENT_LIMITS } from "../../src/domain/constants.js";
import { makeHttp } from "../../src/adapters/jira/http.js";
import { makeJiraReader } from "../../src/adapters/jira/reader.js";
import { mockRequestJira, noSleep, response } from "../support/mockRequestJira.mjs";
import { silentLogger } from "../support/fakes/fakeJira.mjs";

const ME = "acc-you";
const ctx = { accountId: ME };

const issue = (over) => ({
  done: false,
  fixVersions: [],
  changelog: [],
  isBug: true,
  summary: "",
  labels: [],
  components: [],
  affectsVersions: [],
  links: [],
  projectId: PROJECT,
  properties: {},
  ...over,
});

// The example project as "Set up example project" creates it (SPEC 11.1, JUDGES.md).
const exampleIssues = () => ({
  "PLN-1": issue({ done: true, isBug: false, summary: "Sync retry job deduplicates and re-sends failed deliveries" }),
  "PLN-2": issue({ done: true, fixVersions: ["4.3"], components: ["Recurring events"], affectsVersions: ["4.1"], summary: "Recurring meeting exceptions lost after re-sync" }),
  "PLN-3": issue({ done: true, fixVersions: ["4.3"], components: ["Google sync"], affectsVersions: ["4.2"], summary: "Google sync duplicates events after token refresh" }),
  "PLN-4": issue({ fixVersions: ["4.3"], components: ["Outlook sync"], affectsVersions: ["4.2"], summary: "Outlook invites re-sent after sync retry" }),
  "PLN-5": issue({ fixVersions: ["4.4"], components: ["Notifications"], summary: "Reminder sent twice for all-day events" }),
});
const exampleTerms = () => [
  { kind: "done", key: "PLN-1" },
  { kind: "fixIn", version: "4.3" },
  { kind: "due", at: DUE },
];
const exampleCards = () => [
  card("PLN-2", { owner: "example:luis-p", ownerLabel: "Luis P.", releases: ["4.1"], restsOn: exampleTerms() }),
  card("PLN-3", {
    owner: "example:ana-r",
    ownerLabel: "Ana R.",
    releases: ["4.2"],
    restsOn: exampleTerms(),
    customerNote: "duplicates merge by themselves within 30 min; don't delete them.",
  }),
  card("PLN-4", { owner: "example:ana-r", ownerLabel: "Ana R.", releases: ["4.2"], restsOn: exampleTerms() }),
  card("PLN-5", { owner: null, origin: "silent-move", releases: ["4.3"], restsOn: [{ kind: "fixIn", version: "4.4" }] }),
];

async function world({ hidden = [], cards = exampleCards(), issues = exampleIssues() } = {}) {
  const env = await setup({ cards, issues, hidden });
  const logger = silentLogger();
  const actions = makeRovoActions(() => env.uc, logger);
  return { ...env, actions, logger };
}

const keys = (items) => items.map((i) => i.key);

test("get_known_issues on the workaround: the three cards resting on it, with every field", async () => {
  const { actions, jira, kvs } = await world();
  const snapshot = () => JSON.stringify([...kvs.store].sort(([a], [b]) => (a < b ? -1 : 1)));
  const before = snapshot();
  const res = await actions.getKnownIssues({ issueKey: "PLN-1" }, ctx);
  assert.equal(res.found, true);
  assert.equal(res.scope, "PLN-1");
  assert.deepEqual(keys(res.items), ["PLN-2", "PLN-3", "PLN-4"]);
  const pln3 = res.items.find((i) => i.key === "PLN-3");
  assert.deepEqual(pln3, {
    key: "PLN-3",
    summary: "Google sync duplicates events after token refresh",
    state: "Holding",
    owner: "Ana R.",
    releases: ["4.2"],
    restsOn: "PLN-1 stays in Done · fix ships in 4.3 · due Dec 5",
    reasons: [],
    due: "2026-12-05",
    fixIn: "4.3",
    tellCustomers: "duplicates merge by themselves within 30 min; don't delete them.",
    evaluatedAt: NOW,
  });
  assert.equal(res.total, 3);
  assert.equal(res.shown, 3);
  assert.equal(res.evaluatedAt, NOW);
  assert.equal(jira.writes.length, 0, "never writes to Jira, not even the cache");
  assert.equal(snapshot(), before, "never writes to app storage");
});

test("get_known_issues on a version and on a component of a project", async () => {
  const { actions } = await world();
  const v = await actions.getKnownIssues({ version: "4.2", projectKey: "PLN" }, ctx);
  assert.equal(v.scope, "4.2 in PLN");
  assert.deepEqual(keys(v.items), ["PLN-3", "PLN-4"]);

  const c = await actions.getKnownIssues({ component: "google sync", projectKey: "pln" }, ctx);
  assert.equal(c.scope, 'component "google sync" in PLN');
  assert.deepEqual(keys(c.items), ["PLN-3"]);

  const none = await actions.getKnownIssues({ version: "9.9", projectKey: "PLN" }, ctx);
  assert.deepEqual(none.items, []);
  assert.equal(none.message, "No known issues found for 9.9 in PLN.");
});

test("why PLN-4 needs a decision: state and reasons verbatim, attention first, owner named", async () => {
  const issues = exampleIssues();
  issues["PLN-4"].fixVersions = ["4.4"];
  issues["PLN-4"].changelog = [{ field: "fixVersion", from: "4.3", to: "4.4", actor: ME, at: NOW }];
  const { actions } = await world({ issues });
  const res = await actions.getKnownIssues({ issueKey: "PLN-4" }, ctx);
  assert.deepEqual(keys(res.items), ["PLN-4"]);
  assert.equal(res.items[0].state, "Needs a decision");
  assert.equal(res.items[0].owner, "Ana R.");
  assert.match(res.items[0].reasons[0], /^Fix moved 4\.3 → 4\.4/);
  assert.match(res.items[0].reasons[0], /nobody decided$/);

  const all = await actions.getKnownIssues({ issueKey: "PLN-1" }, ctx);
  assert.deepEqual(keys(all.items), ["PLN-4", "PLN-2", "PLN-3"], "needs a decision comes first");
});

test("an owner without a stored label is 'you' for the owner, a pointer to the card for others", async () => {
  const cards = exampleCards();
  cards[0].owner = ME;
  cards[0].ownerLabel = null;
  cards[1].owner = "acc-sam";
  cards[1].ownerLabel = null;
  const { actions } = await world({ cards });
  const res = await actions.getKnownIssues({ issueKey: "PLN-1" }, ctx);
  assert.equal(res.items.find((i) => i.key === "PLN-2").owner, "you");
  assert.equal(res.items.find((i) => i.key === "PLN-3").owner, "the owner shown on PLN-3");
  assert.ok(!JSON.stringify(res).includes("acc-sam"), "no account ids in the answer");
});

test("before_you_touch on the workaround: the SPEC sentence", async () => {
  const { actions, jira } = await world();
  const res = await actions.beforeYouTouch({ issueKey: "PLN-1" }, ctx);
  assert.equal(res.answer, "Holding up 3 known issues in 4.1 and 4.2; owners Ana R. and Luis P.; moving it out of Done asks them to decide.");
  assert.equal(res.holdingUp, 3);
  assert.deepEqual(res.releases, ["4.1", "4.2"]);
  assert.deepEqual(res.knownIssues.map((k) => [k.key, k.state, k.owner]), [
    ["PLN-2", "Holding", "Luis P."],
    ["PLN-3", "Holding", "Ana R."],
    ["PLN-4", "Holding", "Ana R."],
  ]);
  assert.equal(res.itself, null);
  assert.equal(jira.writes.length, 0);
});

test("before_you_touch once the workaround left Done, and on issues nothing rests on", async () => {
  const issues = exampleIssues();
  issues["PLN-1"].done = false;
  const { actions } = await world({ issues });
  const out = await actions.beforeYouTouch({ issueKey: "PLN-1" }, ctx);
  assert.equal(
    out.answer,
    "Holding up 3 known issues in 4.1 and 4.2 (3 need a decision); owners Ana R. and Luis P.; PLN-1 is not in Done, so they need a decision now.",
  );

  const defect = await actions.beforeYouTouch({ issueKey: "PLN-5" }, ctx);
  assert.equal(defect.answer, 'Nothing rests on PLN-5. PLN-5 is a known issue itself: "Known issue in 4.3 · No owner yet".');
  assert.equal(defect.holdingUp, 0);
  assert.deepEqual(defect.itself, { state: "No owner yet", owner: null });
});

test("permission: hidden issues are left out, a hidden key or project reads 'not found'", async () => {
  const partly = await world({ hidden: ["PLN-3"] });
  const list = await partly.actions.getKnownIssues({ issueKey: "PLN-1" }, ctx);
  assert.deepEqual(keys(list.items), ["PLN-2", "PLN-4"]);
  assert.ok(!JSON.stringify(list).includes("Google sync"));
  const touch = await partly.actions.beforeYouTouch({ issueKey: "PLN-1" }, ctx);
  assert.equal(touch.holdingUp, 2);
  assert.ok(!JSON.stringify(touch).includes("PLN-3"));

  const hiddenKey = await world({ hidden: ["PLN-1"] });
  for (const call of [hiddenKey.actions.getKnownIssues, hiddenKey.actions.beforeYouTouch]) {
    const res = await call({ issueKey: "PLN-1" }, ctx);
    assert.deepEqual(res, { found: false, error: "not-found", message: "Not found: PLN-1. It does not exist, or you can't see it in Jira." });
  }

  const hiddenProject = await world({ hidden: ["project:PLN"] });
  const p = await hiddenProject.actions.getKnownIssues({ version: "4.2", projectKey: "PLN" }, ctx);
  assert.equal(p.error, "not-found");
  assert.equal(p.message, "Not found: 4.2 in PLN. It does not exist, or you can't see it in Jira.");

  const unknown = await world();
  assert.equal((await unknown.actions.beforeYouTouch({ issueKey: "PLN-99" }, ctx)).error, "not-found");
  assert.equal((await unknown.actions.getKnownIssues({ component: "x", projectKey: "NOPE" }, ctx)).error, "not-found");
});

test("identity comes from the context only: no accountId, no answer", async () => {
  const { actions } = await world();
  for (const context of [undefined, {}, { accountId: "" }, { accountId: "bad id!" }]) {
    const res = await actions.beforeYouTouch({ issueKey: "PLN-1", accountId: ME }, context);
    assert.deepEqual(res, { found: false, error: "not-found", message: "Not found." });
  }
});

test("input validation at the handler boundary", async () => {
  const { actions } = await world();
  const invalid = [
    {},
    null,
    "PLN-1",
    { issueKey: "PLN 1" },
    { issueKey: "PLN-0" },
    { issueKey: 7 },
    { issueKey: "PLN-1; DROP" },
    { version: "4.2" },
    { component: "Google sync" },
    { version: "4.2", component: "Google sync", projectKey: "PLN" },
    { issueKey: "PLN-1", version: "4.2", projectKey: "PLN" },
    { version: "4.2", projectKey: "pl n" },
    { version: "4.2\u0000", projectKey: "PLN" },
    { version: "x".repeat(256), projectKey: "PLN" },
  ];
  for (const payload of invalid) {
    const res = await actions.getKnownIssues(payload, ctx);
    assert.equal(res.error, "invalid-input", JSON.stringify(payload));
    assert.equal(res.found, false);
  }
  for (const payload of [{}, { issueKey: "" }, { issueKey: "nope" }, { issueKey: ["PLN-1"] }]) {
    assert.equal((await actions.beforeYouTouch(payload, ctx)).error, "invalid-input");
  }
});

test("inputs are normalised, blanks ignored, and the page context fills a missing input", async () => {
  const { actions } = await world();
  assert.equal((await actions.beforeYouTouch({ issueKey: " pln-1 " }, ctx)).key, "PLN-1");
  // The documented shape: the Jira page context sits under `context.jira`
  // (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/).
  const page = (jira) => ({ cloudId: "c", moduleKey: "before-you-touch", jira: { resourceType: "issue", issueId: 123, projectId: 10001, ...jira } });
  const fromPage = await actions.beforeYouTouch({ issueKey: "", context: page({ issueKey: "PLN-1", projectKey: "PLN" }) }, ctx);
  assert.equal(fromPage.key, "PLN-1");
  const projectFromPage = await actions.getKnownIssues({ version: "4.2", projectKey: "", context: page({ projectKey: "PLN" }) }, ctx);
  assert.equal(projectFromPage.scope, "4.2 in PLN");
  // The doc's example has a number in issueKey and the key in url: the url fills it.
  const fromUrl = await actions.beforeYouTouch({ context: page({ issueKey: 1, url: "https://example.atlassian.net/browse/PLN-1", projectKey: "PLN" }) }, ctx);
  assert.equal(fromUrl.key, "PLN-1");
  assert.equal((await actions.beforeYouTouch({ context: page({ issueKey: 1, projectKey: "PLN" }) }, ctx)).error, "invalid-input", "a number alone is no key");
  // The flat shape is still read, as a fallback.
  const flat = await actions.beforeYouTouch({ context: { cloudId: "c", issueKey: "PLN-1" } }, ctx);
  assert.equal(flat.key, "PLN-1");
  const extra = await actions.getKnownIssues({ issueKey: "PLN-4", somethingElse: 1 }, ctx);
  assert.deepEqual(keys(extra.items), ["PLN-4"]);
});

test("payload cap: at most 20 items, and fewer while the body is over the byte limit", async () => {
  const many = Array.from({ length: 30 }, (_, i) => `PLN-${100 + i}`);
  const issues = exampleIssues();
  for (const k of many) issues[k] = issue({ summary: `Bug ${k} ${"x".repeat(400)}`, components: ["Google sync"] });
  const cards = many.map((k) => card(k, { owner: "example:ana-r", ownerLabel: "Ana R.", releases: ["4.2"], restsOn: exampleTerms(), customerNote: "n".repeat(500) }));
  const { actions } = await world({ issues, cards });
  const res = await actions.getKnownIssues({ version: "4.2", projectKey: "PLN" }, ctx);
  assert.equal(res.total, 30);
  assert.ok(res.shown < AGENT_LIMITS.MAX_ITEMS, "long items: the byte cap bites before the item cap");
  assert.ok(new TextEncoder().encode(JSON.stringify(res)).length <= AGENT_LIMITS.MAX_BYTES);
  assert.equal(res.items.length, res.shown);
  assert.equal(res.note, `${30 - res.shown} more not shown. Open Known issues by release in the project for the full list.`);
  assert.ok(res.items.every((i) => i.summary.length <= AGENT_LIMITS.MAX_SUMMARY));

  const small = capAnswer({ total: 25, items: Array.from({ length: 25 }, (_, i) => ({ key: `K-${i + 1}` })) }, "items");
  assert.equal(small.shown, 20);
  assert.equal(small.items.length, 20);
});

test("the consent error reaches Forge; anything else is a short 'try again'", async () => {
  const logger = silentLogger();
  const consent = makeRovoActions(() => {
    throw Object.assign(new Error("consent"), { name: "NEEDS_AUTHENTICATION_ERR" });
  }, logger);
  await assert.rejects(() => consent.beforeYouTouch({ issueKey: "PLN-1" }, ctx), { name: "NEEDS_AUTHENTICATION_ERR" });

  const broken = makeRovoActions(() => ({ beforeYouTouch: async () => { throw new Error("boom with secret PLN-1 text"); } }), logger);
  const res = await broken.beforeYouTouch({ issueKey: "PLN-1" }, ctx);
  assert.equal(res.error, "unavailable");
  assert.ok(!JSON.stringify(logger.lines).includes("secret"), "logs carry codes only");
});

test("reader.findProject: asUser project read, hidden or missing is null", async () => {
  const mock = mockRequestJira(({ path }) => {
    if (path === "/rest/api/3/project/PLN") return response(200, { id: "10001", key: "PLN", name: "Planner Web" });
    if (path === "/rest/api/3/project/SEC") return response(403, {});
    return response(404, {});
  });
  const reader = makeJiraReader({ http: makeHttp({ requestJira: mock.requestJira, sleep: noSleep }), logger: silentLogger() });
  assert.deepEqual(await reader.findProject("PLN"), { id: "10001", key: "PLN" });
  assert.equal(await reader.findProject("SEC"), null);
  assert.equal(await reader.findProject("NOPE"), null);
});

test("live shape: Rovo puts the person's accountId inside payload.context", async () => {
  const seen = [];
  const actions = makeRovoActions(() => ({ beforeYouTouch: async (input, ctx) => (seen.push(ctx.accountId), { found: true }) }), silentLogger());
  const out = await actions.beforeYouTouch({ issueKey: "PLN-1", context: { accountId: "557058:0f7e3c1a-1b2c-4d5e-8f90-123456789abc" } }, {});
  assert.deepEqual(out, { found: true });
  assert.deepEqual(seen, ["557058:0f7e3c1a-1b2c-4d5e-8f90-123456789abc"]);
});
