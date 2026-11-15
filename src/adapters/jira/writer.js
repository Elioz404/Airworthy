// JiraWriter (ARCHITECTURE 4.2). Writes a person could make themselves run asUser (Jira checks
// Edit issues / Add comments); cache writes and the incoming link run asApp.
import { route } from "@forge/api";

// Text parts -> Atlassian Document Format; users become mentions (rendered by Jira).
export function partsToAdf(parts) {
  const content = parts
    .filter((p) => (typeof p === "string" ? p.length > 0 : Boolean(p?.user)))
    .map((p) => (typeof p === "string" ? { type: "text", text: p } : { type: "mention", attrs: { id: p.user } }));
  return { type: "doc", version: 1, content: [{ type: "paragraph", content }] };
}

export const fixVersionUpdate = ({ remove, add }) => ({
  update: { fixVersions: [...remove.map((name) => ({ remove: { name } })), ...add.map((name) => ({ add: { name } }))] },
});

/** @param {{userHttp, appHttp}} deps */
export function makeJiraWriter({ userHttp, appHttp }) {
  return {
    async setIssueProperty(key, propertyKey, value) {
      await appHttp.send(route`/rest/api/3/issue/${key}/properties/${propertyKey}`, { method: "PUT", body: value });
    },
    async setFixVersions(key, change) {
      await userHttp.send(route`/rest/api/3/issue/${key}`, { method: "PUT", body: fixVersionUpdate(change) });
    },
    async addComment(key, parts) {
      await userHttp.send(route`/rest/api/3/issue/${key}/comment`, { method: "POST", body: { body: partsToAdf(parts) } });
    },
    async addLink(fromKey, toKey) {
      const body = { type: { name: "Relates" }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } };
      await appHttp.send(route`/rest/api/3/issueLink`, { method: "POST", body });
    },
  };
}
