// Incoming-match rule on a new bug (SPEC 8.4). asApp: the trigger has no viewer.
// The new bug is read once without its changelog; candidates are narrowed on stored card data
// and evaluated in bounded chunks, best candidates first, so a bulk import of bugs never makes
// one full-project evaluation per bug.
import { incomingCandidates, isClosed, matchIncoming, LIMITS, MATCHED_BY, PROPERTY_KEYS } from "../domain/index.js";
import { startBudget } from "./budget.js";
import { evaluateCards } from "./evaluation.js";

async function firstMatch({ appReader }, bug, candidates, now, outOfTime) {
  for (let i = 0; i < candidates.length; i += LIMITS.TRIGGER_CARD_BATCH) {
    if (outOfTime()) return null;
    const { world, evaluated } = await evaluateCards(appReader, candidates.slice(i, i + LIMITS.TRIGGER_CARD_BATCH), now);
    const open = evaluated
      .filter(({ result }) => !isClosed(result.state))
      .map(({ card }) => ({ card, defectComponents: world.issues[card.defect]?.components ?? [] }));
    const match = matchIncoming(bug, open);
    if (match) return match;
  }
  return null;
}

export function makeOnIssueCreated(ports) {
  const { appReader, repo, writer, clock, logger } = ports;
  return async function onIssueCreated(event) {
    if (!event.isBug || event.selfGenerated) return { matched: null };
    if (await repo.getMatch(event.key)) return { matched: null };
    const outOfTime = startBudget(clock);
    const now = clock.now();
    const { issues } = await appReader.readWorld({ issueKeys: [event.key], withChangelog: false });
    const found = issues[event.key];
    if (!found || !found.isBug) return { matched: null };
    const bug = { key: event.key, ...found };

    const candidates = incomingCandidates(bug, await repo.listProjectCards(found.projectId));
    const match = candidates.length ? await firstMatch(ports, bug, candidates, now, outOfTime) : null;
    if (!match) return { matched: null };

    const card = candidates.find((c) => c.id === match.cardId);
    await repo.saveMatch({ cardId: card.id, incomingKey: event.key, matchedBy: match.matchedBy, at: now });
    await writer.setIssueProperty(event.key, PROPERTY_KEYS.KNOWN_ISSUE_REF, { cardId: card.id, defect: card.defect });
    if (match.matchedBy !== MATCHED_BY.LINK) await writer.addLink(event.key, card.defect);
    logger.info("incoming.matched", { cardId: card.id, reason: match.matchedBy });
    return { matched: card.id };
  };
}
