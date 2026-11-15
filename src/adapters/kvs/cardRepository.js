// CardRepository on Forge KVS (`@forge/kvs`). Card + indexes are written in one transaction;
// `repairIndexes` rebuilds indexes from cards if a write is ever interrupted. Reads of many keys
// go through `batchGet` in bounded chunks. Only accountIds are stored for real people; display
// names are rendered at view time.
import { WhereConditions } from "@forge/kvs";
import { LIMITS, SUPPORT_KINDS } from "../../domain/constants.js";
import { KEYS } from "./keys.js";

const restKeysOf = (card) =>
  card ? [card.defect, ...(card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.DONE).map((s) => s.key)] : [];
const withId = (list, id) => (list.includes(id) ? list : [...list, id]);
const withoutId = (list, id) => list.filter((x) => x !== id);
const uniq = (list) => [...new Set(list)];
const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const QUERY_PAGE = 100;
const sameRelease = (a, b) => a.projectId === b.projectId && a.version === b.version;

/** @param {{kvs: import('@forge/kvs').KvsImpl}} deps */
export function makeCardRepository({ kvs }) {
  /** key -> value for every key that exists; chunks of LIMITS.KVS_BATCH, one chunk at a time. */
  async function getMany(keys) {
    const found = new Map();
    for (const part of chunk(uniq(keys), LIMITS.KVS_BATCH)) {
      const res = await kvs.batchGet(part.map((key) => ({ key })));
      for (const { key, value } of res?.successfulKeys ?? []) if (value !== undefined) found.set(key, value);
      // A key the batch could not serve is read on its own rather than treated as missing.
      for (const { key } of res?.failedKeys ?? []) {
        const value = await kvs.get(key);
        if (value !== undefined) found.set(key, value);
      }
    }
    return found;
  }

  const getList = async (key) => (await kvs.get(key)) ?? [];
  const getLists = async (keys) => {
    const found = await getMany(keys);
    return new Map(keys.map((k) => [k, found.get(k) ?? []]));
  };
  const getCards = async (ids) => {
    const found = await getMany(ids.map((id) => KEYS.card(id)));
    return ids.map((id) => found.get(KEYS.card(id))).filter(Boolean);
  };

  async function listIndexWrites(card, previous) {
    const before = new Set(restKeysOf(previous));
    const after = new Set(restKeysOf(card));
    const touched = uniq([...before, ...after]).map((k) => [k, KEYS.restsOn(k)]);
    const lists = await getLists([...touched.map(([, k]) => k), KEYS.byProject(card.projectId), KEYS.projects()]);
    const writes = [];
    for (const [issueKey, storeKey] of touched) {
      const list = lists.get(storeKey);
      const next = after.has(issueKey) ? withId(list, card.id) : withoutId(list, card.id);
      if (next.length !== list.length) writes.push([storeKey, next]);
    }
    const projectList = lists.get(KEYS.byProject(card.projectId));
    if (!projectList.includes(card.id)) writes.push([KEYS.byProject(card.projectId), withId(projectList, card.id)]);
    const projects = lists.get(KEYS.projects());
    if (!projects.includes(card.projectId)) writes.push([KEYS.projects(), withId(projects, card.projectId)]);
    return writes;
  }

  async function commit(sets, deletes = []) {
    const tx = kvs.transact();
    for (const [key, value] of sets) tx.set(key, value);
    for (const key of deletes) tx.delete(key);
    await tx.execute();
  }

  async function saveCard(card, previous = null) {
    const indexWrites = await listIndexWrites(card, previous);
    await commit([[KEYS.card(card.id), card], [KEYS.byDefect(card.defect), card.id], ...indexWrites]);
  }

  /** Every {key, value} under a prefix, page by page. */
  async function listPrefix(prefix) {
    const out = [];
    let cursor;
    do {
      let q = kvs.query().where("key", WhereConditions.beginsWith(prefix)).limit(QUERY_PAGE);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      out.push(...(page.results ?? []));
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }

  async function deleteKeys(keys) {
    for (const part of chunk(keys, LIMITS.KVS_BATCH)) await kvs.batchDelete(part.map((key) => ({ key })));
    return keys.length;
  }

  return {
    getCard: async (id) => (await kvs.get(KEYS.card(id))) ?? null,
    async getCardByDefect(defectKey) {
      const id = await kvs.get(KEYS.byDefect(defectKey));
      return id ? ((await kvs.get(KEYS.card(id))) ?? null) : null;
    },
    saveCard,
    async deleteCard(card) {
      const restKeys = restKeysOf(card).map((k) => KEYS.restsOn(k));
      const lists = await getLists([...restKeys, KEYS.byProject(card.projectId)]);
      const sets = [...lists].map(([key, list]) => [key, withoutId(list, card.id)]);
      await commit(sets, [KEYS.card(card.id), KEYS.byDefect(card.defect)]);
    },
    listCardsRestingOn: async (issueKey) => getCards(await getList(KEYS.restsOn(issueKey))),
    async listCardsRestingOnAny(issueKeys) {
      const lists = await getLists(issueKeys.map((k) => KEYS.restsOn(k)));
      return getCards(uniq([...lists.values()].flat()));
    },
    listProjectCards: async (projectId) => getCards(await getList(KEYS.byProject(projectId))),
    listProjectIds: () => getList(KEYS.projects()),

    /** Re-saves the cards whose by-defect or rests-on entries are missing; returns how many. */
    async repairIndexes(cards) {
      const restKeys = uniq(cards.flatMap(restKeysOf)).map((k) => KEYS.restsOn(k));
      const found = await getMany([...cards.map((c) => KEYS.byDefect(c.defect)), ...restKeys]);
      let repaired = 0;
      for (const card of cards) {
        const indexed =
          found.get(KEYS.byDefect(card.defect)) === card.id &&
          restKeysOf(card).every((k) => (found.get(KEYS.restsOn(k)) ?? []).includes(card.id));
        if (indexed) continue;
        await saveCard(card, null);
        repaired++;
      }
      return repaired;
    },

    getMatch: async (incomingKey) => (await kvs.get(KEYS.match(incomingKey))) ?? null,
    async saveMatch(match) {
      const list = await getList(KEYS.matches(match.cardId));
      await commit([
        [KEYS.match(match.incomingKey), match],
        [KEYS.matches(match.cardId), withId(list, match.incomingKey)],
      ]);
    },
    countMatches: async (cardId) => (await getList(KEYS.matches(cardId))).length,

    async logDecision(row) {
      await commit([
        [KEYS.decision(row.cardId, row.at), row],
        [KEYS.lastDecision(row.cardId), row],
      ]);
    },
    lastDecision: async (cardId) => (await kvs.get(KEYS.lastDecision(cardId))) ?? null,

    // Fix version moves: one row per move, so concurrent events never overwrite each other.
    // The row key is deterministic, so a redelivered event writes the same row again.
    async appendMoves(projectId, moves) {
      if (moves.length === 0) return;
      await commit(moves.map((m, i) => [KEYS.move(projectId, m.at, m.key, i), m]));
    },
    async listMoves(projectId) {
      const rows = await listPrefix(KEYS.movePrefix(projectId));
      return rows.map((r) => r.value).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    },
    async pruneMoves(projectId, keep) {
      const rows = await listPrefix(KEYS.movePrefix(projectId));
      const sorted = rows.sort((a, b) => (a.value.at < b.value.at ? -1 : a.value.at > b.value.at ? 1 : 0));
      return deleteKeys(sorted.slice(0, Math.max(0, sorted.length - keep)).map((r) => r.key));
    },
    clearMoves: async (projectId) => deleteKeys((await listPrefix(KEYS.movePrefix(projectId))).map((r) => r.key)),

    getRecentReleases: (projectId) => getList(KEYS.recentReleases(projectId)),
    saveRecentReleases: (projectId, list) => kvs.set(KEYS.recentReleases(projectId), list),

    // Releases whose "also in V" pass did not finish inside one trigger; reconcile resumes them.
    listPendingReleases: () => getList(KEYS.pendingReleases()),
    async savePendingRelease(entry) {
      const list = await getList(KEYS.pendingReleases());
      await kvs.set(KEYS.pendingReleases(), [...list.filter((p) => !sameRelease(p, entry)), entry]);
    },
    async clearPendingRelease(entry) {
      const list = await getList(KEYS.pendingReleases());
      await kvs.set(KEYS.pendingReleases(), list.filter((p) => !sameRelease(p, entry)));
    },

    async markEvent(eventId, cardId, at) {
      const key = KEYS.event(eventId, cardId);
      if ((await kvs.get(key)) !== undefined) return false;
      await kvs.set(key, { at });
      return true;
    },
    async pruneEventMarkers(olderThan) {
      const rows = await listPrefix(KEYS.eventPrefix());
      return deleteKeys(rows.filter(({ value }) => typeof value?.at === "string" && value.at < olderThan).map((r) => r.key));
    },

    getIntent: async (defectKey) => (await kvs.get(KEYS.intent(defectKey))) ?? null,
    setIntent: (defectKey, intent) => kvs.set(KEYS.intent(defectKey), intent),
    clearIntent: (defectKey) => kvs.delete(KEYS.intent(defectKey)),
  };
}
