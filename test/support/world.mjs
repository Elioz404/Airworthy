// Builders for the "Planner Web" world used across application tests (design notes).
import { makeUseCases } from "../../src/application/index.js";
import { makeCardRepository } from "../../src/adapters/kvs/cardRepository.js";
import { makeSettings } from "../../src/adapters/kvs/settings.js";
import { makeProjectClock } from "../../src/adapters/clock.js";
import { makeMemoryKvs } from "./fakes/memoryKvs.mjs";
import { makeFakeJira, manualClock, silentLogger } from "./fakes/fakeJira.mjs";

export const PROJECT = "10001";
export const NOW = "2026-11-14T14:00:00Z";
export const DUE = "2026-12-05T17:00:00Z";

const issue = (over) => ({
  done: false,
  fixVersions: [],
  changelog: [],
  isBug: true,
  summary: "",
  labels: [],
  components: [],
  affectsVersions: [],
  links: [],
  projectId: PROJECT,
  properties: {},
  ...over,
});

export function plannerIssues() {
  return {
    "PLN-7": issue({ done: true, isBug: false, summary: "Sync retry job deduplicates and re-sends failed deliveries" }),
    "PLN-118": issue({ done: true, fixVersions: ["4.3"], components: ["Recurring events"], affectsVersions: ["4.1"], summary: "Recurring meeting exceptions lost after re-sync" }),
    "PLN-212": issue({
      done: true,
      fixVersions: ["4.3"],
      components: ["Google sync"],
      affectsVersions: ["4.2"],
      summary: "Google sync duplicates events after token refresh",
      links: [{ key: "PLN-7", isBug: false, done: true }],
    }),
    "PLN-215": issue({ fixVersions: ["4.3"], components: ["Outlook sync"], affectsVersions: ["4.2"], summary: "Outlook invites re-sent after sync retry" }),
    "PLN-240": issue({ fixVersions: ["4.4"], components: ["Notifications"], summary: "Reminder sent twice for all-day events" }),
  };
}

export const plannerVersions = () => ({
  "4.1": { released: true, releaseDate: "2026-11-14" },
  "4.2": { released: true, releaseDate: "2026-11-14" },
  "4.3": { released: false, releaseDate: null },
  "4.4": { released: false, releaseDate: null },
});

export const projectVersionList = (versions = plannerVersions()) =>
  Object.entries(versions).map(([name, v], order) => ({ id: String(100 + order), name, ...v, order }));

export const terms = (doneKey = "PLN-7") => [
  { kind: "done", key: doneKey },
  { kind: "fixIn", version: "4.3" },
  { kind: "due", at: DUE },
];

export const card = (defect, over = {}) => ({
  id: `c-${defect}`,
  defect,
  projectId: PROJECT,
  owner: "acc-ana",
  ownerLabel: null,
  origin: "explicit",
  withdrawn: false,
  releases: ["4.2"],
  alsoIn: [],
  restsOn: terms(),
  customerNote: "",
  createdAt: NOW,
  ...over,
});

/**
 * Use cases wired to fakes: memory KVS behind the real repository, fake Jira, a manual clock
 * behind the real per-project clock (simulated days come from the real settings adapter).
 */
export async function setup({ cards = [], issues = plannerIssues(), versions = plannerVersions(), hidden = [] } = {}) {
  const jira = makeFakeJira({ issues, versions, projectVersions: { [PROJECT]: projectVersionList(versions) }, projects: { PLN: PROJECT } });
  const kvs = makeMemoryKvs();
  const repo = makeCardRepository({ kvs });
  const settings = makeSettings({ kvs });
  const manual = manualClock(NOW);
  const clock = { ...makeProjectClock({ base: manual, settings }), set: manual.set };
  const logger = silentLogger();
  for (const c of cards) await repo.saveCard(c, null);
  const ports = {
    userReader: jira.reader({ hidden }),
    appReader: jira.reader(),
    writer: jira.writer,
    permissions: jira.permissions,
    repo,
    settings,
    clock,
    logger,
    example: null,
  };
  return { jira, kvs, repo, settings, clock, logger, ports, uc: makeUseCases(ports) };
}

export const ctxFor = (issueKey, accountId = "acc-you") => ({ accountId, issueKey, projectId: PROJECT, timezone: "UTC" });
export const projectCtx = (accountId = "acc-you") => ({ accountId, projectId: PROJECT, timezone: "UTC" });
export const names = (id) => ({ "acc-ana": "Ana R", "acc-you": "You", "acc-sam": "Sam" })[id] ?? id;
