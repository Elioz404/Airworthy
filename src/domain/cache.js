// Entity property values (SPEC 5, 10.4). They are a search cache: written, compared by hash,
// never read back as input to `evaluate` or to a decision. A value computed with a simulated
// clock ("Advance clock") carries `simulated: true`, so a JQL user can tell it apart.
import { JQL_STATE, isClosed, SUPPORT_KINDS } from "./constants.js";
import { hashOf } from "./hash.js";

const flagged = (value, simulated) => (simulated ? { ...value, simulated: true } : value);

export function toKnownIssueProperty(card, result, simulated = false) {
  const releases = card.releases ?? [];
  return flagged(
    {
      cardId: card.id,
      state: JQL_STATE[result.state],
      release: releases.length ? releases[releases.length - 1] : "",
      evaluatedAt: result.evaluatedAt,
      hash: result.hash,
    },
    simulated,
  );
}

// Open cards with a `done` support on `key` (SPEC 2.2: holdingUpCount).
export function cardsHoldingUp(key, evaluated) {
  return evaluated.filter(
    ({ card, result }) =>
      !isClosed(result.state) && (card.restsOn ?? []).some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key),
  );
}

export function toHoldingUpProperty(key, evaluated, now, simulated = false) {
  const cards = cardsHoldingUp(key, evaluated)
    .map(({ card }) => card.id)
    .sort();
  return flagged({ holdingUpCount: cards.length, cards, evaluatedAt: now, hash: hashOf({ key, cards }) }, simulated);
}

// A stored value is stale when it is missing, or its hash, indexed fields or simulated flag differ.
export function needsRewrite(stored, fresh) {
  if (stored === null || typeof stored !== "object") return true;
  if (stored.hash !== fresh.hash) return true;
  if ((stored.simulated === true) !== (fresh.simulated === true)) return true;
  return ["state", "release", "holdingUpCount"].some((k) => k in fresh && stored[k] !== fresh[k]);
}
