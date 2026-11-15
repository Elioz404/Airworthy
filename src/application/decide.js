// Decision buttons and "Own it" (SPEC 9). `confirm:false` returns the exact preview data;
// `confirm:true` executes the very same plan.
import { ACTIONS, EFFECTS, evaluate, planDecision, prefillKeepTerms } from "../domain/index.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { executeEffects } from "./executeEffects.js";
import { viewDefectCard } from "./getCardForIssue.js";
import { worldRequestFor } from "./evaluation.js";
import { timeForCards } from "./projectTime.js";
import { requireEditable, requirePolicyAllows, requireValidTerms } from "./guards.js";

const PLAN_ERRORS = {
  "already-released": ERROR_CODES.CONFLICT,
  "no-fix-moved": ERROR_CODES.CONFLICT,
  "no-decision-needed": ERROR_CODES.CONFLICT,
  "not-no-owner": ERROR_CODES.CONFLICT,
  "unknown-action": ERROR_CODES.INVALID_INPUT,
};

async function loadDecision(ports, ctx) {
  const card = await ports.repo.getCardByDefect(ctx.issueKey);
  if (!card) throw new AppError(ERROR_CODES.NOT_FOUND);
  await requireEditable(ports, card.defect);
  // The card names its project, so the versions are read beside the world. The decision row
  // keeps the real instant; the state is evaluated at the project's (possibly simulated) one.
  const [world, versions, time] = await Promise.all([
    ports.userReader.readWorld(worldRequestFor([card])),
    ports.userReader.listProjectVersions(card.projectId),
    timeForCards(ports, [card]),
  ]);
  const defect = world.issues[card.defect];
  if (!defect) throw new AppError(ERROR_CODES.NOT_FOUND);
  const now = time.real;
  const { now: at, simulatedDays } = time.of(card.projectId);
  const result = { ...evaluate(card, world, at), evaluatedAt: now };
  return { card, now, world, defect, versions, result, simulatedDays };
}

/**
 * A decision taken while the project's clock is moved forward is stored as such: the row keeps
 * the real instant and says it was made on a simulated state, which a reset does not undo.
 */
function markSimulated(effects, simulatedDays) {
  if (!(simulatedDays > 0)) return effects;
  return effects.map((e) =>
    e.type === EFFECTS.LOG_DECISION ? { ...e, row: { ...e.row, simulated: true, simulatedDays } } : e,
  );
}

/** Plans one action; `terms` default to the SPEC 9 prefill for keep. */
function plan(action, loaded, actor, terms) {
  const { card, result, world, now, defect, versions } = loaded;
  const chosen = terms ?? (action === ACTIONS.KEEP ? prefillKeepTerms(card.restsOn, defect.fixVersions, versions) : card.restsOn);
  const isReleased = (name) => world.versions[name]?.released === true;
  const out = planDecision(action, { card, result, actor, now, terms: chosen, isReleased });
  if (out.error) throw new AppError(PLAN_ERRORS[out.error] ?? ERROR_CODES.CONFLICT, { reason: out.error });
  return { ...out, terms: chosen };
}

async function run(ports, action, input, ctx) {
  const loaded = await loadDecision(ports, ctx);
  if (input.restsOn) requireValidTerms(loaded.card.defect, input.restsOn, loaded.versions);
  if (action === ACTIONS.OWN || action === ACTIONS.KEEP) await requirePolicyAllows(ports, loaded.defect);
  const planned = plan(action, loaded, ctx.accountId, input.restsOn);
  if (!input.confirm) {
    return { confirmed: false, action, preview: planned.preview, terms: planned.terms, simulatedDays: loaded.simulatedDays };
  }
  const card = await executeEffects(ports, loaded.card, markSimulated(planned.effects, loaded.simulatedDays));
  ports.logger.info("decision.done", { cardId: card.id, reason: action });
  return { confirmed: true, action, card: await viewDefectCard(ports, card) };
}

export function makeDecide(ports) {
  return (input, ctx) => run(ports, input.action, input, ctx);
}

export function makeOwnIt(ports) {
  return (input, ctx) => run(ports, ACTIONS.OWN, input, ctx);
}
