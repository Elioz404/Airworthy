// Replays a battery case (SPEC 7) through the application: the use cases of src/application
// wired to in-memory fakes (the fake Jira and memory KVS of test/support, behind the real card
// repository, settings and per-project clock). The harness plays Jira: it changes the fake Jira
// world as SPEC 7.1 states and builds, for each event, a Jira-shaped product-event payload
// (issue, changelog items, atlassianId) that goes through the real trigger handlers
// (src/handlers/triggers.js: key validation) and the real event mappers
// (src/adapters/jira/eventMapper.js) before it reaches the use case. What the harness assumes
// about Jira, and the eval does not check: the payload shape (taken from the mappers and their
// tests), one event per issue with its own changelog id on a bulk move, the same changelog id
// on a redelivery, and selfGenerated false (no event here comes from the app's own writes).
// After every step it runs the scheduled reconcile pass (SPEC 7.1, last paragraph); in
// production that pass is a scheduled trigger every five minutes (manifest.yml), so with
// { reconcile: "clock" } it runs on clockAdvance steps only. It then reads what each step
// expects:
// - cards: the card from the repository, evaluated by the application's own evaluateCards at
//   the step's instant (state, reasons, fixedIn), and the stored knownIssue property, which must
//   carry the same state;
// - jqlNeedsDecisionCount: issues whose stored knownIssue.state is "needs-decision";
// - holdingUp: the stored holdingUp.holdingUpCount on the support issue;
// - holdingUpOwners: owner account ids of the "Holding up" view (getHoldingUp), sorted;
// - incoming: the stored match for the new bug; auditEntries: the grouped move log.
// One Jira event per issue: a bulk move of 30 issues is 30 issue-updated events, each with its
// own changelog id (`<eventId>:<key>`). A repeated event id is delivered again with the same
// changelog id and the world unchanged; the app's own idempotency handles it.
import { setup, PROJECT } from "../../test/support/world.mjs";
import { readMoveLog } from "../../src/application/moveLog.js";
import { evaluateCards } from "../../src/application/evaluation.js";
import { timeForCards } from "../../src/application/projectTime.js";
import { JQL_STATE } from "../../src/domain/constants.js";
import { makeTriggerHandlers } from "../../src/handlers/triggers.js";
import { mapIssueCreated, mapIssueUpdated, mapVersionReleased } from "../../src/adapters/jira/eventMapper.js";
import { deliveries, startInstant, askedKeys, initialStatus } from "./battery.mjs";

const toFakeIssue = (issue) => ({
  labels: [],
  properties: {},
  ...structuredClone(issue),
  status: initialStatus(issue),
  isBug: issue.type === "bug",
  projectId: PROJECT,
});

const toFakeVersions = (versions) =>
  Object.fromEntries(
    Object.entries(versions)
      .sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
      .map(([name, v]) => [name, { released: v.released === true, releaseDate: null }]),
  );

const toCard = (c, createdAt) => ({
  projectId: PROJECT,
  ownerLabel: null,
  alsoIn: [],
  customerNote: "",
  createdAt,
  ...structuredClone(c),
  releases: c.releases ?? [],
});

// avi:jira:updated:issue as Forge delivers it: only what eventMapper reads.
const issueUpdatedEvent = (payload, key, changelogId, items) => ({
  issue: { key, fields: { project: { id: PROJECT }, updated: payload.at } },
  changelog: { id: changelogId, items },
  atlassianId: payload.actor ?? undefined,
});
const statusItem = (p) => ({ field: "status", fieldId: "status", fromString: p.from ?? null, toString: p.to });
const fixItems = (p) => [{ field: "Fix Version", fieldId: "fixVersions", ...(present(p.from) ? { fromString: p.from } : {}), ...(present(p.to) ? { toString: p.to } : {}) }];

const present = (v) => v !== null && v !== undefined;

