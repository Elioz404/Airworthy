// Project page "Known issues by release": one repository query, one batched world,
// one versions read, `evaluate` per card. At most LIMITS.RELEASE_LIST_CARDS cards (newest
// first) are evaluated per load, so the page answers inside the resolver time limit on any
// project; `shown` and `total` tell the page when the list is partial.
import { LIMITS } from "../domain/index.js";
import { evaluateCards } from "./evaluation.js";
import { timeFor } from "./projectTime.js";
import { readMoveLog } from "./moveLog.js";
import { releaseRows } from "./viewModels.js";

const MOVES_SHOWN = 5;
export const newestFirst = (cards) => [...cards].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

export function makeListByRelease(ports) {
  return async function listByRelease(_input, ctx) {
    const [time, all] = await Promise.all([timeFor(ports, [ctx.projectId]), ports.repo.listProjectCards(ctx.projectId)]);
    const { simulatedDays } = time.of(ctx.projectId);
    const cards = newestFirst(all).slice(0, LIMITS.RELEASE_LIST_CARDS);
    const [versions, moveLog, evaluatedSet] = await Promise.all([
      ports.userReader.listProjectVersions(ctx.projectId),
      readMoveLog(ports.repo, ctx.projectId),
      cards.length ? evaluateCards(ports.userReader, cards, time) : { world: { issues: {} }, evaluated: [] },
    ]);
    const visible = evaluatedSet.evaluated.filter((e) => evaluatedSet.world.issues[e.card.defect]);
    const noOwner = new Set(visible.filter((e) => e.card.owner === null).map((e) => e.card.defect));
    return {
      rows: releaseRows(visible, versions),
      moves: moveLog
        .slice(-MOVES_SHOWN)
        .reverse()
        .map((e) => ({ ...e, noOwnerCount: e.keys.filter((k) => noOwner.has(k)).length })),
      shown: visible.length,
      total: all.length - (evaluatedSet.evaluated.length - visible.length),
      evaluatedAt: time.real,
      simulatedDays,
    };
  };
}
