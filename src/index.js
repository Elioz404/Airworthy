// Forge function entry points (manifest.yml `function` handlers). Wiring only.
import { backgroundUseCases, eventMappers, rootLogger, systemNow, viewerUseCases } from "./composition.js";
import { makeResolverHandler } from "./handlers/resolver.js";
import { makeTriggerHandlers } from "./handlers/triggers.js";
import { makeRovoActions } from "./handlers/rovo.js";
import { makeGraphHandlers } from "./handlers/graph.js";

export const handler = makeResolverHandler(viewerUseCases, rootLogger);

const triggers = makeTriggerHandlers(backgroundUseCases, { logger: rootLogger, mappers: eventMappers, now: systemNow });
export const onIssueCreated = triggers.onIssueCreated;
export const onIssueUpdated = triggers.onIssueUpdated;
export const onVersionReleased = triggers.onVersionReleased;
export const reconcile = triggers.reconcile;

// Rovo agent actions (read only, asUser).
const rovo = makeRovoActions(viewerUseCases, rootLogger);
export const getKnownIssues = rovo.getKnownIssues;
export const beforeYouTouch = rovo.beforeYouTouch;

// Teamwork Graph connector (layer 2): the connection an admin makes in Connected apps.
export const onGraphConnectionChange = makeGraphHandlers(backgroundUseCases, rootLogger).onConnectionChange;
