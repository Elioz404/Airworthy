// ExampleGateway: the Jira calls behind "Set up example project" / "Clean up example". All run
// asUser, so Jira enforces the person's own rights (create project, administer project).
// Project creation needs the granular write:project:jira scope and the Jira admin permission.
import { route } from "@forge/api";
import { ERROR_CODES } from "../../domain/errors.js";
import { fixVersionUpdate } from "./writer.js";

const PROJECT_TEMPLATE = "com.pyxis.greenhopper.jira:gh-simplified-kanban-classic";

/** @param {{http, appHttp}} deps asUser http; asApp http for lookups and the setup's own fix move */
export function makeExampleGateway({ http, appHttp }) {
  const removed = async (path) => {
    try {
      await http.send(path, { method: "DELETE" });
      return true;
    } catch (e) {
      if (e.code === ERROR_CODES.NOT_FOUND) return false;
      throw e;
    }
  };

  /** The project that answers to `key`, or null. Read asApp, so a project the person cannot
   *  browse still counts. A renamed project keeps answering to its old key. */
  async function findProject(key) {
    try {
      const res = await appHttp.json(route`/rest/api/3/project/${key}`);
      return res ? { id: String(res.id), key: res.key, name: res.name ?? null, leadAccountId: res.lead?.accountId ?? null } : null;
    } catch (e) {
      if (e.code === ERROR_CODES.NOT_FOUND) return null;
      throw e;
    }
  }

  return {
    async createProject({ key, name, leadAccountId }) {
      const body = { key, name, leadAccountId, projectTypeKey: "software", projectTemplateKey: PROJECT_TEMPLATE, assigneeType: "UNASSIGNED" };
      const res = await http.json(route`/rest/api/3/project`, { method: "POST", body });
      return { id: String(res.id), key: res.key };
    },
    findProject,
    /** True when Jira would refuse `key` for a new project. The key check also covers a key held
     *  by a project in the trash; when it cannot be read, a project lookup decides. */
    async isProjectKeyTaken(key) {
      let res;
      try {
        res = await appHttp.json(route`/rest/api/3/projectvalidate/key?key=${key}`);
      } catch {
        return (await findProject(key)) !== null;
      }
      const errors = res?.errors && typeof res.errors === "object" ? Object.keys(res.errors) : [];
      return errors.length > 0 || (Array.isArray(res?.errorMessages) && res.errorMessages.length > 0);
    },
    /** What a setup call that ended early may already have created, read before creating again. */
    async listComponents(projectKey) {
      const res = await appHttp.json(route`/rest/api/3/project/${projectKey}/components`);
      return (Array.isArray(res) ? res : []).map((c) => ({ id: String(c.id), name: c.name }));
    },
    async listVersions(projectId) {
      const res = await appHttp.json(route`/rest/api/3/project/${projectId}/versions`);
      return (Array.isArray(res) ? res : []).map((v) => ({ id: String(v.id), name: v.name }));
    },
    async findLabelledIssues(projectId, label) {
      const body = { jql: `project = ${projectId} AND labels = "${label}" ORDER BY key ASC`, fields: ["summary"], maxResults: 100 };
      const res = await appHttp.json(route`/rest/api/3/search/jql`, { method: "POST", body });
      return (res?.issues ?? []).map((i) => ({ id: String(i.id), key: i.key, summary: i.fields?.summary ?? "" }));
    },
    async createVersion(projectId, name) {
      const res = await http.json(route`/rest/api/3/version`, { method: "POST", body: { name, projectId: Number(projectId) } });
      return { id: String(res.id) };
    },
    async releaseVersion(versionId, releaseDate) {
      await http.send(route`/rest/api/3/version/${versionId}`, { method: "PUT", body: { released: true, releaseDate } });
    },
    async createComponent(projectKey, name) {
      const res = await http.json(route`/rest/api/3/component`, { method: "POST", body: { name, project: projectKey } });
      return { id: String(res.id) };
    },
    async createIssue({ projectId, summary, type, labels, components, affectsVersions, fixVersions }) {
      const named = (list) => list.map((n) => ({ name: n }));
      const fields = {
        project: { id: projectId },
        summary,
        issuetype: { name: type },
        labels,
        components: named(components),
        versions: named(affectsVersions),
        fixVersions: named(fixVersions),
      };
      const res = await http.json(route`/rest/api/3/issue`, { method: "POST", body: { fields } });
      return { id: String(res.id), key: res.key };
    },
    async transitionToDone(key) {
      const res = await http.json(route`/rest/api/3/issue/${key}/transitions`);
      const done = (res?.transitions ?? []).find((t) => t?.to?.statusCategory?.key === "done");
      if (!done) return false;
      await http.send(route`/rest/api/3/issue/${key}/transitions`, { method: "POST", body: { transition: { id: done.id } } });
      return true;
    },
    async linkRelates(fromKey, toKey) {
      const body = { type: { name: "Relates" }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } };
      await http.send(route`/rest/api/3/issueLink`, { method: "POST", body });
    },
    async moveFixVersionAsApp(key, change) {
      await appHttp.send(route`/rest/api/3/issue/${key}`, { method: "PUT", body: fixVersionUpdate(change) });
    },
    deleteIssue: (issueId) => removed(route`/rest/api/3/issue/${issueId}`),
    deleteProject: (projectId) => removed(route`/rest/api/3/project/${projectId}?enableUndo=false`),
  };
}
