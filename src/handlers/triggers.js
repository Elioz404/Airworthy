// Product event triggers. Each validates the key before any lookup and treats the event only as
// "something changed": the use case re-reads Jira asApp.
import { isIssueKey, isProjectId, isVersionName } from "./validation/patterns.js";

async function guarded(logger, name, fn) {
  try {
    return await fn();
  } catch (e) {
    logger.error(`${name}.unprocessed`, { code: e.code ?? "INTERNAL", status: e.status });
    return null;
  }
}

/**
 * @param {() => object} buildUseCases called once per invocation
 * @param {{logger, mappers: {mapIssueCreated, mapIssueUpdated, mapVersionReleased}, now: () => string}} deps
 */
export function makeTriggerHandlers(buildUseCases, { logger, mappers, now }) {
  const { mapIssueCreated, mapIssueUpdated, mapVersionReleased } = mappers;
  return {
    async onIssueCreated(event) {
      const mapped = mapIssueCreated(event);
      if (!isIssueKey(mapped.key)) return null;
      return guarded(logger, "issue-created", () => buildUseCases().onIssueCreated(mapped));
    },
    async onIssueUpdated(event) {
      const mapped = mapIssueUpdated(event, now());
      if (!isIssueKey(mapped.key)) return null;
      return guarded(logger, "issue-updated", () => buildUseCases().onIssueUpdated(mapped));
    },
    async onVersionReleased(event) {
      const mapped = mapVersionReleased(event, now());
      if (!isVersionName(mapped.version) || !isProjectId(mapped.projectId)) return null;
      return guarded(logger, "version-released", () => buildUseCases().onVersionReleased(mapped));
    },
    async reconcile() {
      return guarded(logger, "reconcile", () => buildUseCases().reconcile());
    },
  };
}
