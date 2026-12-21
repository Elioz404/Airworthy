// Domain results -> structured view models. No strings: the UI renders them with
// src/domain/text, so the server never decides wording or time zones. Every card and
// list carries `simulatedDays` (0 = real clock) so the UI can show the SIMULATED badge.
import { COUNT_KEYS, decisionOptions, isClosed, STATES, SUPPORT_KINDS, zeroCounts } from "../domain/index.js";

export const VIEW_KINDS = Object.freeze({ DEFECT: "defect", SUPPORT: "support", INCOMING: "incoming", NONE: "none" });

const releasedIn = (world) => (name) => world.versions?.[name]?.released === true;

const days = (n) => (Number.isInteger(n) && n > 0 ? n : 0);

const cardFields = (card, result, simulatedDays) => ({
  cardId: card.id,
  defect: card.defect,
  state: result.state,
  reasons: result.reasons,
  fixedIn: result.fixedIn ?? null,
  evaluatedAt: result.evaluatedAt,
  releases: card.releases ?? [],
  alsoIn: card.alsoIn ?? [],
  owner: card.owner,
  ownerLabel: card.ownerLabel ?? null,
  restsOn: card.restsOn ?? [],
  simulatedDays: days(simulatedDays),
});

export function defectView({ card, result, simulatedDays, world, incomingCount, lastDecider, recomputed }) {
  return {
    kind: VIEW_KINDS.DEFECT,
    ...cardFields(card, result, simulatedDays),
    customerNote: card.customerNote ?? "",
    incomingCount,
    lastDecider: lastDecider ?? null,
    recomputed: recomputed === true,
    decisions: decisionOptions(result, releasedIn(world)),
    canOwn: result.state === STATES.NO_OWNER,
  };
}

export function incomingView({ card, result, simulatedDays, summary }) {
  return { kind: VIEW_KINDS.INCOMING, ...cardFields(card, result, simulatedDays), summary };
}

// Union of releases in natural order ("4.2" < "4.10"). The cards on one support can come from
// several projects, so no single project's version order applies.
const natural = new Intl.Collator("en", { numeric: true });
const orderedReleases = (cards) => [...new Set(cards.flatMap((c) => c.releases ?? []))].sort(natural.compare);

export function countOpen(results) {
  const counts = zeroCounts();
  for (const r of results) if (COUNT_KEYS[r.state]) counts[COUNT_KEYS[r.state]]++;
  return counts;
}

const SUPPORT_ATTENTION = [STATES.NEEDS_DECISION, STATES.NO_OWNER, STATES.CHECKING, STATES.HOLDING];
const attentionRank = (state) => {
  const i = SUPPORT_ATTENTION.indexOf(state);
  return i >= 0 ? i : SUPPORT_ATTENTION.length;
};

/** Support variant: open cards with a `done` support on `key`. */
export function supportView({ key, evaluated, world, now }) {
  const holding = evaluated.filter(
    ({ card, result }) => !isClosed(result.state) && card.restsOn.some((s) => s.kind === SUPPORT_KINDS.DONE && s.key === key),
  );
  if (holding.length === 0) return null;
  const owners = [];
  const seen = new Set();
  for (const { card } of holding) {
    const id = card.owner ?? card.ownerLabel;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    owners.push({ accountId: card.owner, label: card.ownerLabel ?? null });
  }
  owners.sort((a, b) => String(a.label ?? a.accountId).localeCompare(String(b.label ?? b.accountId)));
  const items = [...holding]
    .sort((a, b) => attentionRank(a.result.state) - attentionRank(b.result.state) || natural.compare(a.card.defect, b.card.defect))
    .map(({ card, result }) => ({
      defect: card.defect,
      state: result.state,
      fixedIn: result.fixedIn ?? null,
      reasons: result.reasons,
      evaluatedAt: result.evaluatedAt,
    }));
  return {
    kind: VIEW_KINDS.SUPPORT,
    key,
    keyDone: world.issues[key]?.done === true,
    count: holding.length,
    counts: countOpen(holding.map((e) => e.result)),
    releases: orderedReleases(holding.map((e) => e.card)),
    owners,
    items,
    evaluatedAt: now,
    simulatedDays: Math.max(0, ...holding.map((e) => days(e.simulatedDays))),
  };
}

/** Release list rows, in project version order. */
export function releaseRows(evaluated, versions) {
  const rows = [];
  for (const v of [...versions].sort((a, b) => a.order - b.order)) {
    const inRow = evaluated.filter(({ card }) => (card.releases ?? []).includes(v.name));
    if (inRow.length === 0) continue;
    const open = inRow.filter(({ result }) => !isClosed(result.state));
    const fixed = new Map();
    for (const { result } of inRow) {
      if (result.state === STATES.FIXED) fixed.set(result.fixedIn, (fixed.get(result.fixedIn) ?? 0) + 1);
    }
    rows.push({
      version: v.name,
      released: v.released === true,
      open: open.length,
      counts: countOpen(open.map((e) => e.result)),
      closed: {
        fixed: [...fixed].map(([version, count]) => ({ version, count })),
        withdrawn: inRow.filter(({ result }) => result.state === STATES.WITHDRAWN).length,
      },
    });
  }
  return rows;
}
