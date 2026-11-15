// Shared steps of every read path: one batched world for a set of cards, evaluate each card,
// rewrite the search cache only where the hash changed. Each card is evaluated at its project's
// instant (projectTime.js), so a simulated clock applies to that project only.
import {
  evaluate,
  needsRewrite,
  toHoldingUpProperty,
  toKnownIssueProperty,
  PROPERTY_KEYS,
  SUPPORT_KINDS,
  LIMITS,
} from "../domain/index.js";
import { forEachLimited } from "./parallel.js";
import { timeForCards } from "./projectTime.js";
import { publishCards } from "./graphSync.js";

export const doneKeysOf = (card) => (card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.DONE).map((s) => s.key);
const fixVersionsOf = (card) => (card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.FIX_IN).map((s) => s.version);
export const keysOf = (card) => [card.defect, ...doneKeysOf(card)];

export function worldRequestFor(cards, extraKeys = []) {
  const uniq = (list) => [...new Set(list)];
  return {
    issueKeys: uniq([...cards.flatMap(keysOf), ...extraKeys]),
    defectKeys: uniq(cards.map((c) => c.defect)),
    versionNames: uniq(cards.flatMap(fixVersionsOf)),
  };
}

/**
 * One card at its project's instant: {card, result, simulatedDays}. The simulated instant only
 * decides what is past due; `result.evaluatedAt` stays the real instant, so nothing written to
 * Jira or shown as "as of" carries a future time.
 */
export function evaluateAt(card, world, time) {
  const { now, simulatedDays } = time.of(card.projectId);
  return { card, result: { ...evaluate(card, world, now), evaluatedAt: time.real }, simulatedDays };
}

/**
 * One world read for all cards (+ extra keys), then `evaluate` per card.
 * @param {import("./projectTime.js").ProjectTime} time
 */
export async function evaluateCards(reader, cards, time, extraKeys = []) {
  const world = await reader.readWorld(worldRequestFor(cards, extraKeys));
  return { world, evaluated: cards.map((card) => evaluateAt(card, world, time)) };
}

const isSimulated = (entry) => (entry.simulatedDays ?? 0) > 0;

const touchesUnreadable = (card, world) => {
  const unreadable = new Set(world.unreadable);
  return keysOf(card).some((k) => unreadable.has(k));
};

/**
 * Rewrites `knownIssue` on each defect whose stored value is stale. On viewer (asUser) paths
 * pass `skipUnreadable: true`: what the viewer cannot see never overwrites the app's cache, and
 * the Teamwork Graph only gets deletes (graphSync.js). On asApp paths a card whose defect or a
 * support is gone or unreadable has its graph document deleted; a viewer's limited sight never
 * deletes one.
 * @returns {Promise<Set<string>>} defect keys rewritten
 */
export async function syncKnownIssue(ports, evaluated, world, { skipUnreadable }) {
  const { writer, logger } = ports;
  const rewritten = new Set();
  const stale = [];
  const current = [];
  const lost = []; // asApp only: cards whose issues the app can no longer read
  for (const entry of evaluated) {
    const { card, result, simulatedDays } = entry;
    if (!world.issues[card.defect]) {
      if (!skipUnreadable) lost.push(card.id);
      continue;
    }
    if (skipUnreadable && touchesUnreadable(card, world)) continue;
    current.push(entry);
    const fresh = toKnownIssueProperty(card, result, isSimulated({ simulatedDays }));
    if (!needsRewrite(world.issues[card.defect].properties?.[PROPERTY_KEYS.KNOWN_ISSUE] ?? null, fresh)) continue;
    stale.push({ card, fresh });
  }
  await forEachLimited(stale, async ({ card, fresh }) => {
    try {
      await writer.setIssueProperty(card.defect, PROPERTY_KEYS.KNOWN_ISSUE, fresh);
      rewritten.add(card.defect);
    } catch (e) {
      logger.warn("cache.write.skipped", { cardId: card.id, code: e.code });
    }
  });
  // Same cards, same pass: the Teamwork Graph document follows the card (graphSync.js). It keeps
  // its own hashes, so a graph write that failed is sent again even when the property is current.
  await publishCards(ports, current, world, { write: !skipUnreadable, removeIds: lost });
  return rewritten;
}

