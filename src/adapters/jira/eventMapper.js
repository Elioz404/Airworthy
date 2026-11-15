// Forge product events -> domain events. The event is only "something changed on K": use
// cases re-read the issue before acting, so nothing here is trusted beyond the key and items.
import { itemText, normalizeInstant } from "./mappers.js";

const isFixItem = (i) => i?.fieldId === "fixVersions" || i?.field === "Fix Version";
const isStatusItem = (i) => i?.fieldId === "status" || i?.field === "status";
// Component and affects version: the fields the incoming-match rule reads.
const isMatchFieldItem = (i) => ["components", "versions"].includes(i?.fieldId) || ["Component", "Version"].includes(i?.field);

/** avi:jira:updated:issue */
export function mapIssueUpdated(event, fallbackAt) {
  const issue = event?.issue ?? {};
  const fields = issue.fields ?? {};
  const items = Array.isArray(event?.changelog?.items) ? event.changelog.items : [];
  const fixItems = items.filter(isFixItem);
  return {
    eventId: `${issue.id ?? issue.key}:${event?.changelog?.id ?? "na"}`,
    key: issue.key,
    projectId: fields.project?.id ? String(fields.project.id) : null,
    actor: event?.atlassianId ?? null,
    at: normalizeInstant(fields.updated) ?? fallbackAt,
    selfGenerated: event?.selfGenerated === true,
    statusChanged: items.some(isStatusItem),
    matchFieldsChanged: items.some(isMatchFieldItem),
    removedFixVersions: fixItems.map((i) => itemText(i, "fromString")).filter(Boolean),
    // name -> version id, so the detector can read just the removed versions
    removedVersionIds: Object.fromEntries(fixItems.filter((i) => itemText(i, "fromString") && i.from).map((i) => [itemText(i, "fromString"), String(i.from)])),
    addedFixVersions: fixItems.map((i) => itemText(i, "toString")).filter(Boolean),
  };
}

/** avi:jira:created:issue */
export function mapIssueCreated(event) {
  const issue = event?.issue ?? {};
  return {
    key: issue.key,
    selfGenerated: event?.selfGenerated === true,
  };
}

/** avi:jira:released:version */
export function mapVersionReleased(event, fallbackAt) {
  const v = event?.version ?? {};
  return {
    versionId: v.id != null ? String(v.id) : null,
    version: typeof v.name === "string" ? v.name : null,
    projectId: v.projectId != null ? String(v.projectId) : null,
    actor: event?.atlassianId ?? null,
    at: fallbackAt,
  };
}
