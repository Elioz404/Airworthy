// Issue updated (SPEC 8.1, 10.3): silent-move detection on fix version changes, then
// re-evaluation of every card affected through the reverse index. Triggers only persist and
// propagate; viewers always recompute on read.
import { detectSilentMove, releasedRecently, LIMITS } from "../domain/index.js";
import { msBetween } from "../domain/instant.js";
import { collectAffected, refreshCards } from "./evaluation.js";

const DETECTOR_MARK = "detector";
const covers = (list, wanted) => wanted.every((v) => list.includes(v));

// An app-assisted write ("Bring the fix forward") is not a silent move.
async function isAppAssisted(repo, event) {
  const intent = await repo.getIntent(event.key);
  if (!intent) return false;
  const fresh = (msBetween(intent.at, event.at) ?? Infinity) <= LIMITS.INTENT_WINDOW_MS;
  const same = covers(intent.remove, event.removedFixVersions) && covers(intent.add, event.addedFixVersions);
  if (fresh && same) await repo.clearIntent(event.key);
  return fresh && same;
}

/**
 * Release state of each removed version. A version released in the last 120 s needs no read;
 * otherwise only that version is read by id, and the project's version list is the fallback
 * when the event carried no id.
 */
async function removedVersionStates({ appReader }, event, projectId, recent) {
  const states = {};
  let projectVersions = null;
  for (const name of event.removedFixVersions) {
    const recentlyReleased = releasedRecently(name, event.at, recent);
    let released = recentlyReleased;
    if (!recentlyReleased) {
      const id = event.removedVersionIds?.[name];
      let version = id ? await appReader.getVersion(id) : null;
      if (!version) {
        projectVersions ??= await appReader.listProjectVersions(projectId);
        version = projectVersions.find((v) => v.name === name) ?? null;
      }
      released = version?.released === true;
    }
    states[name] = { released, recentlyReleased };
  }
  return states;
}

async function detectMoves(ports, event) {
  const { appReader, repo, logger } = ports;
  const { issues } = await appReader.readWorld({ issueKeys: [event.key], withChangelog: false });
  const issue = issues[event.key];
  if (!issue) return;
  const projectId = issue.projectId;
  const [recent, existing] = await Promise.all([repo.getRecentReleases(projectId), repo.getCardByDefect(event.key)]);
  const states = await removedVersionStates(ports, event, projectId, recent);
  let openCard = existing && !existing.withdrawn ? existing : null;
  const moves = [];
  for (const removed of event.removedFixVersions) {
    const change = { key: event.key, projectId, isBug: issue.isBug, done: issue.done, removed, actor: event.actor, at: event.at };
    const { createCard, logMove } = detectSilentMove(change, openCard, states[removed]);
    if (createCard) {
      await repo.saveCard(createCard, existing);
      openCard = createCard;
      logger.info("card.detected", { cardId: createCard.id });
    }
    if (logMove) moves.push(logMove);
  }
  await repo.appendMoves(projectId, moves);
}

export function makeOnIssueUpdated(ports) {
  const { repo, clock } = ports;
  return async function onIssueUpdated(event) {
    if (event.selfGenerated) return { refreshed: 0 };
    const now = clock.now();
    const at = event.at ?? now;
    const moved = event.removedFixVersions.length > 0;
    if (moved && (await repo.markEvent(event.eventId, DETECTOR_MARK, now)) && !(await isAppAssisted(repo, { ...event, at }))) {
      await detectMoves(ports, { ...event, at });
    }
    if (!moved && !event.statusChanged && event.addedFixVersions.length === 0) return { refreshed: 0 };

    const { cards, supportKeys } = await collectAffected(repo, [event.key]);
    let unseen = 0;
    for (const card of cards) if (await repo.markEvent(event.eventId, card.id, now)) unseen++;
    if (unseen === 0) return { refreshed: 0 };
    const { evaluated } = await refreshCards(ports, cards, supportKeys, now);
    return { refreshed: evaluated.length };
  };
}
