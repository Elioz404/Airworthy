// Domain public surface: pure rules, no I/O.
export { evaluate, canonicalJson } from "./evaluate.js";
export { parseInstant, compareInstants } from "./instant.js";
export { sha256Hex, hashOf } from "./hash.js";
export { proposeTerms, prefillKeepTerms, earliestUnreleased } from "./terms.js";
export { isBlockedByPolicy } from "./policy.js";
export { incomingCandidates, incomingOptions, matchIncoming } from "./incomingMatch.js";
export { detectSilentMove, autoCardId, releasedRecently } from "./silentMove.js";
export { groupMove } from "./moveLog.js";
export { planDecision, decisionOptions, canDecide, latestFixMoved, EFFECTS, COMMENT_KINDS, DISABLED } from "./decisions.js";
export { toKnownIssueProperty, toHoldingUpProperty, cardsHoldingUp, needsRewrite } from "./cache.js";
export { AppError, ERROR_CODES, isAppError } from "./errors.js";
export * from "./constants.js";
