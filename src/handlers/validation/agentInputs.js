// Inputs of the Rovo agent actions. The model fills them in, so they can be missing, empty,
// lower case or invented: each is checked against the same patterns as every other input, and
// they only say what to look up, never who may see it. Fields Rovo adds to the payload besides
// our inputs and `context` are ignored. The page context fills a missing input: the rovo-action doc
// puts it under the product key, `payload.context.jira.{issueKey, projectKey}` next to `cloudId`
// and `moduleKey`, and its example shows `issueKey` as a number, so values are coerced to
// strings before the pattern check, and the key in `jira.url` is read when `issueKey` is not one.
// A flat `context.issueKey` / `context.projectKey` is still read as a fallback.
// https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
import { AppError, ERROR_CODES } from "../../domain/errors.js";
import { isIssueKey, isProjectKey, isVersionName } from "./patterns.js";

const fail = (field) => {
  throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: field });
};
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** A trimmed string, or undefined when missing or blank; any other type is rejected. */
function text(value, field) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail(field);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function issueKey(value, field) {
  const v = text(value, field)?.toUpperCase();
  if (v !== undefined && !isIssueKey(v)) fail(field);
  return v;
}

function projectKey(value, field) {
  const v = text(value, field)?.toUpperCase();
  if (v !== undefined && !isProjectKey(v)) fail(field);
  return v;
}

function name(value, field) {
  const v = text(value, field);
  if (v !== undefined && !isVersionName(v)) fail(field);
  return v;
}

const contextValue = (v) => (typeof v === "string" || (typeof v === "number" && Number.isFinite(v)) ? String(v).trim().toUpperCase() : undefined);

function pageContext(payload) {
  const c = isPlainObject(payload.context) ? payload.context : {};
  const jira = isPlainObject(c.jira) ? c.jira : {};
  // A page context that does not match the patterns is ignored, not an error of the person.
  const pick = (field, valid, extra = []) => [jira[field], c[field], ...extra].map(contextValue).find((v) => v !== undefined && valid(v));
  // The doc's example has a number in `issueKey` and the key in `url` (".../browse/FAA-1").
  const fromUrl = typeof jira.url === "string" ? /\/browse\/([^/?#]+)/.exec(jira.url)?.[1] : undefined;
  return { issueKey: pick("issueKey", isIssueKey, [fromUrl]), projectKey: pick("projectKey", isProjectKey) };
}

/** {issueKey} | {projectKey, version} | {projectKey, component}. */
export function knownIssuesInput(payload) {
  if (!isPlainObject(payload)) fail("payload");
  const page = pageContext(payload);
  const key = issueKey(payload.issueKey, "issueKey");
  const version = name(payload.version, "version");
  const component = name(payload.component, "component");
  const project = projectKey(payload.projectKey, "projectKey");
  if (version && component) fail("target");
  if (version || component) {
    if (key) fail("target");
    const p = project ?? page.projectKey;
    if (!p) fail("projectKey");
    return version ? { projectKey: p, version } : { projectKey: p, component };
  }
  const k = key ?? page.issueKey;
  if (!k) fail("target");
  return { issueKey: k };
}

/** {issueKey}. */
export function beforeYouTouchInput(payload) {
  if (!isPlainObject(payload)) fail("payload");
  const k = issueKey(payload.issueKey, "issueKey") ?? pageContext(payload).issueKey;
  if (!k) fail("issueKey");
  return { issueKey: k };
}
