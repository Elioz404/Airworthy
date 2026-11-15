// Jira REST payloads -> world shape (SPEC 4, 6). Status items are matched by field id, never by
// localized display names; every item other than status and fix version is dropped.
import { BUG_TYPE } from "../../domain/constants.js";

export const ISSUE_FIELDS = Object.freeze([
  "status",
  "fixVersions",
  "issuetype",
  "labels",
  "components",
  "versions",
  "issuelinks",
  "project",
  "summary",
]);

const isDoneStatus = (status) => status?.statusCategory?.key === "done";
const isBugType = (issuetype) => String(issuetype?.name ?? "").toLowerCase() === BUG_TYPE;
const names = (list) => (Array.isArray(list) ? list.map((v) => v?.name).filter((n) => typeof n === "string") : []);

// Jira writes "2026-11-16T10:15:00.000+0000"; the domain reads strict ISO with a zone.
export function normalizeInstant(s) {
  if (typeof s !== "string") return null;
  const d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(".000Z", "Z");
}

function mapLink(link) {
  const other = link?.inwardIssue ?? link?.outwardIssue;
  if (!other?.key) return null;
  return { key: other.key, isBug: isBugType(other.fields?.issuetype), done: isDoneStatus(other.fields?.status) };
}

/** One bulkfetch issue -> {key, id, issue: WorldIssue (changelog empty), versions: [...]} */
export function mapIssue(raw) {
  const f = raw?.fields ?? {};
  const fixVersionObjects = Array.isArray(f.fixVersions) ? f.fixVersions : [];
  return {
    id: String(raw.id),
    key: raw.key,
    issue: {
      done: isDoneStatus(f.status),
      fixVersions: names(fixVersionObjects),
      changelog: [],
      isBug: isBugType(f.issuetype),
      summary: typeof f.summary === "string" ? f.summary : "",
      labels: Array.isArray(f.labels) ? f.labels.filter((l) => typeof l === "string") : [],
      components: names(f.components),
      affectsVersions: names(f.versions),
      links: (Array.isArray(f.issuelinks) ? f.issuelinks : []).map(mapLink).filter(Boolean),
      projectId: f.project?.id ? String(f.project.id) : null,
      properties: raw.properties && typeof raw.properties === "object" ? raw.properties : {},
    },
    versions: fixVersionObjects.map((v) => ({
      name: v.name,
      released: v.released === true,
      releaseDate: v.releaseDate ?? null,
    })),
  };
}

const isStatusItem = (i) => i?.fieldId === "status" || (i?.fieldId === undefined && i?.field === "status");
const isFixItem = (i) => i?.fieldId === "fixVersions" || (i?.fieldId === undefined && i?.field === "Fix Version");

// One history -> changelog entries. The remove/add items of one history merge into fixVersion
// moves: removals and additions paired in item order, unpaired ones get a null side (SPEC 4).
export function mapHistory(history) {
  const actor = history?.author?.accountId ?? null;
  const at = normalizeInstant(history?.created);
  if (at === null) return [];
  const items = Array.isArray(history?.items) ? history.items : [];
  const out = [];
  const removed = [];
  const added = [];
  for (const i of items) {
    if (isStatusItem(i)) out.push({ field: "status", from: i.fromString ?? null, to: i.toString ?? null, actor, at });
    else if (isFixItem(i)) {
      if (i.fromString) removed.push(i.fromString);
      if (i.toString) added.push(i.toString);
    }
  }
  const pairs = Math.max(removed.length, added.length);
  for (let k = 0; k < pairs; k++) {
    out.push({ field: "fixVersion", from: removed[k] ?? null, to: added[k] ?? null, actor, at });
  }
  return out;
}

export const mapHistories = (histories) => (Array.isArray(histories) ? histories.flatMap(mapHistory) : []);

/** Project version list (in Jira order) -> [{id, name, released, releaseDate, order}] */
export const mapVersions = (values, offset = 0) =>
  (Array.isArray(values) ? values : []).map((v, i) => ({
    id: String(v.id),
    name: v.name,
    released: v.released === true,
    releaseDate: v.releaseDate ?? null,
    order: offset + i,
  }));
