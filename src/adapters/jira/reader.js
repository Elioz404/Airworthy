// JiraReader (ARCHITECTURE 4.1). At most 3 calls for one card: issue bulkfetch, changelog
// bulkfetch (only keys that need actor/at), project versions (only for versions not already on
// an issue payload). No JQL is built from stored data. Keys that cannot be read are listed in
// `unreadable`; the engine turns them into CHECKING.
//
// One reader serves one invocation and keeps what it read: an issue, its changelog, a project's
// versions and the issue type / status lookups are each fetched at most once, so the chunks of
// a scheduled job or a release share their supports instead of fetching them again. Writes
// made in the same invocation reach the reader through `forget` and `noteProperty`.
import { route } from "@forge/api";
import { PROPERTY_KEYS } from "../../domain/constants.js";
import { ERROR_CODES } from "../../domain/errors.js";
import { ISSUE_FIELDS, bugTypeIdsOf, doneStatusIdsOf, mapHistories, mapIssue, mapVersions } from "./mappers.js";
import { mustPropagate } from "./http.js";

const ISSUE_CHUNK = 100;
const MAX_IN_FLIGHT = 4;
const CHANGELOG_PAGE = 1000;
const CHANGELOG_PAGE_CAP = 5;
const VERSION_PAGE = 50;
const VERSION_PAGE_CAP = 20;

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function inBatches(items, fn) {
  const out = [];
  for (const group of chunk(items, MAX_IN_FLIGHT)) out.push(...(await Promise.all(group.map(fn))));
  return out;
}

