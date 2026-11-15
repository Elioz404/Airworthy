// The site address, for links back to an issue from outside Jira (Teamwork Graph documents).
// GET /rest/api/3/serverInfo returns `baseUrl`; it needs no permission
// (https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-server-info/).
import { route } from "@forge/api";

/** @param {{http}} deps asApp http */
export function makeSiteInfo({ http }) {
  return {
    async baseUrl() {
      const res = await http.json(route`/rest/api/3/serverInfo`);
      return typeof res?.baseUrl === "string" ? res.baseUrl : "";
    },
  };
}
