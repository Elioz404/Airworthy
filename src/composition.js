// Composition root: the only place that builds Forge-backed adapters and binds use cases to
// them. Built per invocation, so each invocation gets its own Jira time budget.
import { asApp, asUser } from "@forge/api";
import { kvs } from "@forge/kvs";
import { makeUseCases } from "./application/index.js";
import { makeHttp } from "./adapters/jira/http.js";
import { makeJiraReader } from "./adapters/jira/reader.js";
import { makeJiraWriter } from "./adapters/jira/writer.js";
import { makePermissions } from "./adapters/jira/permissions.js";
import { makeExampleGateway } from "./adapters/jira/exampleGateway.js";
import { makeCardRepository } from "./adapters/kvs/cardRepository.js";
import { makeSettings } from "./adapters/kvs/settings.js";
import { systemClock } from "./adapters/clock.js";
import { makeLogger } from "./adapters/logger.js";
import { mapIssueCreated, mapIssueUpdated, mapVersionReleased } from "./adapters/jira/eventMapper.js";

export const rootLogger = makeLogger({ level: process.env.LOG_LEVEL ?? "info" });
export const systemNow = () => systemClock.now();
export const eventMappers = Object.freeze({ mapIssueCreated, mapIssueUpdated, mapVersionReleased });

export function buildPorts({ withUser }) {
  const logger = rootLogger;
  const appHttp = makeHttp({ requestJira: (path, init) => asApp().requestJira(path, init) });
  // Triggers and the scheduled job have no viewer: every asUser port is left out for them.
  const userHttp = withUser ? makeHttp({ requestJira: (path, init) => asUser().requestJira(path, init) }) : null;
  return {
    logger,
    clock: systemClock,
    appReader: makeJiraReader({ http: appHttp, logger }),
    userReader: userHttp ? makeJiraReader({ http: userHttp, logger }) : null,
    writer: makeJiraWriter({ userHttp, appHttp }),
    permissions: userHttp ? makePermissions({ http: userHttp }) : null,
    example: userHttp ? makeExampleGateway({ http: userHttp, appHttp }) : null,
    repo: makeCardRepository({ kvs }),
    settings: makeSettings({ kvs }),
  };
}

export const viewerUseCases = () => makeUseCases(buildPorts({ withUser: true }));
export const backgroundUseCases = () => makeUseCases(buildPorts({ withUser: false }));
