// Jira and storage calls per use case, through the real reader and writer against a Jira REST
// stand-in. Each use case call is one invocation with its own readers, as in the composition
// root. "first" runs with empty search caches (writes expected); "steady" runs again with the
// caches up to date (no writes expected). The clock is the production one: each invocation reads
// the simulated days of a project once, and that read is counted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeUseCases } from "../../src/application/index.js";
import { makeJiraPorts } from "../../src/composition.js";
import { makeHttp } from "../../src/adapters/jira/http.js";
import { makeExampleGateway } from "../../src/adapters/jira/exampleGateway.js";
import { makeCardRepository } from "../../src/adapters/kvs/cardRepository.js";
import { makeSettings } from "../../src/adapters/kvs/settings.js";
import { makeProjectClock } from "../../src/adapters/clock.js";
import { makeMemoryKvs } from "../support/fakes/memoryKvs.mjs";
import { makeHttpJira } from "../support/fakes/httpJira.mjs";
import { manualClock, silentLogger } from "../support/fakes/fakeJira.mjs";
import { noSleep } from "../support/mockRequestJira.mjs";
import { card, ctxFor, projectCtx, plannerIssues, plannerVersions, projectVersionList, NOW, PROJECT } from "../support/world.mjs";

const REPORT = process.env.CALL_BUDGET_REPORT === "1";

/** Counts every storage call made through the wrapped kvs. */
function countingKvs(inner) {
  const n = { get: 0, batchGet: 0, set: 0, delete: 0, batchDelete: 0, query: 0, transact: 0 };
  const kvs = {
    get: (k) => (n.get++, inner.get(k)),
    batchGet: (i) => (n.batchGet++, inner.batchGet(i)),
    set: (k, v) => (n.set++, inner.set(k, v)),
    delete: (k) => (n.delete++, inner.delete(k)),
    batchDelete: (i) => (n.batchDelete++, inner.batchDelete(i)),
    query: () => {
      const q = inner.query();
      const wrap = (b) => ({
        where: (...a) => wrap(b.where(...a)),
        limit: (x) => wrap(b.limit(x)),
        cursor: (c) => wrap(b.cursor(c)),
        getMany: () => (n.query++, b.getMany()),
      });
      return wrap(q);
    },
    transact: () => {
      const tx = inner.transact();
      const out = { set: (k, v) => (tx.set(k, v), out), delete: (k) => (tx.delete(k), out), execute: () => (n.transact++, tx.execute()) };
      return out;
    },
  };
  const total = () => Object.values(n).reduce((a, b) => a + b, 0);
  const reset = () => Object.keys(n).forEach((k) => (n[k] = 0));
  return { kvs, inner, n, total, reset };
}

const bugs = (n, over = {}) => {
  const issues = plannerIssues();
  for (let i = 1; i <= n; i++) issues[`PLN-${1000 + i}`] = { ...structuredClone(issues["PLN-215"]), summary: `Bug ${i}`, ...over };
  return issues;
};
const cardsOn = (n) => Array.from({ length: n }, (_, i) => card(`PLN-${1000 + i + 1}`));

async function world({ cards, issues = bugs(cards.length), versions = plannerVersions() }) {
  const jira = makeHttpJira({ issues, versions, projectVersions: { [PROJECT]: projectVersionList(versions) } });
  const store = countingKvs(makeMemoryKvs());
  const repo = makeCardRepository({ kvs: store.kvs });
  for (const c of cards) await repo.saveCard(c, null);
  const base = manualClock(NOW);
  const logger = silentLogger();
  /** Use cases of one invocation: fresh http clients and readers, like buildPorts. */
  const invocation = ({ withUser }) => {
    const http = () => makeHttp({ requestJira: jira.requestJira, sleep: noSleep });
    const appHttp = http();
    const userHttp = withUser ? http() : null;
    const ports = makeJiraPorts({ appHttp, userHttp, logger });
    const example = userHttp ? makeExampleGateway({ http: userHttp, appHttp }) : null;
    const permissions = { canEditIssue: async () => true, canAdministerProject: async () => true, isJiraAdmin: async () => true };
    // Settings and the production clock per invocation, as in buildPorts: the offset reads
    // count against the storage budgets.
    const settings = makeSettings({ kvs: store.kvs });
    const clock = makeProjectClock({ base, settings });
    return makeUseCases({ ...ports, permissions, repo, settings, clock, logger, example });
  };
  /** Runs `fn(useCases)` as one invocation and returns the calls it made. */
  async function measure(fn, { withUser = true } = {}) {
    jira.reset();
    store.reset();
    await fn(invocation({ withUser }));
    const c = jira.count();
    return { jira: c.total, rounds: c.rounds, jiraBy: c.by, kvs: store.total(), kvsBy: { ...store.n } };
  }
  return { jira, repo, store, measure };
}

