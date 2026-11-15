// Teamwork Graph (layer 2): the real publisher adapter on a fake SDK client. Write on a hash
// change, nothing when unchanged, delete on withdraw and clean up, a graph failure never fails a
// card write and is sent again by reconcile, the documented call and association limits, and no
// work at all without a connection. Who can see it: off until a project turns it on, never for an
// issue under a security level or with a ship-policy label, and deleted when a card stops
// qualifying. A page view sends no write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, card, ctxFor, projectCtx, NOW, PROJECT } from "../support/world.mjs";
import { makeUseCases } from "../../src/application/index.js";
import { makeGraphPublisher, OBJECT_TYPE, PAUSE_AFTER, PAUSE_RETRY_MS } from "../../src/adapters/graph/publisher.js";
import { makeGraphHandlers } from "../../src/handlers/graph.js";
import { graphAssociations, knownIssueDocument } from "../../src/domain/text/graphLines.js";
import { GRAPH_LIMITS, STATES } from "../../src/domain/constants.js";
import { KEYS } from "../../src/adapters/kvs/keys.js";

const SITE = "https://example.atlassian.net";
const CONNECTION = "conn-1";

function fakeGraphClient() {
  const calls = { set: [], del: [] };
  const client = {
    calls,
    fail: false,
    failDelete: false,
    reject: new Set(),
    rejectShape: (id) => ({ id }),
    throwOnSet: false,
    async setObjects(req) {
      if (client.throwOnSet) throw new Error("validation");
      if (req.objects.length < 1 || req.objects.length > GRAPH_LIMITS.OBJECTS_PER_CALL) throw new Error("objects 1-100");
      calls.set.push(structuredClone(req));
      if (client.fail) return { success: false, error: "down" };
      const rejected = req.objects.filter((o) => client.reject.has(o.id));
      return {
        success: true,
        results: {
          accepted: req.objects.filter((o) => !client.reject.has(o.id)).map((o) => ({ entityType: OBJECT_TYPE, entityId: { id: o.id } })),
          rejected: rejected.map((o) => ({ key: { entityType: OBJECT_TYPE, entityId: client.rejectShape(o.id) }, errors: [{ key: "x", message: "bad" }] })),
          validObjects: [],
        },
      };
    },
    async deleteObjectsByExternalId(req) {
      if (req.externalIds.length < 1 || req.externalIds.length > GRAPH_LIMITS.IDS_PER_DELETE) throw new Error("ids 1-100");
      if (client.fail || client.failDelete) return { success: false, error: "down" };
      calls.del.push(structuredClone(req)); // only deletes that were taken
      return { success: true };
    },
  };
  return client;
}

async function graphEnv({ cards = [card("PLN-212"), card("PLN-215")], connected = true, publishing = true, ...rest } = {}) {
  const env = await setup({ cards, ...rest });
  if (publishing) await env.settings.saveGraphPublishing(PROJECT, true, "acc-you", NOW);
  const client = fakeGraphClient();
  let siteReads = 0;
  const graph = makeGraphPublisher({
    client,
    kvs: env.kvs,
    siteUrl: async () => (siteReads++, `${SITE}/`),
    logger: env.logger,
    now: () => env.clock.now(),
  });
  if (connected) await graph.saveConnection({ action: "CREATED", connectionId: CONNECTION, at: NOW });
  // One publisher per invocation in the app: tests build use cases again to drop the kept connection.
  const fresh = () => {
    const g = makeGraphPublisher({ client, kvs: env.kvs, siteUrl: async () => (siteReads++, SITE), logger: env.logger, now: () => env.clock.now() });
    const ports = { ...env.ports, graph: g };
    return { ports, uc: makeUseCases(ports) };
  };
  const ports = { ...env.ports, graph };
  return { ...env, client, graph, ports, uc: makeUseCases(ports), fresh, siteReads: () => siteReads };
}

const written = (client) => client.calls.set.flatMap((c) => c.objects);
const deleted = (client) => client.calls.del.flatMap((c) => c.externalIds);

