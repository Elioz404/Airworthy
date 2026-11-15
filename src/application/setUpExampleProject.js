// "Set up example project" (design notes). Preview first. The setup runs as a few short phases,
// one resolver call each, so no call comes near the resolver time limit; the Setup tab calls
// again until the last phase is done. Every created id and every finished step is stored as soon
// as it exists, so a call that failed is resumed where it stopped, and "Clean up example"
// removes exactly what was created, even after a partial run. A call can also end after Jira
// created something but before its id was stored (the resolver time limit), so a resumed phase
// first reads what Jira already has and adopts it by name instead of creating it twice.
import { ACTORS, detectSilentMove, ORIGINS, SUPPORT_KINDS } from "../domain/index.js";
import { dueAfterDays } from "../domain/instant.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { explicitCardId } from "./shipAsKnownIssue.js";
import { doneKeysOf, refreshCards } from "./evaluation.js";
import * as seed from "./example/seed.js";

const today = (now) => now.slice(0, 10);

export const SETUP_REASONS = Object.freeze({ KEY_TAKEN: "example-key-taken", EXISTS: "example-exists", NOT_ADMIN: "not-jira-admin" });

// In order. DONE is stored once the last phase has finished.
export const SETUP_PHASES = Object.freeze({ PROJECT: "project", ISSUES: "issues", WORKFLOW: "workflow", CARDS: "cards", DONE: "done" });
const ORDER = [SETUP_PHASES.PROJECT, SETUP_PHASES.ISSUES, SETUP_PHASES.WORKFLOW, SETUP_PHASES.CARDS, SETUP_PHASES.DONE];
export const SETUP_STEPS = ORDER.length - 1;

/** A manifest from before the setup ran in phases has no phase: it was written by a full run. */
export const isSetupComplete = (manifest) => !manifest.phase || manifest.phase === SETUP_PHASES.DONE;

/** How far a stored setup got: `step` phases of `steps` are done, `phase` runs next. */
export const setupProgress = (manifest) => {
  const phase = isSetupComplete(manifest) ? SETUP_PHASES.DONE : manifest.phase;
  return { step: ORDER.indexOf(phase), steps: SETUP_STEPS, phase };
};

/** True when `project` is the example an interrupted call of this setup created. */
export const isOwnExampleProject = (project, manifest) =>
  Boolean(project) && project.name === seed.EXAMPLE_PROJECT.name && project.leadAccountId === manifest.leadAccountId;

const freshManifest = (ctx, now) => ({
  phase: SETUP_PHASES.PROJECT,
  creating: null,
  projectId: null,
  projectKey: null,
  leadAccountId: ctx.accountId,
  components: [],
  versionIds: {},
  keys: {},
  issueIds: [],
  finished: [],
  tried: [],
  createdAt: now,
});

async function firstFreeKey(example) {
  for (const key of seed.EXAMPLE_KEY_CANDIDATES) if (!(await example.isProjectKeyTaken(key))) return key;
  return null;
}

async function projectPhase({ example }, m, remember, ctx) {
  if (!m.projectId && m.creating) {
    // The call that sent the create may have ended before the answer was stored.
    const found = await example.findProject(m.creating);
    if (isOwnExampleProject(found, m)) Object.assign(m, { projectId: found.id, projectKey: found.key, creating: null });
  }
  const createdNow = !m.projectId;
  if (createdNow) {
    // No project exists yet, so the person running this call becomes its lead, not whoever
    // started an earlier attempt that never created it.
    m.leadAccountId = ctx.accountId;
    const key = await firstFreeKey(example);
    if (!key) throw new AppError(ERROR_CODES.CONFLICT, { reason: SETUP_REASONS.KEY_TAKEN });
    m.creating = key;
    await remember();
    const project = await example.createProject({ key, name: seed.EXAMPLE_PROJECT.name, leadAccountId: m.leadAccountId });
    Object.assign(m, { projectId: project.id, projectKey: project.key, creating: null });
    await remember();
  }
  // A project created by an earlier call may already hold components and versions whose ids
  // were never stored; Jira refuses a second one with the same name.
  const missingComponents = seed.EXAMPLE_COMPONENTS.filter((name) => !m.components.includes(name));
  if (!createdNow && missingComponents.length) {
    const existing = new Set((await example.listComponents(m.projectKey)).map((c) => c.name));
    for (const name of missingComponents) if (existing.has(name)) m.components.push(name);
  }
  const missingVersions = seed.EXAMPLE_VERSIONS.filter((v) => !m.versionIds[v.name]);
  if (!createdNow && missingVersions.length) {
    const existing = new Map((await example.listVersions(m.projectId)).map((v) => [v.name, v.id]));
    for (const v of missingVersions) if (existing.has(v.name)) m.versionIds[v.name] = existing.get(v.name);
  }
  for (const name of seed.EXAMPLE_COMPONENTS) {
    if (m.components.includes(name)) continue;
    await example.createComponent(m.projectKey, name);
    m.components.push(name);
    await remember();
  }
  for (const v of seed.EXAMPLE_VERSIONS) {
    if (m.versionIds[v.name]) continue;
    m.versionIds[v.name] = (await example.createVersion(m.projectId, v.name)).id;
    await remember();
  }
}

