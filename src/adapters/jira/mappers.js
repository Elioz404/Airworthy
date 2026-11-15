// Jira REST payloads -> world shape. Status items are matched by field id, never by
// localized display names; every item other than status and fix version is dropped.
import { BUG_TYPE, DONE_STATUS_NAME } from "../../domain/constants.js";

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
  // Issue security level ("Work item security" in the UI). Only whether one is set is kept: a
  // card on such an issue, or resting on one, is never written to the Teamwork Graph.
  // https://support.atlassian.com/jira-cloud-administration/docs/configure-issue-security-schemes/
  // https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-security-level/
  // Read as the system field "security", null when no level is set (the REST field list; not yet
  // seen with a level set on a live site).
  "security",
]);

const isDoneStatus = (status) => status?.statusCategory?.key === "done";
// A bug is told apart by its issue type id. `bugTypeIds` holds the ids whose untranslatedName is
// "Bug" (sites in other languages call it "Error", "Fehler"...). Without that set, only an
// English display name counts.
const isBugType = (issuetype, bugTypeIds) =>
  bugTypeIds instanceof Set && issuetype?.id != null
    ? bugTypeIds.has(String(issuetype.id))
    : String(issuetype?.name ?? "").toLowerCase() === BUG_TYPE;

/** GET /rest/api/3/issuetype payload -> ids of every bug type (global and project-scoped). */
export const bugTypeIdsOf = (types) =>
  new Set((Array.isArray(types) ? types : []).filter((t) => String(t?.untranslatedName ?? t?.name ?? "").toLowerCase() === BUG_TYPE).map((t) => String(t.id)));
const names = (list) => (Array.isArray(list) ? list.map((v) => v?.name).filter((n) => typeof n === "string") : []);

// Jira writes "2026-11-16T10:15:00.000+0000" in most payloads, but the changelog bulkfetch sends
// epoch milliseconds. The domain reads strict ISO with a zone.
export function normalizeInstant(s) {
  let d;
  if (typeof s === "number" && Number.isFinite(s)) d = new Date(s);
  else if (typeof s === "string") d = new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  else return null;
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(".000Z", "Z");
}

/**
 * Own string property of a changelog item, or null. A missing `toString` must never fall through
 * to Object.prototype.toString (Jira omits the empty side of an item).
 */
export const itemText = (item, name) =>
  item != null && Object.prototype.hasOwnProperty.call(item, name) && typeof item[name] === "string" ? item[name] : null;

function mapLink(link, bugTypeIds) {
  const other = link?.inwardIssue ?? link?.outwardIssue;
  if (!other?.key) return null;
  return { key: other.key, isBug: isBugType(other.fields?.issuetype, bugTypeIds), done: isDoneStatus(other.fields?.status) };
}

/** One bulkfetch issue -> {key, id, issue: WorldIssue (changelog empty), versions: [...]} */
export function mapIssue(raw, bugTypeIds) {
  const f = raw?.fields ?? {};
  const fixVersionObjects = Array.isArray(f.fixVersions) ? f.fixVersions : [];
  return {
    id: String(raw.id),
    key: raw.key,
    issue: {
      done: isDoneStatus(f.status),
      fixVersions: names(fixVersionObjects),
      changelog: [],
      isBug: isBugType(f.issuetype, bugTypeIds),
      summary: typeof f.summary === "string" ? f.summary : "",
      labels: Array.isArray(f.labels) ? f.labels.filter((l) => typeof l === "string") : [],
      components: names(f.components),
      affectsVersions: names(f.versions),
      links: (Array.isArray(f.issuelinks) ? f.issuelinks : []).map((l) => mapLink(l, bugTypeIds)).filter(Boolean),
      projectId: f.project?.id ? String(f.project.id) : null,
      secured: f.security != null,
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

/** GET /rest/api/3/status payload -> ids of every status in the done category. */
export const doneStatusIdsOf = (statuses) =>
  new Set((Array.isArray(statuses) ? statuses : []).filter((s) => s?.statusCategory?.key === "done").map((s) => String(s.id)));

// Status names are localized ("Finalizada", "Erledigt"...), so a status change is normalized by
// its id: any done-category status becomes the domain's DONE_STATUS_NAME, and a non-done status
// can never be mistaken for it. Without the id set, the display name is kept as is.
function statusLabel(id, name, doneIds) {
  if (!(doneIds instanceof Set) || id == null) return name ?? null;
  if (doneIds.has(String(id))) return DONE_STATUS_NAME;
  return name === DONE_STATUS_NAME ? `${name} (open)` : (name ?? null);
}

// One history -> changelog entries. The remove/add items of one history merge into fixVersion
// moves: removals and additions paired in item order, unpaired ones get a null side.
export function mapHistory(history, doneStatusIds) {
  const actor = history?.author?.accountId ?? null;
  const at = normalizeInstant(history?.created);
  if (at === null) return [];
  const items = Array.isArray(history?.items) ? history.items : [];
  const out = [];
  const removed = [];
  const added = [];
  for (const i of items) {
    if (isStatusItem(i)) out.push({ field: "status", from: statusLabel(i.from, itemText(i, "fromString"), doneStatusIds), to: statusLabel(i.to, itemText(i, "toString"), doneStatusIds), actor, at });
    else if (isFixItem(i)) {
      const from = itemText(i, "fromString");
      const to = itemText(i, "toString");
      if (from) removed.push(from);
      if (to) added.push(to);
    }
  }
  const pairs = Math.max(removed.length, added.length);
  for (let k = 0; k < pairs; k++) {
    out.push({ field: "fixVersion", from: removed[k] ?? null, to: added[k] ?? null, actor, at });
  }
  return out;
}

export const mapHistories = (histories, doneStatusIds) =>
  Array.isArray(histories) ? histories.flatMap((h) => mapHistory(h, doneStatusIds)) : [];

/** Project version list (in Jira order) -> [{id, name, released, releaseDate, order}] */
export const mapVersions = (values, offset = 0) =>
  (Array.isArray(values) ? values : []).map((v, i) => ({
    id: String(v.id),
    name: v.name,
    released: v.released === true,
    releaseDate: v.releaseDate ?? null,
    order: offset + i,
  }));
