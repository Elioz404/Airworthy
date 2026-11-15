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
export function makeHttpJira({ issues, versions, projectVersions }) {
  const state = { issues: structuredClone(issues), versions: structuredClone(versions), projectVersions: structuredClone(projectVersions) };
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

  function handle({ method, path, body }) {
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
