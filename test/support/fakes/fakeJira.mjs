// In-memory Jira for use case tests: a reader per identity (what that identity can see), a
// writer that records every write, and permissions per issue/project. Counts reader calls.
export function makeFakeJira({ issues = {}, versions = {}, projectVersions = {}, projects = {} } = {}) {
  const state = { issues: structuredClone(issues), versions: structuredClone(versions), projectVersions: structuredClone(projectVersions) };
  const writes = [];
  const calls = { readWorld: 0, listProjectVersions: 0, getVersion: 0, findProject: 0, readWorldKeys: [] };

  function reader({ hidden = [] } = {}) {
    const hide = new Set(hidden);
    return {
      async readWorld({ issueKeys, defectKeys = [], versionNames = [] }) {
        calls.readWorld++;
        const keys = [...new Set([...issueKeys, ...defectKeys])];
        calls.readWorldKeys.push(keys);
        const world = { issues: {}, versions: {}, unreadable: [] };
        for (const k of keys) {
          if (state.issues[k] && !hide.has(k)) world.issues[k] = structuredClone(state.issues[k]);
          else world.unreadable.push(k);
        }
        for (const [name, v] of Object.entries(state.versions)) world.versions[name] = { ...v };
        for (const v of versionNames) if (!state.versions[v]) world.unreadable.push(v);
        return world;
      },
      async listProjectVersions(projectId) {
        calls.listProjectVersions++;
        return structuredClone(state.projectVersions[projectId] ?? []);
      },
      async getVersion(versionId) {
        calls.getVersion++;
        const all = Object.values(state.projectVersions).flat();
        const v = all.find((x) => x.id === versionId);
        return v ? structuredClone(v) : null;
      },
      // projects: key -> id; a hidden "project:<key>" is not visible to this identity.
      async findProject(projectKey) {
        calls.findProject++;
        const id = projects[projectKey];
        return id && !hide.has(`project:${projectKey}`) ? { id, key: projectKey } : null;
      },
    };
  }

  const writer = {
    async setIssueProperty(key, propertyKey, value) {
      writes.push({ type: "property", key, propertyKey, value });
      state.issues[key] && ((state.issues[key].properties ??= {})[propertyKey] = structuredClone(value));
    },
    async setFixVersions(key, change) {
      if (state.failWrites) throw Object.assign(new Error("down"), { code: "UPSTREAM_UNAVAILABLE" });
      writes.push({ type: "fixVersions", key, ...change });
      const iss = state.issues[key];
      iss.fixVersions = [...iss.fixVersions.filter((v) => !change.remove.includes(v)), ...change.add];
    },
    async addComment(key, parts) {
      if (state.failWrites) throw Object.assign(new Error("down"), { code: "UPSTREAM_UNAVAILABLE" });
      writes.push({ type: "comment", key, parts });
    },
    async addLink(fromKey, toKey) {
      writes.push({ type: "link", fromKey, toKey });
    },
  };

  const denied = new Set();
  const permissions = {
    canEditIssue: async (key) => !denied.has(key),
    canAdministerProject: async (projectId) => !denied.has(`project:${projectId}`),
    isJiraAdmin: async () => !denied.has("jira-admin"),
  };

  return { state, writes, calls, reader, writer, permissions, deny: (k) => denied.add(k) };
}

export const manualClock = (start) => {
  let now = start;
  return { now: () => now, set: (t) => (now = t) };
};

export const silentLogger = () => {
  const lines = [];
  const log = (level) => (event, fields) => lines.push({ level, event, fields });
  return { lines, debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") };
};