test("a card is written once as an atlassian:document with key, text, link and associations", async () => {
  const env = await graphEnv();
  await env.repo.saveMatch({ cardId: "c-PLN-215", incomingKey: "PLN-300", matchedBy: "link", at: NOW });
  await env.uc.reconcile();
  const objects = written(env.client);
  assert.deepEqual(objects.map((o) => o.id).sort(), ["c-PLN-212", "c-PLN-215"]);
  const doc = objects.find((o) => o.id === "c-PLN-215");
  assert.equal(doc.schemaVersion, "2.0");
  assert.match(doc.displayName, /^Known issue in 4\.2: PLN-215 · /, "the release is in the title, for search");
  assert.deepEqual(doc[OBJECT_TYPE].labels, ["4.2", "4.3"], "releases and the fix version as labels");
  assert.equal(doc.url, `${SITE}/browse/PLN-215`);
  assert.equal(doc.createdAt, NOW);
  assert.ok(doc.updateSequenceNumber > 0);
  assert.deepEqual(doc.permissions, [{ accessControls: [{ principals: [{ type: "ATLASSIAN_WORKSPACE" }] }] }]);
  // Incoming bugs are counted, not associated: their security level is not read.
  assert.deepEqual(doc.associations.set, [{ associationType: "issueIdOrKeys", values: ["PLN-215", "PLN-7"] }]);
  assert.equal(doc[OBJECT_TYPE].content.mimeType, "text/plain");
  const text = doc[OBJECT_TYPE].content.text;
  assert.match(text, /^State: /m);
  assert.match(text, /^Rests on: PLN-7 stays in Done · fix ships in 4\.3 · due Dec 5$/m);
  assert.match(text, /^Fix: /m);
  assert.match(text, /Seen in 1 incoming bug/);
  // Workspace-wide visibility: no summary, no owner id, no customer note.
  assert.doesNotMatch(JSON.stringify(doc), /Outlook invites|acc-ana/);
  assert.equal(env.client.calls.set.length, 1, "both cards in one call");
  assert.equal(env.client.calls.set[0].connectionId, CONNECTION);
});

test("unchanged cards are not written again; a hash change writes that card only", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  assert.equal(written(env.client).length, 2);
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 2, "no write when nothing changed");

  env.jira.state.issues["PLN-7"].done = false; // the workaround left Done: state changes
  await env.fresh().uc.reconcile();
  const again = written(env.client).slice(2);
  assert.deepEqual(again.map((o) => o.id).sort(), ["c-PLN-212", "c-PLN-215"], "both rest on PLN-7");
  assert.ok(again.every((o) => /Needs a decision/.test(o[OBJECT_TYPE].content.text)));
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 4, "and not again after that");
  assert.equal(env.siteReads(), 1, "the site address is read once and kept");
});

test("a withdrawn card's document is deleted, once", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  const c = await env.repo.getCardByDefect("PLN-215");
  await env.repo.saveCard({ ...c, withdrawn: true }, c);
  await env.fresh().uc.reconcile();
  assert.deepEqual(env.client.calls.del, [{ objectType: OBJECT_TYPE, externalIds: ["c-PLN-215"], connectionId: CONNECTION }]);
  await env.fresh().uc.reconcile();
  assert.equal(env.client.calls.del.length, 1, "nothing left to delete");
  assert.equal(await env.kvs.get(KEYS.graphObject("c-PLN-215")), undefined);
});

test("Withdraw it from the card deletes the document on the same pass", async () => {
  const env = await graphEnv({ cards: [card("PLN-215")] });
  await env.uc.reconcile();
  env.jira.state.issues["PLN-215"].fixVersions = ["4.4"];
  env.jira.state.issues["PLN-215"].changelog = [{ field: "fixVersion", from: "4.3", to: "4.4", actor: "acc-sam", at: NOW }];
  const { uc } = env.fresh();
  await uc.decide({ action: "withdraw", confirm: true }, ctxFor("PLN-215"));
  assert.deepEqual(deleted(env.client), ["c-PLN-215"]);
});

test("Clean up example deletes the documents of the cards it removes", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  await env.settings.saveExample("PLN", { projectKey: "PLN", projectId: PROJECT, issueIds: [] });
  const example = { deleteIssue: async () => true, deleteProject: async () => true };
  const ports = { ...env.fresh().ports, example };
  await makeUseCases(ports).cleanUpExample({}, projectCtx());
  assert.deepEqual(deleted(env.client).sort(), ["c-PLN-212", "c-PLN-215"]);
});

test("a graph failure never fails the card write; reconcile sends it again", async () => {
  const env = await graphEnv();
  env.client.fail = true;
  await env.uc.reconcile();
  const vm = await env.uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.ok(vm, "the card still opens");
  assert.equal(env.jira.state.issues["PLN-212"].properties.knownIssue.cardId, "c-PLN-212", "entity property still written");
  assert.ok(env.logger.lines.some((l) => l.event === "graph.write.skipped"));
  assert.ok(env.logger.lines.every((l) => !JSON.stringify(l).includes("Google sync")), "codes only in logs");

  env.client.fail = false;
  const before = written(env.client).length;
  await env.fresh().uc.reconcile();
  assert.ok(written(env.client).slice(before).some((o) => o.id === "c-PLN-212"), "retried although the property is current");
});

