// Version released (SPEC 8.3): partial closure by re-evaluation, "also in V" on open cards whose
// defect is not done, and the release window used by move grouping (SPEC 8.2). A project too
// large for one trigger is finished by the scheduled reconcile from the stored offset.
import { LIMITS } from "../domain/index.js";
import { applyRelease } from "./applyRelease.js";
import { startBudget } from "./budget.js";

export function makeOnVersionReleased(ports) {
  const { repo, clock, logger } = ports;
  return async function onVersionReleased(event) {
    if (!event.version || !event.projectId) return { updated: 0, done: true };
    const outOfTime = startBudget(clock);
    const at = event.at ?? clock.now();
    const recent = await repo.getRecentReleases(event.projectId);
    if (!recent.some((r) => r.version === event.version)) {
      await repo.saveRecentReleases(event.projectId, [...recent, { version: event.version, at }].slice(-LIMITS.RECENT_RELEASES));
    }
    const release = { projectId: event.projectId, version: event.version, at };
    const result = await applyRelease(ports, release, outOfTime);
    if (!result.done) {
      await repo.savePendingRelease({ ...release, offset: result.offset });
      logger.info("release.deferred", { count: result.updated, offset: result.offset });
    }
    logger.info("release.applied", { count: result.updated });
    return { updated: result.updated, done: result.done };
  };
}