const results = [];
function report(t, name, phase, m, budget) {
  results.push({ name, phase, jira: m.jira, rounds: m.rounds, kvs: m.kvs });
  t.diagnostic(`${name} [${phase}] jira=${m.jira} rounds=${m.rounds} kvs=${m.kvs} ${JSON.stringify(m.jiraBy)}`);
  if (REPORT) return console.log(JSON.stringify({ name, phase, ...m }));
  assert.ok(m.jira <= budget.jira, `${name} [${phase}]: ${m.jira} Jira calls, budget ${budget.jira}: ${JSON.stringify(m.jiraBy)}`);
  assert.ok(m.rounds <= budget.rounds, `${name} [${phase}]: ${m.rounds} sequential Jira round trips, budget ${budget.rounds}`);
  assert.ok(m.kvs <= budget.kvs, `${name} [${phase}]: ${m.kvs} storage calls, budget ${budget.kvs}: ${JSON.stringify(m.kvsBy)}`);
}

async function twice(t, name, env, fn, budgets, options) {
  report(t, name, "first", await env.measure(fn, options), budgets.first);
  report(t, name, "steady", await env.measure(fn, options), budgets.steady);
}

test("opening a card", async (t) => {
  const env = await world({ cards: [card("PLN-215")], issues: plannerIssues() });
  await twice(t, "open card", env, (uc) => uc.getCardForIssue({}, ctxFor("PLN-215")), {
    first: { jira: 5, rounds: 3, kvs: 5 },
    steady: { jira: 4, rounds: 2, kvs: 5 },
  });
});

test("holding-up face of a support with 3 cards", async (t) => {
  const env = await world({ cards: cardsOn(3) });
  await twice(t, "holding up", env, (uc) => uc.getHoldingUp({}, ctxFor("PLN-7")), {
    first: { jira: 4, rounds: 2, kvs: 3 },
    steady: { jira: 4, rounds: 2, kvs: 3 },
  });
});

test("release list for a project with 20 cards", async (t) => {
  const env = await world({ cards: cardsOn(20) });
  await twice(t, "release list", env, (uc) => uc.listByRelease({}, projectCtx()), {
    first: { jira: 5, rounds: 2, kvs: 5 },
    steady: { jira: 5, rounds: 2, kvs: 5 },
  });
});

test("a status change on a support holding 3 cards", async (t) => {
  const env = await world({ cards: cardsOn(3) });
  let n = 0;
  const event = () => ({
    eventId: `s:${++n}`,
    key: "PLN-7",
    projectId: PROJECT,
    actor: "acc-sam",
    at: NOW,
    selfGenerated: false,
    statusChanged: true,
    removedFixVersions: [],
    addedFixVersions: [],
  });
  await twice(t, "support updated", env, (uc) => uc.onIssueUpdated(event()), {
    first: { jira: 8, rounds: 4, kvs: 5 },
    steady: { jira: 4, rounds: 2, kvs: 5 },
  }, { withUser: false });
});