test("a thrown SDK error and a rejected object are isolated too", async () => {
  const env = await graphEnv();
  env.client.throwOnSet = true;
  await env.uc.reconcile();
  env.client.throwOnSet = false;
  env.client.reject.add("c-PLN-215");
  await env.fresh().uc.reconcile();
  assert.equal(await env.kvs.get(KEYS.graphObject("c-PLN-215")), undefined, "rejected: kept out of date, sent again");
  assert.ok(await env.kvs.get(KEYS.graphObject("c-PLN-212")));
});

test("no connection: no graph call, no extra storage, Setup says not connected", async () => {
  const env = await graphEnv({ connected: false });
  await env.uc.reconcile();
  await env.uc.getCardForIssue({}, ctxFor("PLN-212"));
  assert.equal(env.client.calls.set.length + env.client.calls.del.length, 0);
  assert.ok(![...env.kvs.store.keys()].some((k) => k.startsWith("graph:object:")));
  assert.deepEqual((await env.uc.getSetup({}, projectCtx())).graph, { connected: false, publishing: true });
  const plain = await setup();
  assert.deepEqual((await plain.uc.getSetup({}, projectCtx())).graph, { connected: false, publishing: false }, "no graph port at all");
});

test("onConnectionChange stores and clears the connection; a new connection gets every card again", async () => {
  const env = await graphEnv({ connected: false });
  const handlers = makeGraphHandlers(() => env.fresh().uc, env.logger);
  await handlers.onConnectionChange({ body: { action: "CREATED", name: "Known issues", connectionId: CONNECTION } });
  assert.deepEqual((await env.fresh().uc.getSetup({}, projectCtx())).graph, { connected: true, publishing: true });
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 2);

  await handlers.onConnectionChange({ action: "DELETED", connectionId: CONNECTION });
  assert.deepEqual((await env.fresh().uc.getSetup({}, projectCtx())).graph, { connected: false, publishing: true });
  await handlers.onConnectionChange({ action: "CREATED", connectionId: "conn-2" });
  await env.fresh().uc.reconcile();
  const second = env.client.calls.set.filter((c) => c.connectionId === "conn-2").flatMap((c) => c.objects);
  assert.equal(second.length, 2);
  assert.equal((await handlers.onConnectionChange({ action: "CREATED", connectionId: "bad id!" })).saved, false);
});

test("a simulated clock is never published", async () => {
  const env = await graphEnv();
  await env.settings.saveClockOffset(PROJECT, 30);
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 0);
});

test("associations: defect, then supports; each once; at most 500; incoming bugs only counted", () => {
  const supports = Array.from({ length: 600 }, (_, i) => ({ kind: "done", key: `PLN-${1000 + i}` }));
  const c = card("PLN-215", { restsOn: [{ kind: "done", key: "PLN-7" }, { kind: "done", key: "PLN-7" }, ...supports] });
  const list = graphAssociations(c);
  assert.equal(list.length, GRAPH_LIMITS.MAX_ASSOCIATIONS);
  assert.deepEqual(list.slice(0, 3), ["PLN-215", "PLN-7", "PLN-1000"]);
  assert.equal(new Set(list).size, list.length);
  const doc = knownIssueDocument(c, { state: STATES.HOLDING, hash: "h", reasons: [] }, ["PLN-300", "PLN-301"]);
  assert.equal(doc.associations.length, GRAPH_LIMITS.MAX_ASSOCIATIONS);
  assert.ok(!doc.associations.includes("PLN-300"));
  assert.match(doc.text, /Seen in 2 incoming bugs/);
  const more = knownIssueDocument(c, { state: STATES.HOLDING, hash: "h", reasons: [] }, ["PLN-300", "PLN-301", "PLN-302"]);
  assert.notEqual(more.hash, doc.hash, "a new incoming bug changes the text, so the hash");
});

test("title and labels name the releases; a fixed card names its fix", () => {
  const c = card("PLN-4", { releases: ["4.2"], alsoIn: ["4.3"], restsOn: [{ kind: "fixIn", version: "4.4" }] });
  const holding = knownIssueDocument(c, { state: STATES.HOLDING, hash: "h", reasons: [] });
  assert.equal(holding.title, "Known issue in 4.2: PLN-4 · Holding");
  assert.deepEqual(holding.labels, ["4.2", "4.3", "4.4"]);
  const fixed = knownIssueDocument(c, { state: STATES.FIXED, fixedIn: "4.5", hash: "h", reasons: [] });
  assert.equal(fixed.title, "Known issue in 4.2: PLN-4 · Fixed in 4.5");
  assert.deepEqual(fixed.labels, ["4.2", "4.3", "4.4", "4.5"]);
  assert.equal(knownIssueDocument(card("PLN-4", { releases: [] }), { state: STATES.NEEDS_DECISION, hash: "h", reasons: [] }).title, "Known issue: PLN-4 · Needs a decision");
});

