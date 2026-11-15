// "Also in V" on release (SPEC 8.3): every open card whose defect is not done gains the released
// version. Runs in bounded chunks with one world read per chunk; the trigger stops inside its
// time budget and leaves the offset for the scheduled reconcile. Re-running is safe: a card that
// already lists the version is left alone.
import { isClosed, LIMITS } from "../domain/index.js";
import { msBetween } from "../domain/instant.js";
import { isTimeBudgetError } from "./budget.js";
import { refreshCards, withPeers } from "./evaluation.js";

/** @param {{projectId:string, version:string, at:string}} release */
export const growsWith = (release) => (card, result, world) => {
  const defect = world.issues[card.defect];
  if (card.projectId !== release.projectId || card.withdrawn || isClosed(result.state)) return null;
  if (!defect || defect.done || (card.releases ?? []).includes(release.version)) return null;
  if ((msBetween(card.createdAt, release.at) ?? 0) < 0) return null; // created after the release
  return {
    ...card,
    releases: [...(card.releases ?? []), release.version],
    alsoIn: [...(card.alsoIn ?? []), release.version],
  };
};

/**
 * @param {{projectId:string, version:string, at:string, offset?:number}} release
 * @param {() => boolean} outOfTime
 * @returns {Promise<{updated:number, done:boolean, offset:number}>}
 */
export async function applyRelease(ports, release, outOfTime) {
  const now = ports.clock.now();
  const all = await ports.repo.listProjectCards(release.projectId);
  // Every card of the project in its current form: peers grown in an earlier chunk are taken
  // from here, neither read again nor grown twice.
  const current = new Map(all.map((c) => [c.id, c]));
  const cards = all.filter((c) => !c.withdrawn);
  let updated = 0;
  for (let offset = release.offset ?? 0; offset < cards.length; offset += LIMITS.TRIGGER_CARD_BATCH) {
    if (outOfTime()) return { updated, done: false, offset };
    const part = cards.slice(offset, offset + LIMITS.TRIGGER_CARD_BATCH).map((c) => current.get(c.id));
    try {
      const { cards: peers, supportKeys } = await withPeers(ports.repo, part, current);
      const refreshed = await refreshCards(ports, peers, supportKeys, now, { update: growsWith(release) });
      for (const { card } of refreshed.evaluated) current.set(card.id, card);
      updated += refreshed.updated;
    } catch (e) {
      if (isTimeBudgetError(e)) return { updated, done: false, offset };
      throw e;
    }
  }
  return { updated, done: true, offset: cards.length };
}
