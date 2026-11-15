// Input patterns (ARCHITECTURE 6).
import { parseInstant } from "../../domain/instant.js";
import { LIMITS } from "../../domain/constants.js";

export const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,254}-[1-9][0-9]{0,9}$/;
// Jira project keys: an uppercase letter, then uppercase letters, digits or "_" (the prefix of ISSUE_KEY).
export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,254}$/;
export const PROJECT_ID = /^[1-9][0-9]{0,18}$/;
export const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export const isIssueKey = (v) => typeof v === "string" && ISSUE_KEY.test(v);
export const isProjectKey = (v) => typeof v === "string" && PROJECT_KEY.test(v);
export const isProjectId = (v) => typeof v === "string" && PROJECT_ID.test(v);
export const isAccountId = (v) => typeof v === "string" && ACCOUNT_ID.test(v);
export const isVersionName = (v) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= LIMITS.MAX_VERSION_NAME && !CONTROL.test(v);
export const isInstant = (v) => parseInstant(v) !== null;
