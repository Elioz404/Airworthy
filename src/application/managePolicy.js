// Setup tab: the ship policy of this project (SPEC 8.5) and whether the example project exists.
// The policy is stored per project, so Administer project on one project never changes what
// another project may ship.
import { AppError, ERROR_CODES } from "./errors.js";
import { EXAMPLE_COUNTS, EXAMPLE_PROJECT } from "./example/seed.js";

const clean = (list) => [...new Set(list.map((s) => s.trim()).filter(Boolean))];

export function makeGetSetup(ports) {
  return async function getSetup(_input, ctx) {
    const [policy, example] = await Promise.all([
      ports.settings.getPolicy(ctx.projectId),
      ports.settings.getExample(EXAMPLE_PROJECT.key),
    ]);
    return {
      policy,
      example: { exists: Boolean(example), projectKey: example?.projectKey ?? null, key: EXAMPLE_PROJECT.key, counts: EXAMPLE_COUNTS },
    };
  };
}

// Changing a project's policy needs Administer project on that project (asUser).
export function makeSavePolicy(ports) {
  return async function savePolicy(input, ctx) {
    if (!(await ports.permissions.canAdministerProject(ctx.projectId))) throw new AppError(ERROR_CODES.FORBIDDEN);
    const policy = { labels: clean(input.labels), components: clean(input.components) };
    await ports.settings.savePolicy(ctx.projectId, policy);
    return { policy };
  };
}
