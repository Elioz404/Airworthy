// Shared steps of every read path: one batched world for a set of cards, evaluate each card,
// rewrite the search cache only where the hash changed.
import {
  evaluate,
  needsRewrite,
  toHoldingUpProperty,
  toKnownIssueProperty,
  PROPERTY_KEYS,
  SUPPORT_KINDS,
  LIMITS,
} from "../domain/index.js";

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

/** One world read for all cards (+ extra keys), then `evaluate` per card. */
export async function evaluateCards(reader, cards, now, extraKeys = []) {
  const world = await reader.readWorld(worldRequestFor(cards, extraKeys));
  return { world, evaluated: cards.map((card) => ({ card, result: evaluate(card, world, now) })) };
}

const touchesUnreadable = (card, world) => {
  const unreadable = new Set(world.unreadable);
  return keysOf(card).some((k) => unreadable.has(k));
};

/**
 * Rewrites `knownIssue` on each defect whose stored value is stale. On viewer (asUser) paths
 * pass `skipUnreadable: true`: what the viewer cannot see never overwrites the app's cache.
 * @returns {Promise<Set<string>>} defect keys rewritten
 */
export async function syncKnownIssue({ writer, logger }, evaluated, world, { skipUnreadable }) {
  const rewritten = new Set();
  for (const { card, result } of evaluated) {
    if (!world.issues[card.defect]) continue;
    if (skipUnreadable && touchesUnreadable(card, world)) continue;
    const fresh = toKnownIssueProperty(card, result);
    if (!needsRewrite(world.issues[card.defect].properties?.[PROPERTY_KEYS.KNOWN_ISSUE] ?? null, fresh)) continue;
    try {
      await writer.setIssueProperty(card.defect, PROPERTY_KEYS.KNOWN_ISSUE, fresh);
      rewritten.add(card.defect);
    } catch (e) {
      logger.warn("cache.write.skipped", { cardId: card.id, code: e.code });
    }
  }
  return rewritten;
}

/** Rewrites `holdingUp` on each support key; `evaluated` must hold every card resting on them. */
export async function syncHoldingUp({ writer, logger }, keys, evaluated, world, now) {
  for (const key of keys) {
    if (!world.issues[key]) continue;
    const fresh = toHoldingUpProperty(key, evaluated, now);
    if (!needsRewrite(world.issues[key].properties?.[PROPERTY_KEYS.HOLDING_UP] ?? null, fresh)) continue;
    try {
      await writer.setIssueProperty(key, PROPERTY_KEYS.HOLDING_UP, fresh);
    } catch (e) {
      logger.warn("cache.write.skipped", { code: e.code });
    }
  }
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
  add(await repo.listCardsRestingOnAny(supportKeys));
  return { cards: [...byId.values()], supportKeys };
}

/** `cards` plus every card sharing one of their `done` supports (complete holding-up counts). */
export async function withPeers(repo, cards) {
  const supportKeys = [...new Set(cards.flatMap(doneKeysOf))];
  const byId = new Map(cards.map((c) => [c.id, c]));
  for (const c of await repo.listCardsRestingOnAny(supportKeys)) if (!byId.has(c.id)) byId.set(c.id, c);
  return { cards: [...byId.values()], supportKeys };
}

/**
 * Evaluate a set of cards asApp with one world read and bring both caches up to date
 * (triggers, reconcile). `update(card, result, world)` may return a changed card: it is saved
 * and re-evaluated in memory against the same world before the caches are written.
 */
export async function refreshCards(ports, cards, supportKeys, now, { update = null } = {}) {
  if (cards.length === 0) return { evaluated: [], world: null, updated: 0 };
  const read = await evaluateCards(ports.appReader, cards, now, supportKeys);
  const { world } = read;
  let evaluated = read.evaluated;
  let updated = 0;
  if (update) {
    const next = [];
    for (const entry of evaluated) {
      const changed = update(entry.card, entry.result, world);
      if (!changed) {
        next.push(entry);
        continue;
      }
      await ports.repo.saveCard(changed, entry.card);
      updated++;
      next.push({ card: changed, result: evaluate(changed, world, now) });
    }
    evaluated = next;
  }
  await syncKnownIssue(ports, evaluated, world, { skipUnreadable: false });
  await syncHoldingUp(ports, supportKeys, evaluated, world, now);
  return { evaluated, world, updated };
}