/** Runs one case through the application. Returns one observation per step. */
export async function runAirworthy(battery, { reconcile = "every-step" } = {}) {
  const start = startInstant(battery);
  const issues = Object.fromEntries(Object.entries(battery.initial.world.issues).map(([k, v]) => [k, toFakeIssue(v)]));
  const versions = toFakeVersions(battery.initial.world.versions);
  const cards = battery.initial.cards.map((c) => toCard(c, start));
  const env = await setup({ cards, issues, versions, hidden: battery.initial.world.unreadable ?? [] });
  const { jira, repo, uc, clock, ports } = env;
  // The fake keeps the version list twice (by name, and the project list the detector reads).
  const world = { issues: jira.state.issues, versions: jira.state.versions };
  const markReleased = (name) => {
    for (const v of jira.state.projectVersions[PROJECT] ?? []) if (v.name === name) v.released = true;
  };

  let current = start;
  const errors = [];
  const logger = { error: (name, data) => errors.push(`${name} ${JSON.stringify(data)}`), warn() {}, info() {}, debug() {} };
  const triggers = makeTriggerHandlers(() => uc, { logger, mappers: { mapIssueCreated, mapIssueUpdated, mapVersionReleased }, now: () => current });

  const observations = [];
  for (const { step, payload, now } of deliveries(battery, world, toFakeIssue)) {
    clock.set(now);
    current = now;
    const id = payload.eventId ?? `step-${observations.length + 1}`;
    switch (payload.type) {
      case "transition":
        await triggers.onIssueUpdated(issueUpdatedEvent(payload, payload.key, id, [statusItem(payload)]));
        break;
      case "fixVersionChange":
        await triggers.onIssueUpdated(issueUpdatedEvent(payload, payload.key, id, fixItems(payload)));
        break;
      case "bulkMove":
        for (const key of payload.keys) await triggers.onIssueUpdated(issueUpdatedEvent(payload, key, `${id}:${key}`, fixItems(payload)));
        break;
      case "release":
        markReleased(payload.version);
        await triggers.onVersionReleased({ version: { name: payload.version, projectId: Number(PROJECT) }, atlassianId: payload.actor ?? undefined });
        break;
      case "createIssue":
        await triggers.onIssueCreated({ issue: { key: payload.key, fields: { project: { id: PROJECT } } } });
        break;
      case "propertyTamper": {
        const issue = jira.state.issues[payload.key];
        (issue.properties ??= {})[payload.property] = structuredClone(payload.value);
        break;
      }
      case "clockAdvance":
        break;
    }
    if (reconcile !== "clock" || payload.type === "clockAdvance") await triggers.reconcile();
    if (errors.length) throw new Error(`${battery.id} step ${observations.length + 1}: ${errors.join("; ")}`);
    observations.push(await observe(env, step.expect, now));
  }
  return observations;

  async function observe({ jira }, expect, now) {
    const asked = askedKeys(expect);
    const out = { cards: {}, holdingUp: {}, holdingUpOwners: {}, incoming: {} };
    for (const cardId of asked.cards) {
      const card = await repo.getCard(cardId);
      if (!card) {
        out.cards[cardId] = { state: null };
        continue;
      }
      const { evaluated } = await evaluateCards(ports.appReader, [card], await timeForCards(ports, [card], now));
      const [{ result }] = evaluated;
      const stored = jira.state.issues[card.defect]?.properties?.knownIssue ?? null;
      out.cards[cardId] = {
        state: result.state,
        reasons: result.reasons,
        fixedIn: result.fixedIn,
        jqlState: JQL_STATE[result.state],
        cachedState: stored?.state ?? null,
      };
    }
    out.jqlNeedsDecisionCount = Object.values(jira.state.issues).filter((i) => i.properties?.knownIssue?.state === "needs-decision").length;
    for (const key of asked.holdingUp) {
      out.holdingUp[key] = jira.state.issues[key]?.properties?.holdingUp?.holdingUpCount ?? 0;
      const view = await uc.getHoldingUp({}, { accountId: "acc-eval", issueKey: key, projectId: PROJECT, timezone: "UTC" });
      out.holdingUpOwners[key] = [...new Set((view.owners ?? []).map((o) => o.accountId).filter(Boolean))].sort();
    }
    for (const key of asked.incoming) out.incoming[key] = (await repo.getMatch(key))?.cardId ?? null;
    out.auditEntries = (await readMoveLog(repo, PROJECT)).length;
    return out;
  }
}
