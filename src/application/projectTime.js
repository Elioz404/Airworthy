// Evaluation time per project ("Advance clock", SPEC 11). The real instant is read once; each
// project's evaluation instant comes from the Clock port, so a simulated offset reaches
// `evaluate` only through it and the domain keeps receiving a plain `now`.

/**
 * @typedef {object} ProjectTime
 * @property {string} real  the real instant (timestamps, decision rows)
 * @property {(projectId:string) => {now:string, simulatedDays:number}} of  one project
 */

/** @returns {Promise<ProjectTime>} */
export async function timeFor({ clock }, projectIds, real = clock.now()) {
  const ids = [...new Set(projectIds.filter(Boolean))];
  const byProject = new Map(await Promise.all(ids.map(async (id) => [id, await clock.forProject(id, real)])));
  const of = (projectId) => byProject.get(projectId) ?? { now: real, simulatedDays: 0 };
  return { real, of };
}

export const timeForCards = (ports, cards, real) => timeFor(ports, cards.map((c) => c.projectId), real);
