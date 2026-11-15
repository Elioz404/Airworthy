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
const TX_OPS = 25; // operations per KVS transaction; one card's writes are never split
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

  const indexKeysOf = (card, previous) => [
    ...uniq([...restKeysOf(previous), ...restKeysOf(card)]).map((k) => KEYS.restsOn(k)),
    KEYS.byProject(card.projectId),
    KEYS.projects(),
  ];

  /** Index writes for one card against `lists` (read once for a whole batch, kept current). */
  function indexWrites(lists, card, previous) {
    const after = new Set(restKeysOf(card));
    const writes = [];
    const put = (key, next) => {
      lists.set(key, next);
      writes.push([key, next]);
    };
    for (const issueKey of uniq([...restKeysOf(previous), ...after])) {
      const storeKey = KEYS.restsOn(issueKey);
      const list = lists.get(storeKey);
      const next = after.has(issueKey) ? withId(list, card.id) : withoutId(list, card.id);
      if (next.length !== list.length) put(storeKey, next);
    }
    const projectList = lists.get(KEYS.byProject(card.projectId));
    if (!projectList.includes(card.id)) put(KEYS.byProject(card.projectId), withId(projectList, card.id));
    const projects = lists.get(KEYS.projects());
    if (!projects.includes(card.projectId)) put(KEYS.projects(), withId(projects, card.projectId));
    return writes;
  }

  async function commit(sets, deletes = []) {
    const tx = kvs.transact();
    for (const [key, value] of sets) tx.set(key, value);
    for (const key of deletes) tx.delete(key);
    await tx.execute();
  }

  /**
   * Commits groups of writes; each group stays inside one transaction, and small groups share
   * one. A key written twice keeps its last value (lists are accumulated, so it holds both).
   */
  async function commitGroups(groups) {
    let pending = new Map();
    for (const group of groups) {
      const fits = new Set([...pending.keys(), ...group.map(([k]) => k)]).size <= TX_OPS;
      if (!fits && pending.size > 0) {
        await commit([...pending]);
        pending = new Map();
      }
      for (const [key, value] of group) pending.set(key, value);
    }
    if (pending.size > 0) await commit([...pending]);
  }

  /** Card + indexes for many cards: one batched read of the index lists, few transactions. */
  async function saveCards(entries) {
    if (entries.length === 0) return;
    const lists = await getLists(uniq(entries.flatMap(({ card, previous }) => indexKeysOf(card, previous ?? null))));
    const groups = entries.map(({ card, previous }) => [
      [KEYS.card(card.id), card],
      [KEYS.byDefect(card.defect), card.id],
      ...indexWrites(lists, card, previous ?? null),
    ]);
    await commitGroups(groups);
  }

  const saveCard = (card, previous = null) => saveCards([{ card, previous }]);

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
    saveCards,
    async deleteCard(card) {
      const restKeys = restKeysOf(card).map((k) => KEYS.restsOn(k));
      const lists = await getLists([...restKeys, KEYS.byProject(card.projectId)]);
      const sets = [...lists].map(([key, list]) => [key, withoutId(list, card.id)]);
      await commit(sets, [KEYS.card(card.id), KEYS.byDefect(card.defect)]);
    },
    /**
     * Removes everything stored for a project and its cards: each card with its by-defect
     * entry, decisions, incoming matches and pending intent; the project's entries in the
     * rests-on lists (a list left empty is deleted), its card list, its place in the project
     * list, move rows, recent and pending releases. Idempotency markers keyed by event are left
     * to the daily prune. Returns how many keys were deleted.
     */
    async purgeProject(projectId, cards) {
      const ids = new Set(cards.map((c) => c.id));
      const restKeys = uniq(cards.flatMap(restKeysOf)).map((k) => KEYS.restsOn(k));
      const lists = await getLists([...restKeys, KEYS.projects(), ...cards.map((c) => KEYS.matches(c.id))]);
      const decisionRows = [];
      for (const card of cards) decisionRows.push(...(await listPrefix(KEYS.decisionPrefix(card.id))).map((r) => r.key));
      const deletes = [
        ...cards.flatMap((c) => [KEYS.card(c.id), KEYS.byDefect(c.defect), KEYS.lastDecision(c.id), KEYS.matches(c.id), KEYS.intent(c.defect)]),
        ...cards.flatMap((c) => lists.get(KEYS.matches(c.id)).map((incoming) => KEYS.match(incoming))),
        ...decisionRows,
        KEYS.byProject(projectId),
        KEYS.recentReleases(projectId),
      ];
      const sets = [];
      for (const key of restKeys) {
        const next = lists.get(key).filter((id) => !ids.has(id));
        if (next.length === 0) deletes.push(key);
        else sets.push([key, next]);
      }
      const projects = withoutId(lists.get(KEYS.projects()), projectId);
      if (projects.length === 0) deletes.push(KEYS.projects());
      else sets.push([KEYS.projects(), projects]);
      for (const [key, value] of sets) await kvs.set(key, value);
      const removed = await deleteKeys(uniq(deletes));
      const moves = (await listPrefix(KEYS.movePrefix(projectId))).map((r) => r.key);
      await deleteKeys(moves);
      const pending = await getList(KEYS.pendingReleases());
      const keep = pending.filter((p) => p.projectId !== projectId);
      if (keep.length !== pending.length) await (keep.length ? kvs.set(KEYS.pendingReleases(), keep) : kvs.delete(KEYS.pendingReleases()));
      return removed + moves.length;
    },
    listCardsRestingOn: async (issueKey) => getCards(await getList(KEYS.restsOn(issueKey))),
    /** `known`: cards already in hand by id; only the others are read. */
    async listCardsRestingOnAny(issueKeys, known = new Map()) {
      if (issueKeys.length === 0) return [];
      const lists = await getLists(issueKeys.map((k) => KEYS.restsOn(k)));
      const ids = uniq([...lists.values()].flat());
      const read = new Map((await getCards(ids.filter((id) => !known.has(id)))).map((c) => [c.id, c]));
      return ids.map((id) => known.get(id) ?? read.get(id)).filter(Boolean);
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
    /** cardId -> incoming bug keys matched to it, for many cards in one batched read. */
    async listMatchesFor(cardIds) {
      const ids = uniq(cardIds);
      if (ids.length === 0) return new Map();
      const lists = await getLists(ids.map((id) => KEYS.matches(id)));
      return new Map(ids.map((id) => [id, lists.get(KEYS.matches(id)) ?? []]));
    },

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
    /** markEvent for many cards in one batched read; returns the ids not seen before. */
    async markEvents(eventId, cardIds, at) {
      const ids = uniq(cardIds);
      if (ids.length === 0) return [];
      const found = await getMany(ids.map((id) => KEYS.event(eventId, id)));
      const unseen = ids.filter((id) => !found.has(KEYS.event(eventId, id)));
      await commitGroups(unseen.map((id) => [[KEYS.event(eventId, id), { at }]]));
      return unseen;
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
