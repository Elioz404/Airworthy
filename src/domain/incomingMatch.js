// Incoming-match rule (SPEC 8.4). Keyword similarity never creates a match.
import { MATCHED_BY } from "./constants.js";

const issueNumber = (key) => {
  const n = Number(String(key).slice(String(key).lastIndexOf("-") + 1));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};
const intersects = (a = [], b = []) => {
  const set = new Set(a);
  return b.some((x) => set.has(x));
};
const lowestDefect = (candidates) =>
  candidates.reduce((best, c) => (best === null || issueNumber(c.card.defect) < issueNumber(best.card.defect) ? c : best), null);

/**
 * Cards that could match `bug`, judged on stored card data only (link to the defect, or a shared
 * affected release), in the order matchIncoming prefers: linked first, then lowest defect
 * number. Evaluating them in this order, chunk by chunk, finds the same match as evaluating all.
 * @returns {object[]} cards
 */
export function incomingCandidates(bug, cards) {
  const linked = new Set((bug.links ?? []).map((l) => l.key));
  const rank = (c) => (linked.has(c.defect) ? 0 : 1);
  return cards
    .filter((c) => !c.withdrawn && c.defect !== bug.key && (linked.has(c.defect) || intersects(bug.affectsVersions, c.releases)))
    .sort((a, b) => rank(a) - rank(b) || issueNumber(a.defect) - issueNumber(b.defect));
}

/**
 * @param {{key:string, links:{key:string}[], components:string[], affectsVersions:string[]}} bug
 * @param {{card: {id:string, defect:string, releases:string[]}, defectComponents: string[]}[]} openCards
 *   only open cards (state not FIXED/WITHDRAWN)
 * @returns {{cardId:string, matchedBy:string} | null}
 */
export function matchIncoming(bug, openCards) {
  const candidates = openCards.filter((c) => c.card.defect !== bug.key);
  const linked = new Set((bug.links ?? []).map((l) => l.key));
  const byLink = lowestDefect(candidates.filter((c) => linked.has(c.card.defect)));
  if (byLink) return { cardId: byLink.card.id, matchedBy: MATCHED_BY.LINK };
  const structured = lowestDefect(
    candidates.filter(
      (c) => intersects(bug.components, c.defectComponents) && intersects(bug.affectsVersions, c.card.releases),
    ),
  );
  return structured ? { cardId: structured.card.id, matchedBy: MATCHED_BY.STRUCTURED } : null;
}
