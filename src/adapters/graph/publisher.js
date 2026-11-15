// GraphPublisher on the Teamwork Graph connector SDK (`@forge/teamwork-graph`, layer 2). The SDK
// client is passed in by the composition root, so tests run this adapter on a fake client.
//
// API used, as documented:
// - graph.setObjects({ objects, connectionId }) -> { success, results?: { accepted, rejected,
//   validObjects }, error? }, 1-100 objects per call
//   https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/
// - graph.deleteObjectsByExternalId({ objectType, externalIds, connectionId }) -> { success, error? },
//   1-100 ids per call
//   https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/delete-objects-by-external-id/
// - the `atlassian:document` object (schemaVersion "2.0", required fields)
//   https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-types-connectors/document/
// - permissions: only ATLASSIAN_WORKSPACE fits; USER ids are the connector's own external ids,
//   not Jira accountIds, and CONTAINER is only described for Confluence spaces
//   https://developer.atlassian.com/platform/teamwork-graph/permissions-and-access-control-lists/
// - associations to Jira issues: associationType "issueIdOrKeys", at most 500 per object
//   https://developer.atlassian.com/platform/teamwork-graph/create-relationships/
//   That guide shows `set` as one object; the document page and the SDK types (5.3.2,
//   types/objects/common.d.ts: `set: AssociationObject[]`, `lastUpdatedAt` required) show a list.
//   We follow the SDK types; a live site took the documents written this way.
// - `type.category`: the SDK types list upper case ("DOCUMENT"), the document page lower case.
//   We follow the SDK types; a live site took the documents written this way.
//
// - `labels` (list of strings) inside `atlassian:document`: the version names of the card.
//
// Every card's last written hash is kept with the connection it went to: an unchanged card is
// never sent again, a failed write is sent again on the next pass, and a new connection gets
// every card again. A rejection that cannot be matched to a document of the batch counts the
// whole batch as failed, so no hash is kept for a document that may not have been taken. A
// failed delete is kept in a pending list that reconcile works off (graphSync.retryRemovals).
// When every write of a pass fails with the same code on PAUSE_AFTER passes in a row (a shape
// the service refuses, say), writes pause for this connection: one try an hour, and a new or
// changed connection starts again. Nothing here throws to the caller for a graph failure: it is
// logged (code only) and reported as `failed`.
import { GRAPH_LIMITS, LIMITS } from "../../domain/constants.js";
import { KEYS } from "../kvs/keys.js";

export const OBJECT_TYPE = "atlassian:document";
const CONNECTION_ID_RE = /^[A-Za-z0-9._:-]{1,200}$/;
export const isConnectionId = (v) => typeof v === "string" && CONNECTION_ID_RE.test(v);

// Our own limits (not documented values): when writes pause, how often they are tried again,
// and how many failed deletes are kept for a retry.
export const PAUSE_AFTER = 5;
export const PAUSE_RETRY_MS = 3_600_000;
export const MAX_PENDING_DELETES = 1000;

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const codeOf = (e) => e?.code ?? e?.name ?? "GRAPH_ERROR";

/**
 * @param {{client:{setObjects:Function, deleteObjectsByExternalId:Function}, kvs, siteUrl:() => Promise<string>,
 *   logger, now:() => string}} deps
 */
