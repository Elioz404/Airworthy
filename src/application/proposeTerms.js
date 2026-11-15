// Proposed terms for "Ship as a known issue" and "Own it" (SPEC 8.5).
import { isBlockedByPolicy, proposeTerms } from "../domain/index.js";
import { readDefect } from "./guards.js";

export function makeProposeTerms(ports) {
  return async function proposeTermsUseCase(_input, ctx) {
    const now = ports.clock.now();
    const { issue } = await readDefect(ports, ctx.issueKey);
    const [versions, policy, existing] = await Promise.all([
      ports.userReader.listProjectVersions(issue.projectId),
      ports.settings.getPolicy(issue.projectId),
      ports.repo.getCardByDefect(ctx.issueKey),
    ]);
    const terms = proposeTerms(issue, versions, now);
    return {
      defect: ctx.issueKey,
      isBug: issue.isBug,
      done: issue.done,
      blocked: isBlockedByPolicy(issue, policy).blocked,
      hasOpenCard: Boolean(existing && !existing.withdrawn),
      restsOn: terms.restsOn,
      releases: terms.releases,
      versions: versions.map((v) => ({ name: v.name, released: v.released })),
      evaluatedAt: now,
    };
  };
}