test("more than 100 changed cards go out in calls of at most 100 objects; deletes in 100 ids", async () => {
  const issues = {};
  const cards = [];
  for (let i = 0; i < 230; i++) {
    const key = `PLN-${2000 + i}`;
    issues[key] = { done: false, fixVersions: ["4.3"], changelog: [], isBug: true, summary: "", labels: [], components: [], affectsVersions: [], links: [], projectId: PROJECT, properties: {} };
    cards.push(card(key, { restsOn: [{ kind: "fixIn", version: "4.3" }] }));
  }
  const env = await graphEnv({ cards, issues });
  const docs = cards.map((c) => knownIssueDocument(c, { state: STATES.HOLDING, hash: c.id, reasons: [] }));
  const res = await env.graph.publish(docs);
  assert.deepEqual(res, { written: 230, failed: 0 });
  assert.deepEqual(env.client.calls.set.map((c) => c.objects.length), [100, 100, 30]);
  const gone = await env.graph.remove(cards.map((c) => c.id));
  assert.deepEqual(gone, { removed: 230, failed: 0 });
  assert.deepEqual(env.client.calls.del.map((c) => c.externalIds.length), [100, 100, 30]);
});

test("off by default: a project that has not turned it on is never written", async () => {
  const env = await graphEnv({ publishing: false });
  await env.uc.reconcile();
  assert.equal(env.client.calls.set.length, 0);
  assert.equal((await env.uc.getSetup({}, projectCtx())).graph.publishing, false);
});

test("Setup: only a project admin turns it on or off; off deletes the project's documents now", async () => {
  const env = await graphEnv({ publishing: false });
  const on = await env.uc.saveGraphPublishing({ publish: true }, projectCtx());
  assert.deepEqual(on.graph, { connected: true, publishing: true });
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 2);
  const off = await env.fresh().uc.saveGraphPublishing({ publish: false }, projectCtx());
  assert.equal(off.graph.publishing, false);
  assert.deepEqual(deleted(env.client).sort(), ["c-PLN-212", "c-PLN-215"]);
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 2, "nothing written again while off");
  env.jira.deny(`project:${PROJECT}`);
  await assert.rejects(env.fresh().uc.saveGraphPublishing({ publish: true }, projectCtx("acc-x")), { code: "FORBIDDEN" });
  assert.equal(await env.settings.getGraphPublishing(PROJECT), false);
});

test("an issue security level on the defect or a support keeps the card out, and deletes its document", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  assert.equal(written(env.client).length, 2);
  env.jira.state.issues["PLN-215"].secured = true;
  await env.fresh().uc.reconcile();
  assert.deepEqual(deleted(env.client), ["c-PLN-215"]);
  env.jira.state.issues["PLN-7"].secured = true; // both cards rest on PLN-7
  env.jira.state.issues["PLN-7"].done = false; // and their hash changes
  await env.fresh().uc.reconcile();
  assert.deepEqual(deleted(env.client).sort(), ["c-PLN-212", "c-PLN-215"]);
  assert.equal(written(env.client).length, 2, "no write for a card under a security level");
});

test("a ship-policy label or component on the defect keeps the card out", async () => {
  const env = await graphEnv();
  env.jira.state.issues["PLN-215"].labels = ["Security"];
  await env.settings.savePolicy(PROJECT, { labels: ["security"], components: ["Google sync"] });
  await env.uc.reconcile();
  assert.deepEqual(written(env.client).map((o) => o.id), [], "PLN-215 by label, PLN-212 by component");
});

test("asApp: a defect that is gone has its document deleted; a viewer who can't see it deletes nothing", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  const hidden = await setup({ hidden: ["PLN-215"] });
  const viewer = makeUseCases({ ...env.fresh().ports, userReader: hidden.ports.userReader });
  await viewer.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(env.client.calls.del.length, 0, "the viewer's limited sight deletes nothing");
  delete env.jira.state.issues["PLN-215"];
  await env.fresh().uc.reconcile();
  assert.deepEqual(deleted(env.client), ["c-PLN-215"]);
});

test("opening a card sends no graph write (left to triggers and reconcile)", async () => {
  const env = await graphEnv();
  await env.uc.getCardForIssue({}, ctxFor("PLN-212"));
  await env.fresh().uc.getCardForIssue({}, ctxFor("PLN-215"));
  assert.equal(env.client.calls.set.length, 0);
});

