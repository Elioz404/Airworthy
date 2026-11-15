// "Set up example project" (SPEC 11.1-11.2). Preview first; every created id is stored as soon
// as it exists, so "Clean up example" removes exactly what was created, even after a partial run.
import { ACTORS, detectSilentMove, ORIGINS, SUPPORT_KINDS } from "../domain/index.js";
import { dueAfterDays } from "../domain/instant.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { explicitCardId } from "./shipAsKnownIssue.js";
import { doneKeysOf, refreshCards } from "./evaluation.js";
import * as seed from "./example/seed.js";

const today = (now) => now.slice(0, 10);

export const SETUP_REASONS = Object.freeze({ KEY_TAKEN: "example-key-taken" });

async function createItems(ports, ctx, now, manifest) {
  const { example, settings } = ports;
  const remember = () => settings.saveExample(seed.EXAMPLE_PROJECT.key, manifest);
  const project = await example.createProject({ ...seed.EXAMPLE_PROJECT, leadAccountId: ctx.accountId });
  Object.assign(manifest, { projectId: project.id, projectKey: project.key });
  await remember();
  for (const name of seed.EXAMPLE_COMPONENTS) await example.createComponent(project.key, name);
  const versionIds = {};
  for (const v of seed.EXAMPLE_VERSIONS) versionIds[v.name] = (await example.createVersion(project.id, v.name)).id;
  const keys = {};
  for (const spec of seed.EXAMPLE_ISSUES) {
    const created = await example.createIssue({
      projectId: project.id,
      summary: spec.summary,
      type: spec.type,
      labels: [seed.EXAMPLE_LABEL],
      components: spec.components ?? [],
      affectsVersions: spec.affectsVersions ?? [],
      fixVersions: spec.fixVersions ?? [],
    });
    keys[spec.ref] = created.key;
    manifest.issueIds.push(created.id);
    await remember();
  }
  for (const spec of seed.EXAMPLE_ISSUES) {
    if (spec.done) await example.transitionToDone(keys[spec.ref]);
    if (spec.relatesTo) await example.linkRelates(keys[spec.ref], keys[spec.relatesTo]);
  }
  for (const v of seed.EXAMPLE_VERSIONS) if (v.released) await example.releaseVersion(versionIds[v.name], today(now));
  for (const spec of seed.EXAMPLE_ISSUES) {
    if (spec.moveFix) await example.moveFixVersionAsApp(keys[spec.ref], { remove: [spec.moveFix.from], add: [spec.moveFix.to] });
  }
  return { project, keys };
}

function exampleCards(project, keys, now) {
  const { doneRef, fixIn, dueDays } = seed.EXAMPLE_CARD_TERMS;
  const standard = [
    { kind: SUPPORT_KINDS.DONE, key: keys[doneRef] },
    { kind: SUPPORT_KINDS.FIX_IN, version: fixIn },
    { kind: SUPPORT_KINDS.DUE, at: dueAfterDays(now, dueDays) },
  ];
  return seed.EXAMPLE_ISSUES.filter((s) => s.card).map((s) => ({
    id: explicitCardId(keys[s.ref]),
    defect: keys[s.ref],
    projectId: project.id,
    owner: seed.exampleOwnerId(s.card.ownerLabel),
    ownerLabel: s.card.ownerLabel,
    origin: ORIGINS.EXPLICIT,
    withdrawn: false,
    releases: s.card.releases,
    alsoIn: [],
    restsOn: standard,
    customerNote: s.card.customerNote ?? "",
    createdAt: now,
  }));
}

// The setup's own fix move goes through the same detector and grouping as a real one.
async function recordSetupMoves(repo, project, keys, now) {
  const moves = [];
  for (const spec of seed.EXAMPLE_ISSUES.filter((s) => s.moveFix)) {
    const change = { key: keys[spec.ref], projectId: project.id, isBug: true, done: false, removed: spec.moveFix.from, actor: ACTORS.EXAMPLE_SETUP, at: now };
    const { createCard, logMove } = detectSilentMove(change, null, { released: false, recentlyReleased: false });
    await repo.saveCard(createCard, null);
    moves.push(logMove);
  }
  await repo.appendMoves(project.id, moves);
}

export function makeSetUpExampleProject(ports) {
  return async function setUpExampleProject(input, ctx) {
    if (!input.confirm) return { confirmed: false, counts: seed.EXAMPLE_COUNTS };
    if (await ports.settings.getExample(seed.EXAMPLE_PROJECT.key)) {
      throw new AppError(ERROR_CODES.CONFLICT, { reason: "example-exists" });
    }
    // A project that already uses the key would make Jira reject the whole setup.
    if (await ports.example.isProjectKeyTaken(seed.EXAMPLE_PROJECT.key)) {
      throw new AppError(ERROR_CODES.CONFLICT, { reason: SETUP_REASONS.KEY_TAKEN });
    }
    const now = ports.clock.now();
    const manifest = { projectId: null, projectKey: null, issueIds: [], createdAt: now };
    const { project, keys } = await createItems(ports, ctx, now, manifest);
    const cards = exampleCards(project, keys, now);
    await ports.repo.saveCards(cards.map((card) => ({ card, previous: null })));
    await recordSetupMoves(ports.repo, project, keys, now);
    const all = await ports.repo.listProjectCards(project.id);
    await refreshCards(ports, all, [...new Set(all.flatMap(doneKeysOf))], ports.clock.now());
    ports.logger.info("example.created", { projectId: project.id, count: all.length });
    return { confirmed: true, projectKey: project.key, keys };
  };
}
