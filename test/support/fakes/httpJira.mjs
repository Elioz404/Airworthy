// A Jira REST stand-in behind a mocked requestJira: serves the endpoints the real reader and
// writer use from a world of domain-shaped issues, applies writes to that world, and records
// every request so tests can count Jira calls per use case. Each response arrives on a later
// timer tick, so requests sent together overlap. `rounds` is the longest chain of sequential
// round trips: a request is one step deeper than the deepest request answered before it left.
import { response } from "../mockRequestJira.mjs";

const BUG_TYPE = { id: "10004", name: "Bug", untranslatedName: "Bug" };
const TASK_TYPE = { id: "10001", name: "Task", untranslatedName: "Task" };
const DONE = { id: "10002", name: "Done", statusCategory: { key: "done" } };
const OPEN = { id: "3", name: "In Progress", statusCategory: { key: "indeterminate" } };

/**
 * @param {{issues: object, versions: object, projectVersions: object}} world domain-shaped
 *   issues (as in test/support/world.mjs), version states by name, version lists by project id
 */
export function makeHttpJira({ issues, versions, projectVersions, projects = {} }) {
  const state = {
    issues: structuredClone(issues),
    versions: structuredClone(versions),
    projectVersions: structuredClone(projectVersions),
    // key -> {id, key, name, lead}; `heldKeys` are refused for a new project without a project
    // answering to them (a project in the trash).
    projects: structuredClone(projects),
    heldKeys: new Set(),
    // project key -> component names
    components: {},
  };
  let nextProjectId = 20001;
  let nextVersionId = 500;
  const issueCounts = {};
  const ids = new Map(Object.keys(state.issues).map((key, i) => [key, String(20000 + i)]));
  const keyOfId = (id) => [...ids].find(([, v]) => v === String(id))?.[0];
  const idOf = (key) => {
    if (!ids.has(key)) ids.set(key, String(20000 + ids.size));
    return ids.get(key);
  };
  const calls = [];
  let answeredDepth = 0;
  let rounds = 0;

  const versionObject = (name) => ({ id: name, name, released: state.versions[name]?.released === true, releaseDate: state.versions[name]?.releaseDate ?? null });
  const linked = (l) => ({
    type: { name: "Relates" },
    outwardIssue: { key: l.key, fields: { issuetype: l.isBug ? BUG_TYPE : TASK_TYPE, status: l.done ? DONE : OPEN } },
  });
  const raw = (key, iss) => ({
    id: idOf(key),
    key,
    fields: {
      status: iss.done ? DONE : OPEN,
      fixVersions: iss.fixVersions.map(versionObject),
      issuetype: iss.isBug ? { id: BUG_TYPE.id, name: BUG_TYPE.name } : { id: TASK_TYPE.id, name: TASK_TYPE.name },
      labels: iss.labels,
      components: iss.components.map((name) => ({ name })),
      versions: iss.affectsVersions.map((name) => ({ name })),
      issuelinks: iss.links.map(linked),
      project: { id: iss.projectId },
      summary: iss.summary,
    },
    properties: structuredClone(iss.properties ?? {}),
  });
  const histories = (iss) =>
    (iss.changelog ?? []).map((e) => ({
      author: { accountId: e.actor },
      created: e.at,
      items:
        e.field === "status"
          ? [{ fieldId: "status", from: e.from === "Done" ? DONE.id : OPEN.id, fromString: e.from, to: e.to === "Done" ? DONE.id : OPEN.id, toString: e.to }]
          : [{ fieldId: "fixVersions", fromString: e.from, toString: e.to }],
    }));

  // The endpoints behind "Set up example project" and "Clean up example".
  function handleExample({ method, path, body }) {
    let m = /^\/rest\/api\/3\/projectvalidate\/key\?key=(.+)$/.exec(path);
    if (method === "GET" && m) {
      const key = decodeURIComponent(m[1]);
      const taken = state.projects[key] || state.heldKeys.has(key);
      return response(200, { errorMessages: [], errors: taken ? { projectKey: "in use" } : {} });
    }
    if (method === "POST" && path === "/rest/api/3/project") {
      if (state.projects[body.key] || state.heldKeys.has(body.key)) return response(400, {});
      const id = String(nextProjectId++);
      state.projects[body.key] = { id, key: body.key, name: body.name, lead: { accountId: body.leadAccountId } };
      state.projectVersions[id] = [];
      return response(201, { id: Number(id), key: body.key });
    }
    m = /^\/rest\/api\/3\/project\/([^/?]+)\?enableUndo=false$/.exec(path);
    if (method === "DELETE" && m) {
      const project = Object.values(state.projects).find((x) => x.id === m[1]);
      if (!project) return response(404, {});
      delete state.projects[project.key];
      delete state.components[project.key];
      for (const [key, iss] of Object.entries(state.issues)) if (iss.projectId === project.id) delete state.issues[key];
      return response(204);
    }
    m = /^\/rest\/api\/3\/project\/([^/?]+)$/.exec(path);
    if (method === "GET" && m) {
      const project = state.projects[m[1]];
      return project ? response(200, project) : response(404, {});
    }
    // Jira refuses a second component or version with the same name in a project.
    if (method === "POST" && path === "/rest/api/3/component") {
      const names = (state.components[body.project] ??= []);
      if (names.includes(body.name)) return response(400, { errors: { name: "A component with that name already exists." } });
      names.push(body.name);
      return response(201, { id: `c-${body.name}` });
    }
    m = /^\/rest\/api\/3\/project\/([^/?]+)\/components$/.exec(path);
    if (method === "GET" && m) return response(200, (state.components[m[1]] ?? []).map((name) => ({ id: `c-${name}`, name })));
    m = /^\/rest\/api\/3\/project\/([^/?]+)\/versions$/.exec(path);
    if (method === "GET" && m) return response(200, (state.projectVersions[m[1]] ?? []).map((v) => ({ id: v.id, name: v.name })));
    if (method === "POST" && path === "/rest/api/3/search/jql") {
      const [, projectId, label] = /^project = (\S+) AND labels = "([^"]+)"/.exec(body.jql);
      const hits = Object.entries(state.issues).filter(([, i]) => i.projectId === projectId && i.labels.includes(label));
      return response(200, { issues: hits.map(([key, i]) => ({ id: idOf(key), key, fields: { summary: i.summary } })) });
    }
    if (method === "POST" && path === "/rest/api/3/version") {
      const list = (state.projectVersions[String(body.projectId)] ??= []);
      if (list.some((v) => v.name === body.name)) return response(400, { errors: { name: "A version with this name already exists in this project." } });
      const v = { id: String(nextVersionId++), name: body.name, released: false, releaseDate: null, order: list.length };
      list.push(v);
      state.versions[body.name] = { released: false, releaseDate: null };
      return response(201, { id: v.id });
    }
    m = /^\/rest\/api\/3\/version\/([^/]+)$/.exec(path);
    if (method === "PUT" && m) {
      const v = Object.values(state.projectVersions).flat().find((x) => x.id === m[1]);
      if (!v) return response(404, {});
      Object.assign(v, { released: body.released, releaseDate: body.releaseDate });
      state.versions[v.name] = { released: body.released, releaseDate: body.releaseDate };
      return response(200, v);
    }
    if (method === "POST" && path === "/rest/api/3/issue") {
      const f = body.fields;
      const project = Object.values(state.projects).find((x) => x.id === f.project.id);
      issueCounts[project.key] = (issueCounts[project.key] ?? 0) + 1;
      const key = `${project.key}-${issueCounts[project.key]}`;
      const names = (list) => (list ?? []).map((x) => x.name);
      state.issues[key] = {
        done: false, fixVersions: names(f.fixVersions), changelog: [], isBug: f.issuetype.name === "Bug", summary: f.summary,
        labels: f.labels ?? [], components: names(f.components), affectsVersions: names(f.versions), links: [], projectId: project.id, properties: {},
      };
      return response(201, { id: Number(idOf(key)), key });
    }
    m = /^\/rest\/api\/3\/issue\/([^/]+)\/transitions$/.exec(path);
    if (m && state.issues[m[1]]) {
      if (method === "GET") return response(200, { transitions: [{ id: "31", to: { statusCategory: { key: "done" } } }] });
      if (method === "POST") {
        state.issues[m[1]].done = true;
        return response(204);
      }
    }
    m = /^\/rest\/api\/3\/issue\/([^/]+)$/.exec(path);
    if (method === "DELETE" && m) {
      const key = keyOfId(m[1]);
      if (!key || !state.issues[key]) return response(404, {});
      delete state.issues[key];
      return response(204);
    }
    return null;
  }

  function handle(call) {
    return handleExample(call) ?? handleRead(call);
  }

  function handleRead({ method, path, body }) {
    if (method === "GET" && path === "/rest/api/3/issuetype") return response(200, [BUG_TYPE, TASK_TYPE]);
    if (method === "GET" && path === "/rest/api/3/status") return response(200, [DONE, OPEN]);
    if (method === "POST" && path === "/rest/api/3/issue/bulkfetch") {
      const found = body.issueIdsOrKeys.filter((k) => state.issues[k]);
      return response(200, { issues: found.map((k) => raw(k, state.issues[k])), issueErrors: [] });
    }
    if (method === "POST" && path === "/rest/api/3/changelog/bulkfetch") {
      const logs = body.issueIdsOrKeys.map((id) => ({ issueId: id, changeHistories: histories(state.issues[keyOfId(id)] ?? {}) }));
      return response(200, { issueChangeLogs: logs });
    }
    let m = /^\/rest\/api\/3\/project\/([^/]+)\/version\?(.*)$/.exec(path);
    if (method === "GET" && m) {
      const startAt = Number(new URLSearchParams(m[2]).get("startAt"));
      const values = (state.projectVersions[m[1]] ?? []).slice(startAt, startAt + 50);
      return response(200, { values, isLast: startAt + 50 >= (state.projectVersions[m[1]] ?? []).length });
    }
    m = /^\/rest\/api\/3\/version\/([^/]+)$/.exec(path);
    if (method === "GET" && m) {
      const v = Object.values(state.projectVersions).flat().find((x) => x.id === m[1]);
      return v ? response(200, v) : response(404, {});
    }
    m = /^\/rest\/api\/3\/issue\/([^/]+)\/properties\/([^/]+)$/.exec(path);
    if (method === "PUT" && m) {
      if (state.issues[m[1]]) (state.issues[m[1]].properties ??= {})[m[2]] = structuredClone(body);
      return response(200, {});
    }
    m = /^\/rest\/api\/3\/issue\/([^/]+)$/.exec(path);
    if (method === "PUT" && m) {
      const iss = state.issues[m[1]];
      const ops = body.update.fixVersions;
      const remove = ops.filter((o) => o.remove).map((o) => o.remove.name);
      const add = ops.filter((o) => o.add).map((o) => o.add.name);
      iss.fixVersions = [...iss.fixVersions.filter((v) => !remove.includes(v)), ...add];
      return response(204);
    }
    if (method === "POST" && /^\/rest\/api\/3\/issue\/[^/]+\/comment$/.test(path)) return response(201, {});
    if (method === "POST" && path === "/rest/api/3/issueLink") return response(201);
    return response(404, {});
  }

  const requestJira = async (route, init = {}) => {
    const call = { method: init.method ?? "GET", path: route.value, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const depth = answeredDepth + 1;
    rounds = Math.max(rounds, depth);
    await new Promise((resolve) => setTimeout(resolve, 0));
    answeredDepth = Math.max(answeredDepth, depth);
    return handle(call);
  };

  /** Calls since the last reset, grouped by endpoint (method + path without ids or query). */
  function count() {
    const by = {};
    for (const c of calls) {
      const name = `${c.method} ${c.path.split("?")[0].replace(/\/(issue|project|version)\/(?!bulkfetch)[^/]+/g, "/$1/{id}")}`;
      by[name] = (by[name] ?? 0) + 1;
    }
    return { total: calls.length, rounds, by };
  }

  const reset = () => {
    calls.length = 0;
    rounds = 0;
    answeredDepth = 0;
  };
  return { state, calls, requestJira, count, reset };
}
