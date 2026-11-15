// Forge function entry points (manifest.yml `function` handlers). Wiring only.
import { backgroundUseCases, eventMappers, rootLogger, systemNow, viewerUseCases } from "./composition.js";
import { makeResolverHandler } from "./handlers/resolver.js";
import { makeTriggerHandlers } from "./handlers/triggers.js";

export const handler = makeResolverHandler(viewerUseCases, rootLogger);

const triggers = makeTriggerHandlers(backgroundUseCases, { logger: rootLogger, mappers: eventMappers, now: systemNow });
export const onIssueCreated = triggers.onIssueCreated;
export const onIssueUpdated = triggers.onIssueUpdated;
export const onVersionReleased = triggers.onVersionReleased;
export const reconcile = triggers.reconcile;
