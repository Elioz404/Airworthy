// Read-only answers for the Rovo agent actions (SPEC Layer 2): `get_known_issues` and
// `before_you_touch`. Same read path as the card and the release list (repository lookups, one
// asUser world, `evaluate` per card), and nothing is written: no cache rewrite, no KVS write.
//
// Who may see what: every Jira read goes through `userReader` (asUser), so Jira applies the
// asking person's own permissions. A key or project that person cannot read is "not found",
// and a card is left out when its defect is not in the world they read. Action inputs come
// from the model and are never used to decide access
// (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/).
import { AGENT_LIMITS, LIMITS, STATES, SUPPORT_KINDS, isClosed } from "../domain/index.js";
import {
  cardHeaderText,
  holdingUpText,
  itselfText,
  moreText,
  noKnownIssuesText,
  nothingRestsText,
  ownerText,
  reasonTexts,
  restsOnAgentText,
  stateText,
} from "../domain/text/agentLines.js";
import { AppError, ERROR_CODES } from "./errors.js";
import { evaluateCards } from "./evaluation.js";
import { newestFirst } from "./listByRelease.js";
import { timeForCards } from "./projectTime.js";
import { supportView } from "./viewModels.js";

// Attention first: what needs someone comes before what holds, closed cards last.
const ORDER = [STATES.NEEDS_DECISION, STATES.NO_OWNER, STATES.CHECKING, STATES.HOLDING, STATES.FIXED, STATES.WITHDRAWN];
const rank = (state) => (ORDER.includes(state) ? ORDER.indexOf(state) : ORDER.length);
const byAttention = (a, b) =>
  rank(a.result.state) - rank(b.result.state) || a.card.defect.localeCompare(b.card.defect, "en", { numeric: true });

const uniqueById = (cards) => [...new Map(cards.filter(Boolean).map((c) => [c.id, c])).values()];
const clip = (s, n) => (typeof s === "string" && s.length > n ? `${s.slice(0, n - 1)}…` : (s ?? ""));
const dateOf = (iso) => new Date(iso).toISOString().slice(0, 10);
const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
const restsOnKey = (card, key) => (card.restsOn ?? []).some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key);
const simulated = (entries) => Math.max(0, ...entries.map((e) => e.simulatedDays ?? 0));

/** Only cards whose defect the asking person could read. */
const visibleTo = (evaluated, world) => evaluated.filter((e) => world.issues[e.card.defect]);

async function readAsUser(ports, cards, extraKeys = []) {
  const time = await timeForCards(ports, cards);
  const read = await evaluateCards(ports.userReader, cards, time, extraKeys);
  return { ...read, time };
}

function itemOf({ card, result, simulatedDays }, world, callerId) {
  const fix = (card.restsOn ?? []).find((s) => s.kind === SUPPORT_KINDS.FIX_IN);
  const due = (card.restsOn ?? []).find((s) => s.kind === SUPPORT_KINDS.DUE);
  const item = {
    key: card.defect,
    summary: clip(world.issues[card.defect]?.summary, AGENT_LIMITS.MAX_SUMMARY),
    state: stateText(result),
    owner: ownerText(card, callerId),
    releases: [...new Set([...(card.releases ?? []), ...(card.alsoIn ?? [])])],
    restsOn: restsOnAgentText(card.restsOn),
    reasons: reasonTexts(result.reasons, callerId),
    due: due ? dateOf(due.at) : null,
    fixIn: fix?.version ?? null,
    tellCustomers: card.customerNote ? card.customerNote : null,
    evaluatedAt: result.evaluatedAt,
  };
  if (simulatedDays > 0) item.simulatedDays = simulatedDays;
  return item;
}

/** At most MAX_ITEMS items, and fewer while the answer is over MAX_BYTES. */
export function capAnswer(answer, listKey) {
  const out = { ...answer, [listKey]: answer[listKey].slice(0, AGENT_LIMITS.MAX_ITEMS) };
  while (out[listKey].length > 0 && bytes(out) > AGENT_LIMITS.MAX_BYTES) out[listKey] = out[listKey].slice(0, -1);
  out.shown = out[listKey].length;
  if (out.shown < out.total) out.note = moreText(out.total - out.shown);
  return out;
}

function listAnswer(scope, entries, world, time, callerId, partial = false) {
  const sorted = [...entries].sort(byAttention);
  const answer = {
    found: true,
    scope,
    total: sorted.length,
    items: sorted.map((e) => itemOf(e, world, callerId)),
    evaluatedAt: time.real,
  };
  if (sorted.length === 0) answer.message = noKnownIssuesText(scope);
  if (partial) answer.partial = true;
  if (simulated(sorted) > 0) answer.simulatedDays = simulated(sorted);
  return capAnswer(answer, "items");
}