/**
 * On a resumed issues phase: the example issues Jira already holds, adopted by exact summary.
 * The search index can trail a create by a few seconds; a resume is a person pressing
 * "Continue setup" after the call that ended.
 */
async function adoptCreatedIssues({ example }, m) {
  const found = await example.findLabelledIssues(m.projectId, seed.EXAMPLE_LABEL);
  for (const spec of seed.EXAMPLE_ISSUES) {
    if (m.keys[spec.ref]) continue;
    const hit = found.find((i) => i.summary === spec.summary && !m.issueIds.includes(i.id));
    if (!hit) continue;
    m.keys[spec.ref] = hit.key;
    m.issueIds.push(hit.id);
  }
}

async function issuesPhase(ports, m, remember, _ctx, resumed) {
  const { example } = ports;
  if (resumed && seed.EXAMPLE_ISSUES.some((s) => !m.keys[s.ref])) await adoptCreatedIssues(ports, m);
  for (const spec of seed.EXAMPLE_ISSUES) {
    if (m.keys[spec.ref]) continue;
    const created = await example.createIssue({
      projectId: m.projectId,
      summary: spec.summary,
      type: spec.type,
      labels: [seed.EXAMPLE_LABEL],
      components: spec.components ?? [],
      affectsVersions: spec.affectsVersions ?? [],
      fixVersions: spec.fixVersions ?? [],
    });
    m.keys[spec.ref] = created.key;
    m.issueIds.push(created.id);
    await remember();
  }
}

/** Transitions, links, releases and the setup's own fix move, each one stored once done. */
async function workflowPhase({ example }, m, remember) {
  const { keys } = m;
  const steps = [
    ...seed.EXAMPLE_ISSUES.filter((s) => s.done).map((s) => [`done:${s.ref}`, () => example.transitionToDone(keys[s.ref])]),
    ...seed.EXAMPLE_ISSUES.filter((s) => s.relatesTo).map((s) => [`link:${s.ref}`, () => example.linkRelates(keys[s.ref], keys[s.relatesTo])]),
    ...seed.EXAMPLE_VERSIONS.filter((v) => v.released).map((v) => [`release:${v.name}`, () => example.releaseVersion(m.versionIds[v.name], today(m.createdAt))]),
    ...seed.EXAMPLE_ISSUES.filter((s) => s.moveFix).map((s) => [
      `move:${s.ref}`,
      () => example.moveFixVersionAsApp(keys[s.ref], { remove: [s.moveFix.from], add: [s.moveFix.to] }),
    ]),
  ];
  for (const [id, run] of steps) {
    if (m.finished.includes(id)) continue;
    await run();
    m.finished.push(id);
    await remember();
  }
}

