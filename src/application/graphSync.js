// Teamwork Graph (layer 2): each card as one document, written from the same place and on the
// same passes that keep the `knownIssue` entity property current (evaluation.js). Without a
// `graph` port or without a connection nothing here runs and the app works as it does without it.
// A graph failure never fails or blocks a card write: it is logged (code only) and the next pass
// (the scheduled reconcile at the latest) sends what is still out of date.
//
// Who can see a document: the connector writes with replicatesPermissions false, and then "all
// ingested data is visible to every user in the Atlassian workspace"
// (https://developer.atlassian.com/platform/forge/manifest-reference/modules/teamwork-graph-connector/).
// Access lists name groups by the connector's own ids, not Jira's
// (https://developer.atlassian.com/platform/teamwork-graph/permissions-and-access-control-lists/),
// so a document cannot follow a Jira project's permissions. A card is therefore published only when
// - its project turned publishing on in Setup (off by default), and
// - neither its defect nor an issue it rests on has an issue security level, and
// - the defect has no label or component of the project's ship policy ("security", "data-loss").
// A card that stops meeting these, a withdrawn card and (on asApp passes) a card whose defect is
// gone or unreadable has its document deleted.
import { STATES, isBlockedByPolicy } from "../domain/index.js";
import { SUPPORT_KINDS } from "../domain/constants.js";
import { knownIssueDocument } from "../domain/text/graphLines.js";

const warn = (logger, e) => logger.warn("graph.sync.skipped", { code: e?.code ?? "INTERNAL" });

const keysOf = (card) => [card.defect, ...(card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.DONE).map((s) => s.key)];

/** Per project: publishing on, and its ship policy. Read once per project per call. */
async function projectRules(settings, projectIds) {
  const rules = new Map();
  for (const id of new Set(projectIds)) {
    const on = typeof settings?.getGraphPublishing === "function" ? await settings.getGraphPublishing(id) : false;
    rules.set(id, { on, policy: on ? await settings.getPolicy(id) : null });
  }
  return rules;
}

/** Whether a card may be written to the workspace-wide graph, given an asApp or viewer world. */
export function mayPublish(card, world, rules) {
  const rule = rules.get(card.projectId);
  if (!rule?.on) return false;
  const defect = world?.issues?.[card.defect];
  if (!defect) return false;
  // A support missing from the world is unknown, so it counts as restricted.
  if (keysOf(card).some((k) => !world.issues[k] || world.issues[k].secured === true)) return false;
  return !isBlockedByPolicy(defect, rule.policy ?? { labels: [], components: [] }).blocked;
}

/**
 * `entries` are evaluated cards ({card, result, simulatedDays}) from `world`. A withdrawn card's
 * document is deleted, so is the document of a card that may not be published (see above); the
 * others are written when their hash changed. `removeIds` are cards to delete besides (asApp: the
 * defect is gone). With `write: false` (a viewer opening a card) only deletes are sent: the
 * writes are left to triggers and the reconcile, so a page view never waits on graph writes.
 * Values computed with a simulated clock ("Advance clock") are never published.
 */
export async function publishCards(ports, entries, world, { write = true, removeIds = [] } = {}) {
  const { graph, repo, settings, logger } = ports;
  if (!graph || (entries.length === 0 && removeIds.length === 0)) return;
  try {
    if (!(await graph.connection())) return;
    const real = entries.filter((e) => !((e.simulatedDays ?? 0) > 0));
    const rules = await projectRules(settings, real.map((e) => e.card.projectId));
    const live = [];
    const gone = [...removeIds];
    for (const e of real) {
      if (e.result.state !== STATES.WITHDRAWN && mayPublish(e.card, world, rules)) live.push(e);
      else gone.push(e.card.id);
    }
    if (write && live.length) {
      const incoming = await repo.listMatchesFor(live.map((e) => e.card.id));
      await graph.publish(live.map(({ card, result }) => knownIssueDocument(card, result, incoming.get(card.id) ?? [])));
    }
    if (gone.length) await graph.remove(gone);
  } catch (e) {
    warn(logger, e);
  }
}

/** Deletes the documents of cards that no longer exist (clean up, a card replaced). */
export async function removeCards({ graph, logger }, cardIds) {
  if (!graph || cardIds.length === 0) return;
  try {
    if (!(await graph.connection())) return;
    await graph.remove(cardIds);
  } catch (e) {
    warn(logger, e);
  }
}

/** Reconcile: sends again the deletes that failed earlier (the cards may be gone from storage). */
export async function retryRemovals({ graph, logger }) {
  if (!graph || typeof graph.pendingRemovals !== "function") return;
  try {
    if (!(await graph.connection())) return;
    const ids = await graph.pendingRemovals();
    if (ids.length) await graph.remove(ids);
  } catch (e) {
    warn(logger, e);
  }
}

/** Setup: whether a Teamwork Graph connection exists, and whether this project is published. */
export async function graphStatus({ graph, settings, logger }, projectId) {
  const publishing = projectId && typeof settings?.getGraphPublishing === "function" ? await settings.getGraphPublishing(projectId) : false;
  if (!graph) return { connected: false, publishing };
  try {
    return { ...(await graph.status()), publishing };
  } catch (e) {
    warn(logger, e);
    return { connected: false, publishing };
  }
}

const ACTIONS = new Set(["CREATED", "UPDATED", "DELETED"]);

/**
 * onConnectionChange of the graph:connector module. The doc lists the fields at the top level and
 * shows them under `body` in its example, so both are read. After CREATED the next reconcile
 * writes every card of the projects that turned publishing on.
 */
export function makeOnGraphConnectionChange(ports) {
  return async function onGraphConnectionChange(change) {
    if (!ports.graph || !ACTIONS.has(change?.action)) return { saved: false };
    const saved = await ports.graph.saveConnection({ action: change.action, connectionId: change.connectionId, at: ports.clock.now() });
    ports.logger.info("graph.connection.changed", { reason: change.action, count: saved ? 1 : 0 });
    return { saved };
  };
}