/** The cards an issue takes part in: its own card, the card it was matched to, cards resting on it. */
async function cardsForIssue({ repo }, key) {
  const [own, match, resting] = await Promise.all([repo.getCardByDefect(key), repo.getMatch(key), repo.listCardsRestingOn(key)]);
  const matched = match ? await repo.getCard(match.cardId) : null;
  return uniqueById([own, matched, ...resting]);
}

async function knownIssuesForIssue(ports, key, callerId) {
  const cards = await cardsForIssue(ports, key);
  const { world, evaluated, time } = await readAsUser(ports, cards, [key]);
  if (!world.issues[key]) throw new AppError(ERROR_CODES.NOT_FOUND);
  return listAnswer(key, visibleTo(evaluated, world), world, time, callerId);
}

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function knownIssuesInProject(ports, { projectKey, version, component }, callerId) {
  const project = await ports.userReader.findProject(projectKey);
  if (!project) throw new AppError(ERROR_CODES.NOT_FOUND);
  const all = await ports.repo.listProjectCards(project.id);
  const inScope = version ? all.filter((c) => [...(c.releases ?? []), ...(c.alsoIn ?? [])].includes(version)) : all;
  const cards = newestFirst(inScope).slice(0, LIMITS.RELEASE_LIST_CARDS);
  const scope = version ? `${version} in ${project.key}` : `component "${component}" in ${project.key}`;
  const { world, evaluated, time } = await readAsUser(ports, cards);
  let entries = visibleTo(evaluated, world);
  if (component) entries = entries.filter((e) => (world.issues[e.card.defect].components ?? []).some((c) => sameName(c, component)));
  return listAnswer(scope, entries, world, time, callerId, inScope.length > cards.length);
}

/** input: {issueKey} | {projectKey, version} | {projectKey, component}; ctx: {accountId}. */
export function makeGetKnownIssues(ports) {
  return async function getKnownIssues(input, ctx) {
    if (input.issueKey) return knownIssuesForIssue(ports, input.issueKey, ctx.accountId);
    return knownIssuesInProject(ports, input, ctx.accountId);
  };
}

function ownersOf(holding, callerId) {
  const owners = new Set();
  const noOwnerKeys = [];
  for (const { card } of holding) {
    const owner = ownerText(card, callerId);
    if (owner) owners.add(owner);
    else noOwnerKeys.push(card.defect);
  }
  return { owners: [...owners].sort((a, b) => a.localeCompare(b)), noOwnerKeys: noOwnerKeys.sort() };
}

/** input: {issueKey}; ctx: {accountId}. What changing that issue would put in front of owners. */
export function makeBeforeYouTouch(ports) {
  return async function beforeYouTouch({ issueKey: key }, ctx) {
    const [own, resting] = await Promise.all([ports.repo.getCardByDefect(key), ports.repo.listCardsRestingOn(key)]);
    const onKey = resting.filter((c) => restsOnKey(c, key));
    const { world, evaluated, time } = await readAsUser(ports, uniqueById([own, ...onKey]), [key]);
    if (!world.issues[key]) throw new AppError(ERROR_CODES.NOT_FOUND);
    const seen = visibleTo(evaluated, world);
    const onKeyIds = new Set(onKey.map((c) => c.id));
    const resters = seen.filter((e) => onKeyIds.has(e.card.id));
    // The same open cards and counts the "Holding up" card shows on that issue (SPEC 2.2).
    const support = supportView({ key, evaluated: resters, world, now: time.real });
    const holding = resters.filter((e) => !isClosed(e.result.state)).sort(byAttention);
    const itself = own ? seen.find((e) => e.card.id === own.id) : null;

    const sentences = [];
    if (support) {
      sentences.push(holdingUpText({ key, ...support, ...ownersOf(holding, ctx.accountId) }));
    } else {
      sentences.push(nothingRestsText(key));
    }
    if (itself) sentences.push(itselfText(key, cardHeaderText(itself.card, itself.result)));

    const answer = {
      found: true,
      key,
      answer: sentences.join(" "),
      holdingUp: support?.count ?? 0,
      releases: support?.releases ?? [],
      total: holding.length,
      knownIssues: holding.map(({ card, result }) => ({ key: card.defect, state: stateText(result), owner: ownerText(card, ctx.accountId) })),
      itself: itself ? { state: stateText(itself.result), owner: ownerText(itself.card, ctx.accountId) } : null,
      evaluatedAt: time.real,
    };
    if (simulated(seen) > 0) answer.simulatedDays = simulated(seen);
    return capAnswer(answer, "knownIssues");
  };
}
