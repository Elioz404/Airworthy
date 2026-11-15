// Silent-move detector (SPEC 8.1).
import { LIMITS, ORIGINS } from "./constants.js";
import { msBetween } from "./instant.js";

export const autoCardId = (defectKey) => `auto-${defectKey}`;

// A version counts as "unreleased at the time of the event" when it is unreleased, or was
// released within the previous 120 s (the release dialog moving unresolved work).
export function releasedRecently(version, at, recentReleases) {
  return recentReleases.some((r) => r.version === version && withinWindow(r.at, at));
}

// True when `at` is at most 120 s after `from` (SPEC 8.2 window).
export function withinWindow(from, at) {
  const d = msBetween(from, at);
  return d !== null && d >= 0 && d <= LIMITS.GROUP_WINDOW_MS;
}

/**
 * @param {{key:string, projectId:string, isBug:boolean, done:boolean, removed:string,
 *          actor:string|null, at:string}} change one removed fix version on one issue
 * @param {object|null} openCard the defect's open card, if any
 * @param {{released:boolean, recentlyReleased:boolean}} versionState of `change.removed`
 * @returns {{createCard: object|null, logMove: object|null}}
 */
export function detectSilentMove(change, openCard, versionState) {
  const qualifies =
    change.isBug && !change.done && (versionState.released !== true || versionState.recentlyReleased === true);
  if (!qualifies) return { createCard: null, logMove: null };
  const logMove = { actor: change.actor, version: change.removed, at: change.at, key: change.key };
  if (openCard) return { createCard: null, logMove };
  return {
    createCard: {
      id: autoCardId(change.key),
      defect: change.key,
      projectId: change.projectId,
      owner: null,
      origin: ORIGINS.SILENT_MOVE,
      withdrawn: false,
      releases: [change.removed],
      restsOn: [],
      customerNote: "",
      alsoIn: [],
      createdAt: change.at,
    },
    logMove,
  };
}