/** @param {{http: ReturnType<import('./http.js').makeHttp>, logger}} deps */
export function makeJiraReader({ http, logger }) {
  // Issue types and statuses are read once per invocation. The promise is kept, so reads that
  // overlap share one request; on failure they fall back to English names (null). A consent or
  // time-budget error is passed on and not kept, so a later read asks again.
  const lookups = new Map();
  const lookup = (name, path, map) => {
    if (!lookups.has(name)) {
      const pending = http.json(path).then(map, (e) => {
        if (mustPropagate(e)) {
          lookups.delete(name);
          throw e;
        }
        logger.warn(`jira.${name}.unreadable`, { code: e.code });
        return null;
      });
      pending.catch(() => {}); // awaited by the read that asked; never an unhandled rejection
      lookups.set(name, pending);
    }
    return lookups.get(name);
  };
  const getBugTypeIds = () => lookup("issuetypes", route`/rest/api/3/issuetype`, bugTypeIdsOf);
  const getDoneStatusIds = () => lookup("statuses", route`/rest/api/3/status`, doneStatusIdsOf);

  const issueMemo = new Map(); // key -> mapped issue, changelog empty
  const changelogMemo = new Map(); // key -> changelog entries
  const versionsMemo = new Map(); // projectId -> pending version list
  const versionMemo = new Map(); // versionId -> version

  async function fetchIssues(keys) {
    if (keys.length === 0) return;
    const bugIdsPending = getBugTypeIds(); // in flight together with the issue chunks
    const results = await inBatches(chunk(keys, ISSUE_CHUNK), async (part) => {
      try {
        const body = { issueIdsOrKeys: part, fields: ISSUE_FIELDS, properties: [PROPERTY_KEYS.KNOWN_ISSUE, PROPERTY_KEYS.HOLDING_UP] };
        const res = await http.json(route`/rest/api/3/issue/bulkfetch`, { method: "POST", body });
        return res?.issues ?? [];
      } catch (e) {
        if (mustPropagate(e)) throw e;
        logger.warn("jira.issues.unreadable", { count: part.length, code: e.code });
        return [];
      }
    });
    const bugIds = await bugIdsPending;
    for (const raw of results.flat()) {
      const m = mapIssue(raw, bugIds);
      issueMemo.set(m.key, m);
    }
  }

  async function fetchChangelogs(idToKey) {
    const ids = Object.keys(idToKey);
    const byKey = {};
    const failed = new Set();
    if (ids.length === 0) return { byKey, failed };
    const doneIdsPending = getDoneStatusIds();
    const logs = [];
    let nextPageToken;
    try {
      for (let page = 0; page < CHANGELOG_PAGE_CAP; page++) {
        const body = { issueIdsOrKeys: ids, fieldIds: ["status", "fixVersions"], maxResults: CHANGELOG_PAGE };
        if (nextPageToken) body.nextPageToken = nextPageToken;
        const res = await http.json(route`/rest/api/3/changelog/bulkfetch`, { method: "POST", body });
        logs.push(...(res?.issueChangeLogs ?? []));
        nextPageToken = res?.nextPageToken;
        if (!nextPageToken) break;
      }
    } catch (e) {
      if (mustPropagate(e)) throw e;
      logger.warn("jira.changelog.unreadable", { count: ids.length, code: e.code });
      for (const key of Object.values(idToKey)) failed.add(key);
      return { byKey, failed };
    }
    const doneIds = await doneIdsPending;
    for (const key of Object.values(idToKey)) byKey[key] = [];
    for (const log of logs) {
      const key = idToKey[String(log.issueId)];
      if (key) byKey[key].push(...mapHistories(log.changeHistories, doneIds));
    }
    for (const [key, entries] of Object.entries(byKey)) changelogMemo.set(key, entries);
    return { byKey, failed };
  }

  async function fetchProjectVersions(projectId) {
    const out = [];
    for (let page = 0, startAt = 0; page < VERSION_PAGE_CAP; page++) {
      const path = route`/rest/api/3/project/${projectId}/version?orderBy=sequence&startAt=${String(startAt)}&maxResults=${String(VERSION_PAGE)}`;
      const res = await http.json(path);
      const values = res?.values ?? [];
      out.push(...mapVersions(values, startAt));
      if (res?.isLast !== false || values.length === 0) break;
      startAt += values.length;
    }
    return out;
  }

  /** The project's versions in Jira order, fetched once per invocation (a failure is not kept). */
  async function listProjectVersions(projectId) {
    if (!versionsMemo.has(projectId)) {
      const pending = fetchProjectVersions(projectId);
      versionsMemo.set(projectId, pending);
      pending.catch(() => versionsMemo.delete(projectId));
    }
    return structuredClone(await versionsMemo.get(projectId));
  }

  async function readWorld({ issueKeys, defectKeys = [], versionNames = [], withChangelog = true }) {
    const keys = [...new Set([...issueKeys, ...defectKeys])];
    const world = { issues: {}, versions: {}, unreadable: [] };
    const toFetch = keys.filter((k) => !issueMemo.has(k));
    // A defect always needs its changelog, so the status lookup can run beside the issue read.
    if (withChangelog && defectKeys.some((k) => !changelogMemo.has(k))) getDoneStatusIds();
    await fetchIssues(toFetch);
    const idToKey = {};
    const needChangelog = new Set(defectKeys);
    for (const key of keys) {
      const m = issueMemo.get(key); // a moved or renamed issue is stored under its new key
      if (!m) continue;
      world.issues[key] = { ...m.issue, changelog: changelogMemo.get(key) ?? [] };
      for (const v of m.versions) world.versions[v.name] ??= { released: v.released, releaseDate: v.releaseDate };
      const needs = withChangelog && (!m.issue.done || needChangelog.has(key));
      if (needs && !changelogMemo.has(key)) idToKey[m.id] = key;
    }
    world.unreadable.push(...keys.filter((k) => !world.issues[k]));

    const { byKey, failed } = await fetchChangelogs(idToKey);
    for (const [key, entries] of Object.entries(byKey)) world.issues[key].changelog = entries;
    for (const key of failed) {
      delete world.issues[key];
      world.unreadable.push(key);
    }

    const missing = versionNames.filter((v) => !world.versions[v]);
    if (missing.length) await addProjectVersions(world, defectKeys, missing);
    return world;
  }

  async function addProjectVersions(world, defectKeys, missing) {
    const projectIds = [...new Set(defectKeys.map((k) => world.issues[k]?.projectId).filter(Boolean))];
    const lists = await Promise.all(
      projectIds.map((projectId) =>
        listProjectVersions(projectId).catch((e) => {
          if (mustPropagate(e)) throw e;
          logger.warn("jira.versions.unreadable", { code: e.code });
          return null;
        }),
      ),
    );
    for (const list of lists) {
      for (const v of list ?? []) world.versions[v.name] ??= { released: v.released, releaseDate: v.releaseDate };
    }
    if (lists.includes(null)) world.unreadable.push(...missing.filter((v) => !world.versions[v]));
  }

  /** One version by id; null when it cannot be read. */
  async function getVersion(versionId) {
    if (versionMemo.has(versionId)) return { ...versionMemo.get(versionId) };
    try {
      const v = await http.json(route`/rest/api/3/version/${versionId}`);
      if (!v) return null;
      const version = { id: String(v.id), name: v.name, released: v.released === true, releaseDate: v.releaseDate ?? null };
      versionMemo.set(versionId, version);
      return { ...version };
    } catch (e) {
      if (mustPropagate(e)) throw e;
      logger.warn("jira.versions.unreadable", { code: e.code });
      return null;
    }
  }

  // Get project: GET /rest/api/3/project/{projectIdOrKey}, already used asApp by the example
  // gateway under read:jira-work.
  // https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-projects/#api-rest-api-3-project-projectidorkey-get
  const NOT_VISIBLE = new Set([ERROR_CODES.FORBIDDEN, ERROR_CODES.NOT_FOUND, ERROR_CODES.INVALID_INPUT]);
  /** {id, key} of a project this identity can see; null when it does not exist or is hidden. */
  async function findProject(projectKey) {
    try {
      const p = await http.json(route`/rest/api/3/project/${projectKey}`);
      return p?.id != null && typeof p.key === "string" ? { id: String(p.id), key: p.key } : null;
    } catch (e) {
      if (mustPropagate(e) || !NOT_VISIBLE.has(e.code)) throw e;
      return null;
    }
  }

  /** Drops what was read for these issues: the next read fetches them again. */
  function forget(keys) {
    for (const key of keys) {
      issueMemo.delete(key);
      changelogMemo.delete(key);
    }
  }

  /** An entity property written in this invocation: later reads see it without a fetch. */
  function noteProperty(key, propertyKey, value) {
    const m = issueMemo.get(key);
    if (!m) return;
    const properties = { ...m.issue.properties, [propertyKey]: structuredClone(value) };
    issueMemo.set(key, { ...m, issue: { ...m.issue, properties } });
  }

  return { readWorld, listProjectVersions, getVersion, findProject, forget, noteProperty };
}
