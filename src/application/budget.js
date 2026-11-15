// Time budget for long-running work (triggers, the scheduled job). Work stops a safety margin
// before the Jira HTTP budget ends, so progress can still be saved.
import { LIMITS } from "../domain/index.js";
import { toMs } from "../domain/instant.js";
import { ERROR_CODES } from "./errors.js";

/** @returns {() => boolean} true once the budget is spent */
export function startBudget(clock, budgetMs = LIMITS.TIME_BUDGET_MS - LIMITS.SAFETY_MARGIN_MS) {
  const end = toMs(clock.now()) + budgetMs;
  return () => toMs(clock.now()) >= end;
}

export const isTimeBudgetError = (e) => e?.code === ERROR_CODES.UPSTREAM_UNAVAILABLE && e?.details?.reason === "time-budget";
