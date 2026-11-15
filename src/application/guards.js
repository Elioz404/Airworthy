// Checks every write path runs server side, whatever the UI showed.
import { isBlockedByPolicy, SUPPORT_KINDS } from "../domain/index.js";
import { AppError, ERROR_CODES } from "./errors.js";

/** Viewer-triggered card changes need Edit issues on the defect (asUser). */
export async function requireEditable({ permissions }, issueKey) {
  if (!(await permissions.canEditIssue(issueKey))) throw new AppError(ERROR_CODES.FORBIDDEN);
}

/** The defect as the viewer sees it; a key the viewer cannot read is "not found". */
export async function readDefect({ userReader }, key) {
  const world = await userReader.readWorld({ issueKeys: [key], defectKeys: [key] });
  const issue = world.issues[key];
  if (!issue) throw new AppError(ERROR_CODES.NOT_FOUND);
  return { world, issue };
}

/** The policy of the defect's own project applies, wherever the action was started. */
export async function requirePolicyAllows({ settings }, issue) {
  const verdict = isBlockedByPolicy(issue, await settings.getPolicy(issue.projectId));
  if (verdict.blocked) throw new AppError(ERROR_CODES.POLICY_BLOCKED, { by: verdict.by });
}

/**
 * Terms must name versions that exist in the project and must not rest on the defect itself.
 * @param {{name:string}[]} versions project versions
 */
export function requireValidTerms(defectKey, restsOn, versions) {
  const known = new Set(versions.map((v) => v.name));
  for (const s of restsOn) {
    if (s.kind === SUPPORT_KINDS.DONE && s.key === defectKey) {
      throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "rests-on-itself" });
    }
    if (s.kind === SUPPORT_KINDS.FIX_IN && !known.has(s.version)) {
      throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "unknown-version" });
    }
  }
}

export function requireKnownReleases(releases, versions) {
  const known = new Set(versions.map((v) => v.name));
  if (releases.length === 0 || releases.some((r) => !known.has(r))) {
    throw new AppError(ERROR_CODES.INVALID_INPUT, { reason: "unknown-release" });
  }
}
