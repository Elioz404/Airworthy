// The move log (SPEC 8.2) is grouped when it is read. The store keeps one row per move, so
// concurrent events (a release moving many issues at once) never overwrite each other.
import { groupMove } from "../domain/index.js";

/** Grouped entries, newest last. */
export async function readMoveLog(repo, projectId) {
  const [moves, recent] = await Promise.all([repo.listMoves(projectId), repo.getRecentReleases(projectId)]);
  return moves.reduce((log, move) => groupMove(log, move, recent), []);
}
