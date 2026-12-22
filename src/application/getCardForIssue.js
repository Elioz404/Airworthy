// The card on any issue: the defect itself, an incoming bug matched to a card,
// or an issue that cards rest on. Computed on read with a fresh asUser world, at the
// instant of each card's project (a simulated clock applies to its own project only).
import { reviewIncoming } from "./onIssueCreated.js";
import { PROPERTY_KEYS, SUPPORT_KINDS } from "../domain/index.js";
import { evaluateCards, syncKnownIssue } from "./evaluation.js";
import { timeFor, timeForCards } from "./projectTime.js";
import { defectView, incomingView, supportView, VIEW_KINDS } from "./viewModels.js";

/** Evaluates one card for a viewer and returns the defect view model. */
export async function viewDefectCard(ports, card) {
  const { userReader, repo } = ports;
  const time = await timeForCards(ports, [card]);
  // The stored reads do not depend on the world: they run beside the Jira read.
  const [{ world, evaluated }, incomingCount, decision] = await Promise.all([
    evaluateCards(userReader, [card], time),
    repo.countMatches(card.id),
    repo.lastDecision(card.id),
  ]);
  const [{ result, simulatedDays }] = evaluated;
  const stored = world.issues[card.defect]?.properties?.[PROPERTY_KEYS.KNOWN_ISSUE] ?? null;
  const rewritten = await syncKnownIssue(ports, evaluated, world, { skipUnreadable: true });
  return defectView({
    card,
    result,
    simulatedDays,
    world,
    incomingCount,
    lastDecider: decision?.actor ?? null,
    recomputed: stored !== null && rewritten.has(card.defect),
  });
}

// The match was made asApp, so the viewer may not be allowed to read the defect (issue security,
// project permissions). Nothing about a defect the viewer cannot read is returned.
async function viewIncoming(ports, match, real) {
  const { userReader, repo } = ports;
  const card = await repo.getCard(match.cardId);
  if (!card) return null;
  const { world, evaluated } = await evaluateCards(userReader, [card], await timeForCards(ports, [card], real));
  const defect = world.issues[card.defect];
  if (!defect || world.unreadable.includes(card.defect)) return null;
  const [{ result, simulatedDays }] = evaluated;
  return incomingView({ card, result, simulatedDays, summary: defect.summary ?? "" });
}

/** Support variant, also used on its own by getHoldingUp. `real` is the real instant. */
export async function viewSupport(ports, key, real) {
  const { userReader, repo } = ports;
  const cards = (await repo.listCardsRestingOn(key)).filter((c) =>
    (c.restsOn ?? []).some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key),
  );
  if (cards.length === 0) return null;
  const time = await timeFor(ports, cards.map((c) => c.projectId), real);
  const { world, evaluated } = await evaluateCards(userReader, cards, time, [key]);
  const visible = evaluated.filter((e) => world.issues[e.card.defect]);
  return supportView({ key, evaluated: visible, world, now: time.real });
}

export function makeGetCardForIssue(ports) {
  return async function getCardForIssue(_input, ctx) {
    const now = ports.clock.now();
    const key = ctx.issueKey;
    const card = await ports.repo.getCardByDefect(key);
    if (card) return viewDefectCard(ports, card);
    const match = await ports.repo.getMatch(key);
    const incoming = match ? await viewIncoming(ports, match, now) : null;
    if (incoming) return incoming;
    const support = await viewSupport(ports, key, now);
    if (support) return support;
    const review = match ? null : await reviewIncoming(ports, key, now);
    return review ?? { kind: VIEW_KINDS.NONE, evaluatedAt: now };
  };
}