test("a fix version move on a defect with a card", async (t) => {
  const env = await world({ cards: cardsOn(3) });
  let n = 0;
  const event = () => ({
    eventId: `m:${++n}`,
    key: "PLN-1001",
    projectId: PROJECT,
    actor: "acc-sam",
    at: NOW,
    selfGenerated: false,
    statusChanged: false,
    removedFixVersions: ["4.4"],
    removedVersionIds: { "4.4": "103" },
    addedFixVersions: ["4.3"],
  });
  await twice(t, "defect moved", env, (uc) => uc.onIssueUpdated(event()), {
    first: { jira: 10, rounds: 6, kvs: 14 },
    steady: { jira: 6, rounds: 4, kvs: 14 },
  }, { withUser: false });
});

test("a release with 20 cards", async (t) => {
  const env = await world({ cards: cardsOn(20) });
  env.jira.state.versions["4.3"].released = true;
  await twice(t, "release", env, (uc) => uc.onVersionReleased({ version: "4.3", projectId: PROJECT, at: NOW }), {
    first: { jira: 25, rounds: 8, kvs: 10 },
    steady: { jira: 4, rounds: 2, kvs: 5 },
  }, { withUser: false });
  for (const c of await env.repo.listProjectCards(PROJECT)) assert.deepEqual(c.alsoIn, ["4.3"]);
});

test("reconcile with 100 cards", async (t) => {
  const env = await world({ cards: cardsOn(100) });
  await twice(t, "reconcile", env, (uc) => uc.reconcile(), {
    first: { jira: 106, rounds: 28, kvs: 29 },
    steady: { jira: 5, rounds: 2, kvs: 26 },
  }, { withUser: false });
  for (let i = 1; i <= 100; i++) assert.equal(env.jira.state.issues[`PLN-${1000 + i}`].properties.knownIssue.state, "holding");
});

test("a write in the same invocation is never hidden by what the reader kept", async (t) => {
  const issues = plannerIssues();
  issues["PLN-215"].fixVersions = ["4.4"];
  issues["PLN-215"].changelog = [{ field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-sam", at: NOW }];
  const env = await world({ cards: [card("PLN-215")], issues });
  let out;
  const m = await env.measure(async (uc) => {
    out = await uc.decide({ action: "bring-forward", confirm: true }, ctxFor("PLN-215"));
  });
  report(t, "bring forward", "first", m, { jira: 9, rounds: 6, kvs: 7 });
  assert.deepEqual(env.jira.state.issues["PLN-215"].fixVersions, ["4.3"]);
  assert.equal(out.card.state, "HOLDING", "the view after the write is read again, not served from the first read");
  assert.equal(m.jiraBy["POST /rest/api/3/issue/bulkfetch"], 2);
});

// Each setup phase is one resolver call with its own time limit (25 s on Forge). The phases
// together make the setup; each stays far below the limit at a few hundred ms per Jira call.
test("example setup, one call per phase, and clean up", async (t) => {
  const env = await world({ cards: [], issues: {}, versions: {} });
  const before = [...env.store.inner.store.keys()].sort();
  const phases = [];
  let out = { done: false };
  for (let n = 0; n < 8 && !out.done; n++) {
    const m = await env.measure(async (uc) => {
      out = await uc.setUpExampleProject({ confirm: true }, projectCtx());
    });
    phases.push(m.jira);
    report(t, `example setup`, `call ${n + 1}`, m, { jira: 12, rounds: 12, kvs: 12 });
  }
  assert.equal(out.done, true);
  assert.equal(phases.length, 4, "four calls: project, issues, workflow, cards");
  t.diagnostic(`example setup Jira calls per call: ${phases.join(", ")} (total ${phases.reduce((a, b) => a + b, 0)})`);
  assert.equal(out.projectKey, "PLN");
  assert.equal(env.jira.state.issues["PLN-2"].properties.knownIssue.state, "holding");

  const cleaned = await env.measure(async (uc) => {
    assert.deepEqual(await uc.cleanUpExample({}, projectCtx()), { left: 0 });
  });
  report(t, "example clean up", "first", cleaned, { jira: 6, rounds: 6, kvs: 17 });
  assert.deepEqual(env.jira.state.projects, {});
  assert.deepEqual([...env.store.inner.store.keys()].sort(), before, "nothing stored for the example is left");
});

test.after(() => {
  if (REPORT) console.log(JSON.stringify(results));
});
