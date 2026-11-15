// Entity property values (SPEC 5, 10.4). They are a search cache: written, compared by hash,
// never read back as input to `evaluate` or to a decision.
import { JQL_STATE, isClosed, SUPPORT_KINDS } from "./constants.js";
import { hashOf } from "./hash.js";

export function toKnownIssueProperty(card, result) {
  const releases = card.releases ?? [];
  return {
    cardId: card.id,
    state: JQL_STATE[result.state],
    release: releases.length ? releases[releases.length - 1] : "",
    evaluatedAt: result.evaluatedAt,
    hash: result.hash,
  };
}

// Open cards with a `done` support on `key` (SPEC 2.2: holdingUpCount).
export function cardsHoldingUp(key, evaluated) {
  return evaluated.filter(
    ({ card, result }) =>
      !isClosed(result.state) && (card.restsOn ?? []).some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key),
  );
}

export function toHoldingUpProperty(key, evaluated, now) {
  const cards = cardsHoldingUp(key, evaluated)
    .map(({ card }) => card.id)
    .sort();
  return { holdingUpCount: cards.length, cards, evaluatedAt: now, hash: hashOf({ key, cards }) };
}

// A stored value is stale when it is missing, or its hash or indexed fields differ.
export function needsRewrite(stored, fresh) {
  if (stored === null || typeof stored !== "object") return true;
  if (stored.hash !== fresh.hash) return true;
  return ["state", "release", "holdingUpCount"].some((k) => k in fresh && stored[k] !== fresh[k]);
}