test("a rejection whose id can't be matched keeps no hash for the whole batch", async () => {
  const env = await graphEnv();
  env.client.reject.add("c-PLN-215");
  env.client.rejectShape = (id) => ({ externalRef: `other-${id}` });
  await env.uc.reconcile();
  assert.equal(await env.kvs.get(KEYS.graphObject("c-PLN-212")), undefined, "nothing stored");
  assert.equal(await env.kvs.get(KEYS.graphObject("c-PLN-215")), undefined);
  env.client.reject.clear();
  await env.fresh().uc.reconcile();
  assert.ok(await env.kvs.get(KEYS.graphObject("c-PLN-212")), "sent again");
  // A rejection named under another field is still matched.
  const other = await graphEnv();
  other.client.reject.add("c-PLN-215");
  other.client.rejectShape = (id) => ({ externalId: id });
  await other.uc.reconcile();
  assert.ok(await other.kvs.get(KEYS.graphObject("c-PLN-212")));
  assert.equal(await other.kvs.get(KEYS.graphObject("c-PLN-215")), undefined);
});

test("writes pause after repeated failures with one code, try again an hour later and on a new connection", async () => {
  const env = await graphEnv();
  env.client.throwOnSet = true;
  for (let i = 0; i < PAUSE_AFTER; i++) {
    env.jira.state.issues["PLN-215"].properties = {};
    await env.fresh().uc.reconcile();
  }
  assert.ok(env.logger.lines.some((l) => l.event === "graph.write.paused"));
  env.client.throwOnSet = false;
  const before = env.client.calls.set.length;
  await env.fresh().uc.reconcile();
  assert.equal(env.client.calls.set.length, before, "paused: no call");
  env.clock.set(new Date(Date.parse(NOW) + PAUSE_RETRY_MS + 1000).toISOString());
  await env.fresh().uc.reconcile();
  assert.equal(written(env.client).length, 2, "tried again after an hour and taken");
  assert.equal(await env.kvs.get(KEYS.graphPause()), undefined, "a success clears the pause");

  const again = await graphEnv();
  again.client.fail = true;
  for (let i = 0; i < PAUSE_AFTER; i++) await again.fresh().uc.reconcile();
  again.client.fail = false;
  const tried = written(again.client).length;
  await again.fresh().uc.reconcile();
  assert.equal(written(again.client).length, tried, "paused");
  await makeGraphHandlers(() => again.fresh().uc, again.logger).onConnectionChange({ action: "UPDATED", connectionId: CONNECTION });
  await again.fresh().uc.reconcile();
  assert.equal(written(again.client).length, tried + 2, "a changed connection writes again");
  assert.equal(await again.kvs.get(KEYS.graphObject("c-PLN-212")).then((v) => v?.connectionId), CONNECTION);
});

test("a failed delete during clean up is sent again by the next reconcile", async () => {
  const env = await graphEnv();
  await env.uc.reconcile();
  await env.settings.saveExample("PLN", { projectKey: "PLN", projectId: PROJECT, issueIds: [] });
  const example = { deleteIssue: async () => true, deleteProject: async () => true };
  env.client.failDelete = true;
  await makeUseCases({ ...env.fresh().ports, example }).cleanUpExample({}, projectCtx());
  assert.equal(env.client.calls.del.length, 0);
  assert.deepEqual(((await env.kvs.get(KEYS.graphPendingDelete()))?.ids ?? []).sort(), ["c-PLN-212", "c-PLN-215"]);
  env.client.failDelete = false;
  await env.fresh().uc.reconcile();
  assert.deepEqual(deleted(env.client).sort(), ["c-PLN-212", "c-PLN-215"]);
  assert.equal(await env.kvs.get(KEYS.graphPendingDelete()), undefined);
  assert.equal(await env.kvs.get(KEYS.graphObject("c-PLN-215")), undefined);
});

test("the issue reader keeps only whether a security level is set", async () => {
  const { mapIssue, ISSUE_FIELDS } = await import("../../src/adapters/jira/mappers.js");
  assert.ok(ISSUE_FIELDS.includes("security"));
  assert.equal(mapIssue({ id: "1", key: "PLN-1", fields: { security: { id: "10000", name: "Staff" } } }).issue.secured, true);
  assert.equal(mapIssue({ id: "1", key: "PLN-1", fields: { security: null } }).issue.secured, false);
  assert.ok(!JSON.stringify(mapIssue({ id: "1", key: "PLN-1", fields: { security: { id: "10000", name: "Staff" } } })).includes("Staff"));
});
