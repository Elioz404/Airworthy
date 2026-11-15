// KVS key layout (ARCHITECTURE 4.3). Every key goes through `safe`, so a value that does not
// fit the storage key alphabet can never reach the store.
import { AppError, ERROR_CODES } from "../../domain/errors.js";

const KEY_RE = /^[A-Za-z0-9:._#-]{1,500}$/;

export function safe(key) {
  if (!KEY_RE.test(key)) throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "storage-key" });
  return key;
}

export const KEYS = Object.freeze({
  card: (id) => safe(`card:${id}`),
  byDefect: (key) => safe(`by-defect:${key}`),
  restsOn: (key) => safe(`rests-on:${key}`),
  byProject: (projectId) => safe(`by-project:${projectId}`),
  projects: () => "projects",
  decision: (cardId, at) => safe(`decision:${cardId}:${at}`),
  decisionPrefix: (cardId) => safe(`decision:${cardId}:`),
  lastDecision: (cardId) => safe(`decision-last:${cardId}`),
  match: (incomingKey) => safe(`match:${incomingKey}`),
  matches: (cardId) => safe(`matches:${cardId}`),
  // Move rows sort by project, then time; the instant is stored as epoch ms to fit the alphabet.
  movePrefix: (projectId) => safe(`move:${projectId}:`),
  move: (projectId, at, issueKey, index) => safe(`move:${projectId}:${Date.parse(at) || 0}:${issueKey}:${index}`),
  pendingReleases: () => "releases-pending",
  recentReleases: (projectId) => safe(`releases-recent:${projectId}`),
  eventPrefix: () => "event:",
  event: (eventId, cardId) => safe(`event:${eventId}:${cardId}`),
  intent: (defectKey) => safe(`intent:${defectKey}`),
  policy: (projectId) => safe(`settings:policy:${projectId}`),
  clockOffset: (projectId) => safe(`settings:clock:${projectId}`),
  example: (projectKey) => safe(`example:${projectKey}`),
  cursor: () => "reconcile:cursor",
  lastPrune: () => "reconcile:pruned-at",
  // Teamwork Graph (layer 2): the connection, the site address used for links, and per card the
  // hash and connection of the last document written, so an unchanged card is never sent again.
  graphConnection: () => "graph:connection",
  graphSite: () => "graph:site",
  graphObject: (cardId) => safe(`graph:object:${cardId}`),
  // Failed deletes still to be sent, the write pause, and each project's choice to publish.
  graphPendingDelete: () => "graph:pending-delete",
  graphPause: () => "graph:pause",
  graphProject: (projectId) => safe(`settings:graph:${projectId}`),
});
