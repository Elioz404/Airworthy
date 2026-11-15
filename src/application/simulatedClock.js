// "Advance clock" for the past-due example (SPEC 11): a per-project number of simulated days,
// changed from the Setup tab by someone with Administer project on that project. Evaluation
// reads it through the Clock port only; timestamps keep the real clock. After a change the
// newest cards of the project are refreshed asApp, so the JQL properties follow at once
// (carrying `simulated: true` while days are added); the scheduled reconcile does the rest.
import { LIMITS, SIMULATED_CLOCK } from "../domain/index.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { refreshCards, withPeers } from "./evaluation.js";

export const CLOCK_REASONS = Object.freeze({ LIMIT: "simulated-limit" });

const newestFirst = (cards) => [...cards].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

export const clockView = (simulatedDays) => ({
  simulatedDays,
  steps: [...SIMULATED_CLOCK.STEPS_DAYS],
  maxDays: SIMULATED_CLOCK.MAX_DAYS,
});

async function refreshProject(ports, projectId) {
  const cards = newestFirst((await ports.repo.listProjectCards(projectId)).filter((c) => !c.withdrawn)).slice(
    0,
    LIMITS.TRIGGER_CARD_BATCH,
  );
  try {
    const { cards: peers, supportKeys } = await withPeers(ports.repo, cards);
    await refreshCards(ports, peers, supportKeys, ports.clock.now());
  } catch (e) {
    // The new days are stored either way; reads and the scheduled reconcile catch up.
    if (e?.name === "NEEDS_AUTHENTICATION_ERR" || e?.code === "NEEDS_AUTHENTICATION_ERR") throw e;
    ports.logger.warn("clock.refresh.skipped", { code: e?.code ?? "INTERNAL" });
  }
}

/** input: {advanceDays: one of SIMULATED_CLOCK.STEPS_DAYS} or {reset: true} */
export function makeAdvanceClock(ports) {
  return async function advanceClock(input, ctx) {
    if (!(await ports.permissions.canAdministerProject(ctx.projectId))) throw new AppError(ERROR_CODES.FORBIDDEN);
    const current = await ports.settings.getClockOffset(ctx.projectId);
    const next = input.reset ? 0 : current + input.advanceDays;
    if (next > SIMULATED_CLOCK.MAX_DAYS) throw new AppError(ERROR_CODES.CONFLICT, { reason: CLOCK_REASONS.LIMIT });
    if (next !== current) {
      await ports.settings.saveClockOffset(ctx.projectId, next);
      ports.logger.info("clock.changed", { count: next });
      await refreshProject(ports, ctx.projectId);
    }
    return { clock: clockView(next) };
  };
}
