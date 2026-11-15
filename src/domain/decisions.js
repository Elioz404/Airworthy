// Decision buttons (SPEC 9): input -> ordered list of intended writes plus the preview data.
// The same plan drives the confirm step and the writes after it, so they cannot drift apart.
import { ACTIONS, REASON_CODES, STATES } from "./constants.js";
import { compareInstants, parseInstant } from "./instant.js";

export const EFFECTS = Object.freeze({
  SET_FIX_VERSIONS: "setFixVersions",
  ADD_COMMENT: "addComment",
  SAVE_CARD: "saveCard",
  LOG_DECISION: "logDecision",
});
export const COMMENT_KINDS = Object.freeze({ TERMS_CHANGED: "terms-changed", WITHDRAWN: "withdrawn" });
export const DISABLED = Object.freeze({ ALREADY_RELEASED: "already-released" });

const hasReadableReason = (reasons) => reasons.some((r) => r.code !== REASON_CODES.UNREADABLE);

// Decisions are offered on NEEDS_DECISION, and on CHECKING when some reason is readable.
export function canDecide(result) {
  if (result.state === STATES.NEEDS_DECISION) return true;
  return result.state === STATES.CHECKING && hasReadableReason(result.reasons);
}

// The latest fix-moved reason by `at` (ties: the later one in support order).
export function latestFixMoved(reasons) {
  let best = null;
  for (const r of reasons) {
    if (r.code !== REASON_CODES.FIX_MOVED) continue;
    if (best === null || compareInstants(parseInstant(r.at), parseInstant(best.at)) >= 0) best = r;
  }
  return best;
}

// What the decision bar shows. `isReleased(name)` answers from the fresh world snapshot.
export function decisionOptions(result, isReleased) {
  if (!canDecide(result)) return null;
  const moved = latestFixMoved(result.reasons);
  const bringForward = moved
    ? { shown: true, version: moved.from, disabled: isReleased(moved.from) ? DISABLED.ALREADY_RELEASED : null }
    : { shown: false, version: null, disabled: null };
  return { bringForward, keep: true, withdraw: true };
}

const decisionRow = (card, action, actor, now, termsAfter) => ({
  cardId: card.id,
  action,
  actor,
  at: now,
  termsBefore: card.restsOn,
  termsAfter,
});

const PLANNERS = {
  [ACTIONS.BRING_FORWARD]({ card, result, actor, now, isReleased }) {
    const moved = latestFixMoved(result.reasons);
    if (!moved) return { error: "no-fix-moved" };
    if (isReleased(moved.from)) return { error: DISABLED.ALREADY_RELEASED };
    const remove = moved.to === null ? [] : [moved.to];
    return {
      preview: { action: ACTIONS.BRING_FORWARD, key: card.defect, from: moved.from, to: moved.to },
      effects: [
        { type: EFFECTS.SET_FIX_VERSIONS, key: card.defect, remove, add: [moved.from] },
        { type: EFFECTS.LOG_DECISION, row: decisionRow(card, ACTIONS.BRING_FORWARD, actor, now, card.restsOn) },
      ],
    };
  },
  [ACTIONS.KEEP]({ card, actor, now, terms }) {
    const next = { ...card, restsOn: terms, owner: actor, ownerLabel: null };
    return {
      preview: { action: ACTIONS.KEEP, key: card.defect, restsOn: terms, owner: actor },
      effects: [
        { type: EFFECTS.ADD_COMMENT, key: card.defect, message: { kind: COMMENT_KINDS.TERMS_CHANGED, actor, restsOn: terms } },
        { type: EFFECTS.SAVE_CARD, card: next },
        { type: EFFECTS.LOG_DECISION, row: decisionRow(card, ACTIONS.KEEP, actor, now, terms) },
      ],
    };
  },
  [ACTIONS.WITHDRAW]({ card, actor, now }) {
    return {
      preview: { action: ACTIONS.WITHDRAW, key: card.defect },
      effects: [
        { type: EFFECTS.ADD_COMMENT, key: card.defect, message: { kind: COMMENT_KINDS.WITHDRAWN, actor } },
        { type: EFFECTS.SAVE_CARD, card: { ...card, withdrawn: true } },
        { type: EFFECTS.LOG_DECISION, row: decisionRow(card, ACTIONS.WITHDRAW, actor, now, card.restsOn) },
      ],
    };
  },
  [ACTIONS.OWN]({ card, actor, now, terms }) {
    return {
      preview: { action: ACTIONS.OWN, key: card.defect, owner: actor, restsOn: terms },
      effects: [
        { type: EFFECTS.SAVE_CARD, card: { ...card, owner: actor, ownerLabel: null, restsOn: terms } },
        { type: EFFECTS.LOG_DECISION, row: decisionRow(card, ACTIONS.OWN, actor, now, terms) },
      ],
    };
  },
};

/**
 * @param {string} action one of ACTIONS
 * @param {{card, result, actor:string, now:string, terms?:object[], isReleased:(v:string)=>boolean}} input
 * @returns {{preview, effects} | {error: string}} at most two Jira writes per plan (SPEC 9)
 */
export function planDecision(action, input) {
  const planner = PLANNERS[action];
  if (!planner) return { error: "unknown-action" };
  if (action === ACTIONS.OWN) {
    if (input.result.state !== STATES.NO_OWNER) return { error: "not-no-owner" };
  } else if (!canDecide(input.result)) {
    return { error: "no-decision-needed" };
  }
  return planner(input);
}
