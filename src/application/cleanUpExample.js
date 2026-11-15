// "Clean up example" (SPEC 11.2): deletes exactly the ids recorded by setup (never a label
// search), then the example cards. Returns how many items are left (0 = "Nothing left behind").
import { AppError, ERROR_CODES } from "./errors.js";
import { EXAMPLE_PROJECT } from "./example/seed.js";

export function makeCleanUpExample(ports) {
  const { settings, repo, example, permissions, logger } = ports;
  return async function cleanUpExample() {
    const manifest = await settings.getExample(EXAMPLE_PROJECT.key);
    if (!manifest) return { left: 0 };
    if (manifest.projectId && !(await permissions.canAdministerProject(manifest.projectId))) {
      throw new AppError(ERROR_CODES.FORBIDDEN);
    }
    let left = 0;
    const remaining = [];
    for (const id of manifest.issueIds) {
      try {
        await example.deleteIssue(id);
      } catch (e) {
        logger.warn("example.delete.kept", { code: e.code });
        remaining.push(id);
      }
    }
    left += remaining.length;
    let projectLeft = false;
    if (manifest.projectId) {
      for (const card of await repo.listProjectCards(manifest.projectId)) await repo.deleteCard(card);
      await repo.clearMoves(manifest.projectId);
      try {
        await example.deleteProject(manifest.projectId);
      } catch (e) {
        logger.warn("example.delete.kept", { code: e.code });
        projectLeft = true;
        left += 1;
      }
    }
    await settings.saveExample(
      EXAMPLE_PROJECT.key,
      left === 0 ? null : { ...manifest, issueIds: remaining, projectId: projectLeft ? manifest.projectId : null },
    );
    return { left };
  };
}
