// Resolve across batches. A partial scan cannot prove uniqueness.
import { incomingCandidates, incomingOptions, isClosed, LIMITS, MATCHED_BY, PROPERTY_KEYS } from "../domain/index.js";
import { startBudget } from "./budget.js";
import { evaluateCards } from "./evaluation.js";
import { timeFor } from "./projectTime.js";
import { requireEditable } from "./guards.js";
import { AppError, ERROR_CODES } from "./errors.js";

async function optionsFor(ports, key, reader, automatic = false) {
  const { repo, clock } = ports;
  const outOfTime = startBudget(clock);
  const { issues } = await reader.readWorld({ issueKeys: [key], withChangelog: false });
  if (!issues[key]?.isBug) return [];
  const bug = { ...issues[key], key };
  if (!bug.links?.length && !(bug.components?.length && bug.affectsVersions?.length)) return [];
  const candidates = incomingCandidates(bug, await repo.listProjectCards(bug.projectId));
  if (!candidates.length) return [];
  const time = await timeFor(ports, [bug.projectId], clock.now());
  const open = [];
  for (let i = 0; i < candidates.length; i += LIMITS.TRIGGER_CARD_BATCH) {
    if (outOfTime()) return [];
    const batch = candidates.slice(i, i + LIMITS.TRIGGER_CARD_BATCH);
    const { world, evaluated } = await evaluateCards(reader, batch, time);
    for (const { card, result } of evaluated) {
      const defect = world.issues[card.defect];
      if (!defect || world.unreadable.includes(card.defect)) {
        if (automatic) return [];
        continue;
      }
      if (!isClosed(result.state)) open.push({ card, defectComponents: defect.components, summary: defect.summary });
    }
    // Linked candidates sort first, so a tie can never become unique in a later batch.
    if (automatic && incomingOptions(bug, open).length > 1) return [];
  }
  const byId = new Map(open.map((entry) => [entry.card.id, entry]));
  return incomingOptions(bug, open).map(({ cardId, matchedBy }) => {
    const { card, summary } = byId.get(cardId);
    return { cardId, matchedBy, defect: card.defect, summary: summary ?? "" };
  });
}

async function record(ports, key, option, manual) {
  const { repo, writer, clock, logger } = ports;
  const { cardId, defect, matchedBy } = option;
  if (await repo.getMatch(key)) throw new AppError(ERROR_CODES.CONFLICT);
  if (matchedBy !== MATCHED_BY.LINK) await writer.addLink(key, defect, { asUser: manual });
  await writer.setIssueProperty(key, PROPERTY_KEYS.KNOWN_ISSUE_REF, { cardId, defect });
  await repo.saveMatch({ cardId, incomingKey: key, matchedBy: manual ? "confirmed" : matchedBy, at: clock.now() });
  logger.info("incoming.matched", { cardId, reason: manual ? "confirmed" : matchedBy });
  return cardId;
}

export async function matchIncomingBug(ports, key) {
  const options = await optionsFor(ports, key, ports.appReader, true);
  return options.length === 1 ? record(ports, key, options[0], false) : null;
}

// Never expose an app-only candidate, even its issue key.
export async function reviewIncoming(ports, key, now) {
  const options = await optionsFor(ports, key, ports.userReader);
  if (!options.length) return null;
  return { kind: "review", evaluatedAt: now, options: options.map(({ defect, summary }) => ({ defect, summary })) };
}

export function makeConfirmIncoming(ports) {
  return async ({ defect }, { issueKey: key }) => {
    await requireEditable(ports, key);
    if (await ports.repo.getCardByDefect(key)) throw new AppError(ERROR_CODES.CONFLICT);
    const visible = await optionsFor(ports, key, ports.userReader);
    const choice = visible.find((o) => o.defect === defect);
    if (!choice) throw new AppError(ERROR_CODES.CONFLICT);
    const current = await optionsFor(ports, key, ports.appReader);
    if (!current.some((o) => o.cardId === choice.cardId && o.matchedBy === choice.matchedBy)) {
      throw new AppError(ERROR_CODES.CONFLICT);
    }
    await record(ports, key, choice, true);
    return { defect };
  };
}

export function makeOnIssueCreated(ports) {
  return async function onIssueCreated(event) {
    if (event.selfGenerated) return { matched: null };
    if (await ports.repo.getMatch(event.key)) return { matched: null };
    return { matched: await matchIncomingBug(ports, event.key) };
  };
}