/** Rewrites `holdingUp` on each support key; `evaluated` must hold every card resting on them. */
export async function syncHoldingUp({ writer, logger }, keys, evaluated, world, now) {
  const stale = [];
  for (const key of keys) {
    if (!world.issues[key]) continue;
    const resting = evaluated.filter(({ card }) => doneKeysOf(card).includes(key));
    const fresh = toHoldingUpProperty(key, evaluated, now, resting.some(isSimulated));
    if (needsRewrite(world.issues[key].properties?.[PROPERTY_KEYS.HOLDING_UP] ?? null, fresh)) stale.push({ key, fresh });
  }
  await forEachLimited(stale, async ({ key, fresh }) => {
    try {
      await writer.setIssueProperty(key, PROPERTY_KEYS.HOLDING_UP, fresh);
    } catch (e) {
      logger.warn("cache.write.skipped", { code: e.code });
    }
  });
}

/**
 * Cards resting on `keys`, plus the cards sharing a `done` support with them, so the holding-up
 * counts written afterwards are complete. Bounded; the scheduled pass handles the rest.
 */
export async function collectAffected(repo, keys, limit = LIMITS.TRIGGER_CARD_BATCH) {
  const byId = new Map();
  const add = (cards) => cards.forEach((c) => byId.size < limit && byId.set(c.id, c));
  add(await repo.listCardsRestingOnAny(keys));
  const supportKeys = [...new Set([...byId.values()].flatMap(doneKeysOf))];
  // The lists of `keys` were just read; only the other supports need a lookup.
  const asked = new Set(keys);
  add(await repo.listCardsRestingOnAny(supportKeys.filter((k) => !asked.has(k)), byId));
  return { cards: [...byId.values()], supportKeys };
}

/**
 * `cards` plus every card sharing one of their `done` supports (complete holding-up counts).
 * `known` (id -> card) holds cards already in hand and current; they are not read again.
 */
export async function withPeers(repo, cards, known = new Map()) {
  const supportKeys = [...new Set(cards.flatMap(doneKeysOf))];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const inHand = new Map([...known, ...byId]);
  for (const c of await repo.listCardsRestingOnAny(supportKeys, inHand)) if (!byId.has(c.id)) byId.set(c.id, c);
  return { cards: [...byId.values()], supportKeys };
}

/**
 * Evaluate a set of cards asApp with one world read and bring both caches up to date
 * (triggers, reconcile). `now` is the real instant; each card is evaluated at its project's
 * instant. `update(card, result, world)` may return a changed card: it is saved and
 * re-evaluated in memory against the same world before the caches are written.
 */
export async function refreshCards(ports, cards, supportKeys, now, { update = null } = {}) {
  if (cards.length === 0) return { evaluated: [], world: null, updated: 0 };
  const time = await timeForCards(ports, cards, now);
  const read = await evaluateCards(ports.appReader, cards, time, supportKeys);
  const { world } = read;
  let evaluated = read.evaluated;
  let updated = 0;
  if (update) {
    const saves = [];
    evaluated = evaluated.map((entry) => {
      const changed = update(entry.card, entry.result, world);
      if (!changed) return entry;
      saves.push({ card: changed, previous: entry.card });
      return evaluateAt(changed, world, time);
    });
    await ports.repo.saveCards(saves);
    updated = saves.length;
  }
  await syncKnownIssue(ports, evaluated, world, { skipUnreadable: false });
  await syncHoldingUp(ports, supportKeys, evaluated, world, now);
  return { evaluated, world, updated };
}
