// JiraReader (ARCHITECTURE 4.1). At most 3 calls for one card: issue bulkfetch, changelog
// bulkfetch (only keys that need actor/at), project versions (only for versions not already on
// an issue payload). No JQL is built from stored data. Keys that cannot be read are listed in
// `unreadable`; the engine turns them into CHECKING.
import { route } from "@forge/api";
import { PROPERTY_KEYS } from "../../domain/constants.js";
import { ISSUE_FIELDS, bugTypeIdsOf, doneStatusIdsOf, mapHistories, mapIssue, mapVersions } from "./mappers.js";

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
  // Issue types are read once per invocation; on failure fall back to English names (null).
  let bugTypeIds;
  let doneStatusIds;
  async function getDoneStatusIds() {
    if (doneStatusIds !== undefined) return doneStatusIds;
    try {
      doneStatusIds = doneStatusIdsOf(await http.json(route`/rest/api/3/status`));
    } catch (e) {
      logger.warn("jira.statuses.unreadable", { code: e.code });
      doneStatusIds = null;
    }
    return doneStatusIds;
  }

  async function getBugTypeIds() {
    if (bugTypeIds !== undefined) return bugTypeIds;
    try {
      bugTypeIds = bugTypeIdsOf(await http.json(route`/rest/api/3/issuetype`));
    } catch (e) {
      logger.warn("jira.issuetypes.unreadable", { code: e.code });
      bugTypeIds = null;
    }
    return bugTypeIds;
  }

  async function fetchIssues(keys) {
    const results = await inBatches(chunk(keys, ISSUE_CHUNK), async (part) => {
      try {
        const body = { issueIdsOrKeys: part, fields: ISSUE_FIELDS, properties: [PROPERTY_KEYS.KNOWN_ISSUE, PROPERTY_KEYS.HOLDING_UP] };
        const res = await http.json(route`/rest/api/3/issue/bulkfetch`, { method: "POST", body });
        return res?.issues ?? [];
      } catch (e) {
        logger.warn("jira.issues.unreadable", { count: part.length, code: e.code });
        return [];
      }
    });
    const bugIds = await getBugTypeIds();
    return results.flat().map((raw) => mapIssue(raw, bugIds));
  }

  async function fetchChangelogs(idToKey) {
    const ids = Object.keys(idToKey);
    const byKey = {};
    const failed = new Set();
    if (ids.length === 0) return { byKey, failed };
    const doneIds = await getDoneStatusIds();
    let nextPageToken;
    try {
      for (let page = 0; page < CHANGELOG_PAGE_CAP; page++) {
        const body = { issueIdsOrKeys: ids, fieldIds: ["status", "fixVersions"], maxResults: CHANGELOG_PAGE };
        if (nextPageToken) body.nextPageToken = nextPageToken;
        const res = await http.json(route`/rest/api/3/changelog/bulkfetch`, { method: "POST", body });
        for (const log of res?.issueChangeLogs ?? []) {
          const key = idToKey[String(log.issueId)];
          if (key) (byKey[key] ??= []).push(...mapHistories(log.changeHistories, doneIds));
        }
        nextPageToken = res?.nextPageToken;
        if (!nextPageToken) break;
      }
    } catch (e) {
      logger.warn("jira.changelog.unreadable", { count: ids.length, code: e.code });
      for (const key of Object.values(idToKey)) failed.add(key);
    }
    return { byKey, failed };
  }

  async function listProjectVersions(projectId) {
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

  async function readWorld({ issueKeys, defectKeys = [], versionNames = [], withChangelog = true }) {
    const keys = [...new Set([...issueKeys, ...defectKeys])];
    const world = { issues: {}, versions: {}, unreadable: [] };
    const wanted = new Set(keys);
    const mapped = await fetchIssues(keys);
    const idToKey = {};
    const needChangelog = new Set(defectKeys);
    for (const m of mapped) {
      if (!wanted.has(m.key)) continue; // moved or renamed: not the issue we asked for
      world.issues[m.key] = m.issue;
      for (const v of m.versions) world.versions[v.name] ??= { released: v.released, releaseDate: v.releaseDate };
      if (withChangelog && (!m.issue.done || needChangelog.has(m.key))) idToKey[m.id] = m.key;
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
    for (const projectId of projectIds) {
      try {
        for (const v of await listProjectVersions(projectId)) {
          world.versions[v.name] ??= { released: v.released, releaseDate: v.releaseDate };
        }
      } catch (e) {
        logger.warn("jira.versions.unreadable", { code: e.code });
        world.unreadable.push(...missing.filter((v) => !world.versions[v]));
      }
    }
  }

  /** One version by id; null when it cannot be read. */
  async function getVersion(versionId) {
    try {
      const v = await http.json(route`/rest/api/3/version/${versionId}`);
      return v ? { id: String(v.id), name: v.name, released: v.released === true, releaseDate: v.releaseDate ?? null } : null;
    } catch (e) {
      logger.warn("jira.versions.unreadable", { code: e.code });
      return null;
    }
  }

  return { readWorld, listProjectVersions, getVersion };
}
