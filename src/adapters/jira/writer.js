// JiraWriter (ARCHITECTURE 4.2). Writes a person could make themselves run asUser (Jira checks
// Edit issues / Add comments); cache writes and automatic links run asApp. Every write is
// reported to the invocation's readers, so what they kept never hides the write.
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

/**
 * @param {{userHttp, appHttp, readers?: {forget(keys:string[]):void,
 *   noteProperty(key:string, propertyKey:string, value:object):void}[]}} deps
 *   `readers`: the readers of the same invocation.
 */
export function makeJiraWriter({ userHttp, appHttp, readers = [] }) {
  const forget = (keys) => readers.forEach((r) => r.forget(keys));
  return {
    async setIssueProperty(key, propertyKey, value) {
      try {
        await appHttp.send(route`/rest/api/3/issue/${key}/properties/${propertyKey}`, { method: "PUT", body: value });
      } catch (e) {
        forget([key]); // the stored value is unknown now
        throw e;
      }
      readers.forEach((r) => r.noteProperty(key, propertyKey, value));
    },
    async setFixVersions(key, change) {
      try {
        await userHttp.send(route`/rest/api/3/issue/${key}`, { method: "PUT", body: fixVersionUpdate(change) });
      } finally {
        forget([key]);
      }
    },
    async addComment(key, parts) {
      await userHttp.send(route`/rest/api/3/issue/${key}/comment`, { method: "POST", body: { body: partsToAdf(parts) } });
    },
    async addLink(fromKey, toKey, { asUser = false } = {}) {
      const body = { type: { name: "Relates" }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } };
      try {
        await (asUser ? userHttp : appHttp).send(route`/rest/api/3/issueLink`, { method: "POST", body });
      } finally {
        forget([fromKey, toKey]);
      }
    },
  };
}
