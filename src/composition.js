// Composition root: the only place that builds Forge-backed adapters and binds use cases to
// them. Built per invocation, so each invocation gets its own Jira time budget.
import { asApp, asUser } from "@forge/api";
import { kvs } from "@forge/kvs";
// https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/
import { graph as teamworkGraph } from "@forge/teamwork-graph";
import { makeUseCases } from "./application/index.js";
import { makeHttp } from "./adapters/jira/http.js";
import { makeJiraReader } from "./adapters/jira/reader.js";
import { makeJiraWriter } from "./adapters/jira/writer.js";
import { makePermissions } from "./adapters/jira/permissions.js";
import { makeExampleGateway } from "./adapters/jira/exampleGateway.js";
import { makeCardRepository } from "./adapters/kvs/cardRepository.js";
import { makeSettings } from "./adapters/kvs/settings.js";
import { makeGraphPublisher } from "./adapters/graph/publisher.js";
import { makeSiteInfo } from "./adapters/jira/siteInfo.js";
import { makeProjectClock, systemClock } from "./adapters/clock.js";
import { makeLogger } from "./adapters/logger.js";
import { mapIssueCreated, mapIssueUpdated, mapVersionReleased } from "./adapters/jira/eventMapper.js";

export const rootLogger = makeLogger({ level: process.env.LOG_LEVEL ?? "info" });
export const systemNow = () => systemClock.now();
export const eventMappers = Object.freeze({ mapIssueCreated, mapIssueUpdated, mapVersionReleased });

/**
 * The Jira readers and writer of one invocation. Both readers keep what they read for the rest
 * of the invocation; every write tells them, so nothing read before a write is served after it.
 */
export function makeJiraPorts({ appHttp, userHttp, logger }) {
  const appReader = makeJiraReader({ http: appHttp, logger });
  const userReader = userHttp ? makeJiraReader({ http: userHttp, logger }) : null;
  const readers = [appReader, userReader].filter(Boolean);
  return { appReader, userReader, writer: makeJiraWriter({ userHttp, appHttp, readers }) };
}

export function buildPorts({ withUser }) {
  const logger = rootLogger;
  const appHttp = makeHttp({ requestJira: (path, init) => asApp().requestJira(path, init) });
  // Triggers and the scheduled job have no viewer: every asUser port is left out for them.
  const userHttp = withUser ? makeHttp({ requestJira: (path, init) => asUser().requestJira(path, init) }) : null;
  const settings = makeSettings({ kvs });
  return {
    logger,
    clock: makeProjectClock({ base: systemClock, settings }),
    ...makeJiraPorts({ appHttp, userHttp, logger }),
    permissions: userHttp ? makePermissions({ http: userHttp }) : null,
    example: userHttp ? makeExampleGateway({ http: userHttp, appHttp }) : null,
    repo: makeCardRepository({ kvs }),
    settings,
    // Teamwork Graph: inert until an admin connects it (graphSync.js).
    graph: makeGraphPublisher({
      client: teamworkGraph,
      kvs,
      siteUrl: () => makeSiteInfo({ http: appHttp }).baseUrl(),
      logger,
      now: () => systemClock.now(),
    }),
  };
}

export const viewerUseCases = () => makeUseCases(buildPorts({ withUser: true }));
export const backgroundUseCases = () => makeUseCases(buildPorts({ withUser: false }));
