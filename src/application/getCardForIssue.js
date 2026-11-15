// The card on any issue (SPEC 2.1-2.3): the defect itself, an incoming bug matched to a card,
// or an issue that cards rest on. Computed on read with a fresh asUser world (SPEC 10.1).
import { PROPERTY_KEYS, SUPPORT_KINDS } from "../domain/index.js";
import { evaluateCards, syncKnownIssue } from "./evaluation.js";
import { defectView, incomingView, supportView, VIEW_KINDS } from "./viewModels.js";

/** Evaluates one card for a viewer and returns the defect view model. */
export async function viewDefectCard(ports, card, now) {
  const { userReader, repo } = ports;
  const { world, evaluated } = await evaluateCards(userReader, [card], now);
  const [{ result }] = evaluated;
  const stored = world.issues[card.defect]?.properties?.[PROPERTY_KEYS.KNOWN_ISSUE] ?? null;
  const rewritten = await syncKnownIssue(ports, evaluated, world, { skipUnreadable: true });
  const [incomingCount, decision] = await Promise.all([repo.countMatches(card.id), repo.lastDecision(card.id)]);
  return defectView({
    card,
    result,
    world,
    incomingCount,
    lastDecider: decision?.actor ?? null,
    recomputed: stored !== null && rewritten.has(card.defect),
  });
}

// The match was made asApp, so the viewer may not be allowed to read the defect (issue security,
// project permissions). Nothing about a defect the viewer cannot read is returned.
async function viewIncoming({ userReader, repo }, match, now) {
  const card = await repo.getCard(match.cardId);
  if (!card) return null;
  const { world, evaluated } = await evaluateCards(userReader, [card], now);
  const defect = world.issues[card.defect];
  if (!defect || world.unreadable.includes(card.defect)) return null;
  return incomingView({ card, result: evaluated[0].result, summary: defect.summary ?? "" });
}

/** Support variant (SPEC 2.2), also used on its own by getHoldingUp. */
export async function viewSupport({ userReader, repo }, key, now) {
  const cards = (await repo.listCardsRestingOn(key)).filter((c) =>
    (c.restsOn ?? []).some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key),
  );
  if (cards.length === 0) return null;
  const { world, evaluated } = await evaluateCards(userReader, cards, now, [key]);
  return supportView({ key, evaluated, world, now });
}

export function makeGetCardForIssue(ports) {
  return async function getCardForIssue(_input, ctx) {
    const now = ports.clock.now();
    const key = ctx.issueKey;
    const card = await ports.repo.getCardByDefect(key);
    if (card) return viewDefectCard(ports, card, now);
    const match = await ports.repo.getMatch(key);
    const incoming = match ? await viewIncoming(ports, match, now) : null;
    if (incoming) return incoming;
    return (await viewSupport(ports, key, now)) ?? { kind: VIEW_KINDS.NONE, evaluatedAt: now };
  };
}
