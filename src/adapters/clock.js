// System clock: the only place the app reads the wall clock.
import { DAY_MS } from "../domain/constants.js";

export const systemClock = Object.freeze({ now: () => new Date().toISOString() });

const shifted = (at, days) => (days > 0 ? new Date(Date.parse(at) + days * DAY_MS).toISOString() : at);

/**
 * The Clock port: `now()` is always the real clock (timestamps, time budgets); `forProject`
 * is the instant evaluation uses for one project, moved forward by that project's simulated
 * days ("Advance clock" in Setup). Read on every call, so a change applies at once.
 * @param {{base?: {now: () => string}, settings: {getClockOffset: (projectId:string) => Promise<number>}}} deps
 */
export function makeProjectClock({ base = systemClock, settings }) {
  return Object.freeze({
    now: () => base.now(),
    async forProject(projectId, at = base.now()) {
      const simulatedDays = projectId ? await settings.getClockOffset(projectId) : 0;
      return { now: shifted(at, simulatedDays), simulatedDays };
    },
  });
}
