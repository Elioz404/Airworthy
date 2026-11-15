// Scheduled reconcile (SPEC 10.1, 10.3): finish releases a trigger could not, rewrite stale or
// edited caches, surface past-due states with no human event, repair indexes from cards, and
// once a day prune old idempotency markers and move rows; send again failed graph deletes. Work
// runs in chunks; the time budget is checked before each one and the position {project, card} is
// stored, so a large project is resumed where it stopped instead of starting over on every run.
import { DAY_MS, LIMITS } from "../domain/index.js";
import { msBetween, toMs } from "../domain/instant.js";
import { applyRelease } from "./applyRelease.js";
import { isTimeBudgetError, startBudget } from "./budget.js";
import { refreshCards, withPeers } from "./evaluation.js";
import { retryRemovals } from "./graphSync.js";

const CHUNK = 50;

async function finishPendingReleases(ports, outOfTime) {
  for (const pending of await ports.repo.listPendingReleases()) {
    const result = await applyRelease(ports, pending, outOfTime);
    if (!result.done) {
      await ports.repo.savePendingRelease({ ...pending, offset: result.offset });
      return false;
    }
    await ports.repo.clearPendingRelease(pending);
  }
  return true;
}

async function pruneIfDue({ repo, settings, clock }, projectIds) {
  const now = clock.now();
  const last = await settings.getLastPrune();
  if (last && (msBetween(last, now) ?? Infinity) < LIMITS.PRUNE_INTERVAL_MS) return 0;
  const cutoff = new Date(toMs(now) - LIMITS.EVENT_MARKER_TTL_DAYS * DAY_MS).toISOString();
  let pruned = await repo.pruneEventMarkers(cutoff);
  for (const projectId of projectIds) pruned += await repo.pruneMoves(projectId, LIMITS.MOVE_LOG_SIZE);
  await settings.saveLastPrune(now);
  return pruned;
}

export function makeReconcile(ports) {
  const { repo, settings, clock, logger } = ports;
  return async function reconcile() {
    const outOfTime = startBudget(clock);
    let refreshed = 0;
    const pause = async (cursor) => {
      if (cursor) await settings.saveCursor(cursor);
      logger.info("reconcile.paused", { count: refreshed });
      return { refreshed, done: false };
    };

    if (!(await finishPendingReleases(ports, outOfTime))) return pause(null);

    const projectIds = await repo.listProjectIds();
    const cursor = (await settings.getCursor()) ?? { project: 0, card: 0 };
    for (let i = cursor.project; i < projectIds.length; i++) {
      const start = i === cursor.project ? (cursor.card ?? 0) : 0;
      if (outOfTime()) return pause({ project: i, card: start });
      const cards = await repo.listProjectCards(projectIds[i]);
      const inHand = new Map(cards.map((card) => [card.id, card])); // peers are not read again
      for (let c = start; c < cards.length; c += CHUNK) {
        if (outOfTime()) return pause({ project: i, card: c });
        const part = cards.slice(c, c + CHUNK);
        try {
          await repo.repairIndexes(part);
          const { cards: peers, supportKeys } = await withPeers(repo, part, inHand);
          await refreshCards(ports, peers, supportKeys, clock.now());
          refreshed += part.length;
        } catch (e) {
          if (isTimeBudgetError(e)) return pause({ project: i, card: c });
          // One failing chunk must not block the chunks after it on every run.
          logger.warn("reconcile.chunk.skipped", { code: e.code ?? "INTERNAL" });
        }
      }
    }
    await settings.saveCursor(null);
    // Teamwork Graph deletes that failed earlier (clean up, a replaced card): sent again here.
    if (!outOfTime()) await retryRemovals(ports);
    const pruned = outOfTime() ? 0 : await pruneIfDue(ports, projectIds);
    logger.info("reconcile.done", { count: refreshed, pruned });
    return { refreshed, done: true };
  };
}
