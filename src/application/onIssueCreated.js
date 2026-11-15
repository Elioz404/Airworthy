// Incoming-match rule on a new bug (design notes). asApp: the trigger has no viewer.
// The new bug is read once without its changelog; candidates are narrowed on stored card data
// and evaluated in bounded chunks, best candidates first, so a bulk import of bugs never makes
// one full-project evaluation per bug.
import { incomingCandidates, isClosed, matchIncoming, LIMITS, MATCHED_BY, PROPERTY_KEYS } from "../domain/index.js";
import { startBudget } from "./budget.js";
import { evaluateCards } from "./evaluation.js";
import { timeFor } from "./projectTime.js";

async function firstMatch(ports, bug, candidates, now, outOfTime) {
  // Candidates are cards of the bug's project: one project instant for all of them.
  const time = await timeFor(ports, [bug.projectId], now);
  for (let i = 0; i < candidates.length; i += LIMITS.TRIGGER_CARD_BATCH) {
    if (outOfTime()) return null;
    const { world, evaluated } = await evaluateCards(ports.appReader, candidates.slice(i, i + LIMITS.TRIGGER_CARD_BATCH), time);
    const open = evaluated
      .filter(({ result }) => !isClosed(result.state))
      .map(({ card }) => ({ card, defectComponents: world.issues[card.defect]?.components ?? [] }));
    const match = matchIncoming(bug, open);
    if (match) return match;
  }
  return null;
}

/**
 * Matches the bug `key` to the first open card it belongs to and links it (property, and a link
 * unless the match came from one). Shared by the create trigger and by the first update that
 * gives a bug the component or affects version it was created without.
 * @returns {Promise<string|null>} the matched card id
 */
export async function matchIncomingBug(ports, key) {
  const { appReader, repo, writer, clock, logger } = ports;
  const outOfTime = startBudget(clock);
  const now = clock.now();
  const { issues } = await appReader.readWorld({ issueKeys: [key], withChangelog: false });
  const found = issues[key];
  if (!found || !found.isBug) return null;
  const bug = { key, ...found };

  const candidates = incomingCandidates(bug, await repo.listProjectCards(found.projectId));
  const match = candidates.length ? await firstMatch(ports, bug, candidates, now, outOfTime) : null;
  if (!match) return null;

  const card = candidates.find((c) => c.id === match.cardId);
  await repo.saveMatch({ cardId: card.id, incomingKey: key, matchedBy: match.matchedBy, at: now });
  await writer.setIssueProperty(key, PROPERTY_KEYS.KNOWN_ISSUE_REF, { cardId: card.id, defect: card.defect });
  if (match.matchedBy !== MATCHED_BY.LINK) await writer.addLink(key, card.defect);
  logger.info("incoming.matched", { cardId: card.id, reason: match.matchedBy });
  return card.id;
}

export function makeOnIssueCreated(ports) {
  return async function onIssueCreated(event) {
    if (event.selfGenerated) return { matched: null };
    if (await ports.repo.getMatch(event.key)) return { matched: null };
    return { matched: await matchIncomingBug(ports, event.key) };
  };
}