function exampleCards(m) {
  const { doneRef, fixIn, dueDays } = seed.EXAMPLE_CARD_TERMS;
  const standard = [
    { kind: SUPPORT_KINDS.DONE, key: m.keys[doneRef] },
    { kind: SUPPORT_KINDS.FIX_IN, version: fixIn },
    { kind: SUPPORT_KINDS.DUE, at: dueAfterDays(m.createdAt, dueDays) },
  ];
  return seed.EXAMPLE_ISSUES.filter((s) => s.card).map((s) => ({
    id: explicitCardId(m.keys[s.ref]),
    defect: m.keys[s.ref],
    projectId: m.projectId,
    owner: seed.exampleOwnerId(s.card.ownerLabel),
    ownerLabel: s.card.ownerLabel,
    origin: ORIGINS.EXPLICIT,
    withdrawn: false,
    releases: s.card.releases,
    alsoIn: [],
    restsOn: standard,
    customerNote: s.card.customerNote ?? "",
    createdAt: m.createdAt,
  }));
}

// The setup's own fix move goes through the same detector and grouping as a real one. Card ids
// and move rows are derived from the manifest, so running this phase again writes the same data.
async function cardsPhase(ports, m) {
  const { repo } = ports;
  await repo.saveCards(exampleCards(m).map((card) => ({ card, previous: null })));
  const moves = [];
  for (const spec of seed.EXAMPLE_ISSUES.filter((s) => s.moveFix)) {
    const change = { key: m.keys[spec.ref], projectId: m.projectId, isBug: true, done: false, removed: spec.moveFix.from, actor: ACTORS.EXAMPLE_SETUP, at: m.createdAt };
    const { createCard, logMove } = detectSilentMove(change, null, { released: false, recentlyReleased: false });
    await repo.saveCard(createCard, null);
    moves.push(logMove);
  }
  await repo.appendMoves(m.projectId, moves);
  const all = await repo.listProjectCards(m.projectId);
  await refreshCards(ports, all, [...new Set(all.flatMap(doneKeysOf))], ports.clock.now());
  ports.logger.info("example.created", { projectId: m.projectId, count: all.length });
}

const RUNNERS = {
  [SETUP_PHASES.PROJECT]: projectPhase,
  [SETUP_PHASES.ISSUES]: issuesPhase,
  [SETUP_PHASES.WORKFLOW]: workflowPhase,
  [SETUP_PHASES.CARDS]: (ports, m) => cardsPhase(ports, m),
};

/**
 * `{confirm:false}` returns the preview. `{confirm:true}` runs the next phase and returns
 * `{confirmed, done, step, steps, phase, projectKey, keys}`: `step` phases of `steps` are done,
 * `phase` is the one the next call runs. Called again after a failure, it resumes.
 */
export function makeSetUpExampleProject(ports) {
  return async function setUpExampleProject(input, ctx) {
    if (!input.confirm) return { confirmed: false, counts: seed.EXAMPLE_COUNTS };
    // Every phase writes for the example (some of it asApp), so every call checks the right Jira
    // asks for to create a project, not only the call that creates it.
    if (!(await ports.permissions.isJiraAdmin())) throw new AppError(ERROR_CODES.FORBIDDEN, { reason: SETUP_REASONS.NOT_ADMIN });
    const slot = seed.EXAMPLE_PROJECT.key;
    const stored = await ports.settings.getExample(slot);
    if (stored && isSetupComplete(stored)) throw new AppError(ERROR_CODES.CONFLICT, { reason: SETUP_REASONS.EXISTS });
    const m = stored ?? freshManifest(ctx, ports.clock.now());
    const remember = () => ports.settings.saveExample(slot, m);
    // A phase seen before was started by a call that ended part way: it reads what Jira holds.
    m.tried ??= [];
    const resumed = m.tried.includes(m.phase);
    if (!resumed) {
      m.tried.push(m.phase);
      // A new setup is stored first when it sends the project create.
      if (stored) await remember();
    }
    await RUNNERS[m.phase](ports, m, remember, ctx, resumed);
    m.phase = ORDER[ORDER.indexOf(m.phase) + 1];
    await remember();
    return {
      confirmed: true,
      done: m.phase === SETUP_PHASES.DONE,
      ...setupProgress(m),
      projectKey: m.projectKey,
      projectName: seed.EXAMPLE_PROJECT.name,
      keys: m.keys,
    };
  };
}
