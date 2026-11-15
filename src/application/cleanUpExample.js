// "Clean up example" (design notes): deletes exactly the ids recorded by setup (never a label
// search), then the example project with everything in it, and what the app stores for that
// project: its cards with their indexes, decisions and matches, move rows, releases, policy,
// simulated clock and Teamwork Graph choice and documents. Works on a finished setup and on one
// that stopped part way. Returns how many items are left (0 = "Nothing left behind").
import { AppError, ERROR_CODES } from "./errors.js";
import { EXAMPLE_PROJECT } from "./example/seed.js";
import { removeCards } from "./graphSync.js";
import { isOwnExampleProject } from "./setUpExampleProject.js";

export function makeCleanUpExample(ports) {
  const { settings, repo, example, permissions, logger } = ports;
  return async function cleanUpExample() {
    const manifest = await settings.getExample(EXAMPLE_PROJECT.key);
    if (!manifest) return { left: 0 };
    let projectId = manifest.projectId ?? null;
    if (!projectId && manifest.creating) {
      // A setup call that ended while the project was being created: find it by its key.
      const found = await example.findProject(manifest.creating);
      if (isOwnExampleProject(found, manifest)) projectId = found.id;
    }
    if (projectId && !(await permissions.canAdministerProject(projectId))) {
      throw new AppError(ERROR_CODES.FORBIDDEN);
    }
    // Deleting the project deletes every issue in it, so per-issue deletes (which need the
    // "Delete issues" project permission a Jira admin may not hold) run only without a project.
    const remaining = [];
    if (!projectId) {
      for (const id of manifest.issueIds ?? []) {
        try {
          await example.deleteIssue(id);
        } catch (e) {
          logger.warn("example.delete.kept", { code: e.code });
          remaining.push(id);
        }
      }
    }
    let left = remaining.length;
    let projectLeft = false;
    if (projectId) {
      const cards = await repo.listProjectCards(projectId);
      await removeCards(ports, cards.map((c) => c.id));
      await repo.purgeProject(projectId, cards);
      await settings.clearProject(projectId);
      try {
        await example.deleteProject(projectId);
      } catch (e) {
        logger.warn("example.delete.kept", { code: e.code ?? e?.name ?? "INTERNAL" });
        projectLeft = true;
        left += 1 + (manifest.issueIds?.length ?? 0);
      }
    }
    await settings.saveExample(
      EXAMPLE_PROJECT.key,
      left === 0 ? null : { ...manifest, phase: undefined, issueIds: remaining, projectId: projectLeft ? projectId : null, creating: null },
    );
    return { left };
  };
}
