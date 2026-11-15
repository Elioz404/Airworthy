// Permissions (ARCHITECTURE 4.4): asUser GET /rest/api/3/mypermissions. Anything other than an
// explicit "havePermission: true" is a no (fail closed).
import { route } from "@forge/api";
import { ERROR_CODES } from "../../domain/errors.js";

const DENIED = new Set([ERROR_CODES.FORBIDDEN, ERROR_CODES.NOT_FOUND, ERROR_CODES.INVALID_INPUT]);

/** @param {{http}} deps asUser http */
export function makePermissions({ http }) {
  async function has(path, permission) {
    try {
      const res = await http.json(path);
      return res?.permissions?.[permission]?.havePermission === true;
    } catch (e) {
      if (DENIED.has(e.code)) return false;
      throw e;
    }
  }
  return {
    canEditIssue: (issueKey) =>
      has(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`, "EDIT_ISSUES"),
    canAdministerProject: (projectId) =>
      has(route`/rest/api/3/mypermissions?projectId=${projectId}&permissions=ADMINISTER_PROJECTS`, "ADMINISTER_PROJECTS"),
  };
}