export function makeGraphPublisher({ client, kvs, siteUrl, logger, now }) {
  let pendingConnection = null;
  const connection = () => {
    if (!pendingConnection) {
      pendingConnection = kvs.get(KEYS.graphConnection()).then((c) => (isConnectionId(c?.connectionId) ? c : null));
      pendingConnection.catch(() => (pendingConnection = null)); // a failed read is not kept
    }
    return pendingConnection;
  };

  async function readObjects(cardIds) {
    const found = new Map();
    for (const part of chunk(cardIds, LIMITS.KVS_BATCH)) {
      const res = await kvs.batchGet(part.map((id) => ({ key: KEYS.graphObject(id) })));
      const byKey = new Map((res?.successfulKeys ?? []).map(({ key, value }) => [key, value]));
      for (const id of part) if (byKey.get(KEYS.graphObject(id))) found.set(id, byKey.get(KEYS.graphObject(id)));
    }
    return found;
  }

  async function baseUrl() {
    const stored = await kvs.get(KEYS.graphSite());
    if (typeof stored?.url === "string") return stored.url;
    const url = String(await siteUrl()).replace(/\/+$/, "");
    if (!/^https:\/\//.test(url)) throw Object.assign(new Error("site"), { code: "SITE_URL" });
    await kvs.set(KEYS.graphSite(), { url });
    return url;
  }

  function toObject(doc, base, at, sequence) {
    return {
      schemaVersion: "2.0",
      id: doc.id,
      updateSequenceNumber: sequence,
      displayName: doc.title,
      description: doc.header,
      url: `${base}/browse/${encodeURIComponent(doc.defect)}`,
      createdAt: doc.createdAt,
      lastUpdatedAt: at,
      permissions: [{ accessControls: [{ principals: [{ type: "ATLASSIAN_WORKSPACE" }] }] }],
      associations: {
        lastUpdatedAt: at,
        set: [{ associationType: "issueIdOrKeys", values: doc.associations.slice(0, GRAPH_LIMITS.MAX_ASSOCIATIONS) }],
      },
      [OBJECT_TYPE]: {
        type: { category: "DOCUMENT", mimeType: "text/plain" },
        content: { mimeType: "text/plain", text: doc.text },
        labels: doc.labels ?? [],
      },
    };
  }

  // The SDK types (5.3.2, types/requests.d.ts) give `entityId` as Record<string, string> and
  // neither they nor the setObjects doc name its field, so every value is matched against the ids
  // of the batch. The live run (2026-11-15) had no rejection, so the field name is still unseen:
  // https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/
  // Returns the rejected ids, or null when a rejection names no id of the batch.
  function rejectedIds(results, ids) {
    const rejected = Array.isArray(results?.rejected) ? results.rejected : [];
    const found = new Set();
    for (const r of rejected) {
      const entityId = r?.key?.entityId;
      const values = typeof entityId === "string" ? [entityId] : entityId && typeof entityId === "object" ? Object.values(entityId) : [];
      const hit = values.find((v) => typeof v === "string" && ids.has(v));
      if (hit === undefined) return null;
      found.add(hit);
    }
    return found;
  }

  const rejectionCode = (results) => {
    const first = results?.rejected?.[0]?.errors?.[0];
    return `REJECTED:${typeof first?.key === "string" ? first.key.slice(0, 60) : "unknown"}`;
  };

  // Writes pause after PAUSE_AFTER passes in a row in which every write failed with one code.
  async function paused(conn, at) {
    const p = await kvs.get(KEYS.graphPause());
    if (!p || p.connectionId !== conn.connectionId || !(p.count >= PAUSE_AFTER)) return false;
    return (Date.parse(at) || 0) - (Date.parse(p.triedAt) || 0) < PAUSE_RETRY_MS;
  }
  async function notePass(conn, at, allFailedCode) {
    const p = await kvs.get(KEYS.graphPause());
    if (allFailedCode === null) {
      if (p) await kvs.delete(KEYS.graphPause());
      return;
    }
    const same = p && p.connectionId === conn.connectionId && p.code === allFailedCode;
    const count = same ? p.count + 1 : 1;
    await kvs.set(KEYS.graphPause(), { connectionId: conn.connectionId, code: allFailedCode, count, triedAt: at });
    if (count === PAUSE_AFTER) logger.warn("graph.write.paused", { count, code: "GRAPH_PAUSED" });
  }

  // Failed deletes, kept so that a card removed from storage never leaves its document behind.
  async function updatePending(failedIds, doneIds) {
    const stored = await kvs.get(KEYS.graphPendingDelete());
    const before = Array.isArray(stored?.ids) ? stored.ids : [];
    const done = new Set(doneIds);
    const next = [...new Set([...before, ...failedIds])].filter((id) => !done.has(id)).slice(-MAX_PENDING_DELETES);
    if (next.length === before.length && next.every((id, i) => id === before[i])) return;
    await (next.length ? kvs.set(KEYS.graphPendingDelete(), { ids: next }) : kvs.delete(KEYS.graphPendingDelete()));
  }

  return {
    connection,
    async status() {
      return { connected: Boolean(await connection()) };
    },

    /** Stores or clears the connection (onConnectionChange). */
    async saveConnection({ action, connectionId, at }) {
      pendingConnection = null;
      if (!isConnectionId(connectionId)) return false;
      await kvs.delete(KEYS.graphPause()); // a new or changed connection writes again
      if (action === "DELETED") {
        const stored = await kvs.get(KEYS.graphConnection());
        // Atlassian removes the connection's data itself; the kept hashes name the old connection.
        if (!stored || stored.connectionId === connectionId) {
          await kvs.delete(KEYS.graphConnection());
          await kvs.delete(KEYS.graphPendingDelete()); // the documents went with the connection
        }
        return true;
      }
      if (action !== "CREATED" && action !== "UPDATED") return false;
      await kvs.set(KEYS.graphConnection(), { connectionId, at });
      return true;
    },

    /** Writes the documents whose hash changed. @returns {{written:number, failed:number}} */
    async publish(docs) {
      const conn = await connection();
      if (!conn || docs.length === 0) return { written: 0, failed: 0 };
      const stored = await readObjects(docs.map((d) => d.id));
      const changed = docs.filter((d) => {
        const kept = stored.get(d.id);
        return !kept || kept.hash !== d.hash || kept.connectionId !== conn.connectionId;
      });
      if (changed.length === 0) return { written: 0, failed: 0 };
      const at = now();
      if (await paused(conn, at)) return { written: 0, failed: changed.length, paused: true };
      const base = await baseUrl();
      const sequence = Date.parse(at) || 0; // increases with every write of a card
      let written = 0;
      let failed = 0;
      const codes = new Set(); // codes of the calls in which nothing was taken
      for (const part of chunk(changed, GRAPH_LIMITS.OBJECTS_PER_CALL)) {
        let res;
        try {
          res = await client.setObjects({ objects: part.map((d) => toObject(d, base, at, sequence)), connectionId: conn.connectionId });
        } catch (e) {
          res = { success: false, error: codeOf(e) };
        }
        if (!res?.success) {
          failed += part.length;
          codes.add(typeof res?.error === "string" ? res.error.slice(0, 60) : "GRAPH_WRITE");
          logger.warn("graph.write.skipped", { count: part.length, code: "GRAPH_WRITE" });
          continue;
        }
        const rejected = rejectedIds(res.results, new Set(part.map((d) => d.id)));
        if (rejected === null) {
          // A rejection we cannot place: keep no hash, so the whole batch is sent again.
          failed += part.length;
          codes.add(rejectionCode(res.results));
          logger.warn("graph.write.rejected", { count: part.length, code: "GRAPH_REJECTED" });
          continue;
        }
        if (rejected.size) logger.warn("graph.write.rejected", { count: rejected.size, code: "GRAPH_REJECTED" });
        if (rejected.size === part.length) codes.add(rejectionCode(res.results));
        for (const d of part) {
          if (rejected.has(d.id)) {
            failed++;
            continue;
          }
          await kvs.set(KEYS.graphObject(d.id), { hash: d.hash, connectionId: conn.connectionId, at });
          written++;
        }
      }
      if (written > 0) logger.info("graph.write.done", { count: written });
      // One code for every failed call of a pass with nothing written counts toward the pause.
      await notePass(conn, at, written > 0 ? null : codes.size === 1 ? [...codes][0] : "GRAPH_WRITE");
      return { written, failed };
    },

    /** Deletes the documents of these cards, where one was written. @returns {{removed, failed}} */
    async remove(cardIds) {
      const conn = await connection();
      if (!conn || cardIds.length === 0) return { removed: 0, failed: 0 };
      const asked = [...new Set(cardIds)];
      const stored = await readObjects(asked);
      const ids = [...stored.keys()];
      let removed = 0;
      let failed = 0;
      const failedIds = [];
      for (const part of chunk(ids, GRAPH_LIMITS.IDS_PER_DELETE)) {
        // Hashes kept for an older connection: that data went with the connection.
        const current = part.filter((id) => stored.get(id).connectionId === conn.connectionId);
        let ok = true;
        if (current.length) {
          try {
            const res = await client.deleteObjectsByExternalId({ objectType: OBJECT_TYPE, externalIds: current, connectionId: conn.connectionId });
            ok = Boolean(res?.success);
          } catch {
            ok = false;
          }
        }
        if (!ok) {
          failed += part.length;
          failedIds.push(...part);
          logger.warn("graph.delete.skipped", { count: part.length, code: "GRAPH_DELETE" });
          continue;
        }
        for (const id of part) await kvs.delete(KEYS.graphObject(id));
        removed += current.length;
      }
      // Asked ids that did not fail are done, whether or not a document existed.
      const failedSet = new Set(failedIds);
      await updatePending(failedIds, asked.filter((id) => !failedSet.has(id)));
      return { removed, failed };
    },

    /** Card ids whose document delete failed and is still to be sent. */
    async pendingRemovals() {
      const stored = await kvs.get(KEYS.graphPendingDelete());
      return Array.isArray(stored?.ids) ? stored.ids.filter((id) => typeof id === "string") : [];
    },
  };
}
