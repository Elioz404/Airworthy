// Incoming-match rule. Keyword similarity never creates a match.
import { MATCHED_BY } from "./constants.js";

const issueNumber = (key) => {
  const n = Number(String(key).slice(String(key).lastIndexOf("-") + 1));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};
const intersects = (a = [], b = []) => {
  const set = new Set(a);
  return b.some((x) => set.has(x));
};
// Sort for display only. A smaller key is never evidence of a match.
export function incomingCandidates(bug, cards) {
  const linked = new Set((bug.links ?? []).map((l) => l.key));
  const rank = (c) => (linked.has(c.defect) ? 0 : 1);
  return cards
    .filter((c) => !c.withdrawn && c.defect !== bug.key && (linked.has(c.defect) || intersects(bug.affectsVersions, c.releases)))
    .sort((a, b) => rank(a) - rank(b) || issueNumber(a.defect) - issueNumber(b.defect));
}

// Only the strongest available evidence counts. Preserve ties for human review.
export function incomingOptions(bug, openCards) {
  const candidates = openCards.filter((c) => c.card.defect !== bug.key);
  const linked = new Set((bug.links ?? []).map((l) => l.key));
  const explicit = candidates.filter((c) => linked.has(c.card.defect));
  if (explicit.length) return explicit.map((c) => ({ cardId: c.card.id, matchedBy: MATCHED_BY.LINK }));
  return candidates
    .filter((c) => intersects(bug.components, c.defectComponents) && intersects(bug.affectsVersions, c.card.releases))
    .map((c) => ({ cardId: c.card.id, matchedBy: MATCHED_BY.STRUCTURED }));
}

export function matchIncoming(bug, openCards) {
  const options = incomingOptions(bug, openCards);
  return options.length === 1 ? options[0] : null;
}
