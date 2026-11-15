// Executes a decision plan in order. Jira writes come first in every plan, so a failed Jira
// write leaves the card unchanged; it is reported as PENDING_WRITE and never retried blindly.
import { EFFECTS } from "../domain/index.js";
import { commentParts } from "../domain/text/actionLines.js";
import { AppError, ERROR_CODES } from "./errors.js";

async function jiraWrite(logger, cardId, fn) {
  try {
    await fn();
  } catch (e) {
    logger.warn("decision.write.pending", { cardId, code: e.code });
    throw new AppError(ERROR_CODES.PENDING_WRITE, { upstream: e.code ?? null });
  }
}

/** @returns {Promise<object>} the card as it stands after the plan */
export async function executeEffects({ writer, repo, logger, clock }, card, effects) {
  let current = card;
  for (const e of effects) {
    switch (e.type) {
      case EFFECTS.SET_FIX_VERSIONS:
        // Marks the change as app-assisted so the detector does not log it as a silent move.
        await repo.setIntent(e.key, { field: "fixVersion", add: e.add, remove: e.remove, at: clock.now() });
        await jiraWrite(logger, card.id, () => writer.setFixVersions(e.key, { remove: e.remove, add: e.add }));
        break;
      case EFFECTS.ADD_COMMENT:
        await jiraWrite(logger, card.id, () => writer.addComment(e.key, commentParts(e.message)));
        break;
      case EFFECTS.SAVE_CARD:
        await repo.saveCard(e.card, current);
        current = e.card;
        break;
      case EFFECTS.LOG_DECISION:
        await repo.logDecision(e.row);
        break;
      default:
        throw new AppError(ERROR_CODES.INTERNAL, { reason: "unknown-effect" });
    }
  }
  return current;
}
