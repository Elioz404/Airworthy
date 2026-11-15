// Plain-text lines for the Rovo agent actions (SPEC Layer 2). The agent has no UI renderer, so
// the action answers carry finished text built from the same card lines the UI uses. Times are
// UTC: an action receives no time zone. The app has no user-read scope, so a person is named by
// the stored example label, as "you" when it is the person asking, or by a pointer to the card.
import { COUNT_KEYS, COUNT_ORDER, STATES } from "../constants.js";
import { breakdownFragments, joinReleases, knownIssues, partsToText, personPart, plural } from "./format.js";
import { headerText, reasonParts, restsOnText, stateLabel } from "./cardLines.js";

export const AGENT_TZ = "UTC";

const nameFor = (callerId, fallback) => (id) => (id === callerId ? "you" : fallback);

/** The owner of a card as text, or null when it has no owner. */
export function ownerText(card, callerId) {
  if (!card.owner) return null;
  return partsToText([personPart(card.owner, card.ownerLabel ?? null)], nameFor(callerId, `the owner shown on ${card.defect}`));
}

export const stateText = (result) => stateLabel(result.state, result, AGENT_TZ);
export const restsOnAgentText = (restsOn) => restsOnText(restsOn ?? [], AGENT_TZ);
export const reasonTexts = (reasons, callerId) =>
  (reasons ?? []).map((r) => partsToText(reasonParts(r, AGENT_TZ), nameFor(callerId, "someone")));

/** "Known issue in 4.2 · Holding" for a card and its result. */
export const cardHeaderText = (card, result) =>
  headerText({ ...result, releases: card.releases ?? [], alsoIn: card.alsoIn ?? [] }, AGENT_TZ);

export const nothingRestsText = (key) => `Nothing rests on ${key}.`;
export const itselfText = (key, header) => `${key} is a known issue itself: "${header}".`;

/**
 * "Holding up 3 known issues in 4.1 and 4.2; owners Ana R. and Luis P.; moving it out of Done
 * asks them to decide."
 */
export function holdingUpText({ key, count, counts, releases, keyDone, owners, noOwnerKeys }) {
  const mixed = counts[COUNT_KEYS[STATES.HOLDING]] !== count;
  const parts = [`Holding up ${knownIssues(count)} in ${joinReleases(releases)}`];
  if (mixed) parts[0] += ` (${breakdownFragments(counts, COUNT_ORDER).join(" · ")})`;
  if (owners.length) parts.push(`${plural(owners.length, "owner", "owners")} ${joinReleases(owners)}`);
  if (noOwnerKeys.length) parts.push(`${joinReleases(noOwnerKeys)} ${plural(noOwnerKeys.length, "has", "have")} no owner yet`);
  parts.push(keyDone ? "moving it out of Done asks them to decide." : `${key} is not in Done, so they need a decision now.`);
  return parts.join("; ");
}

export const noKnownIssuesText = (scope) => `No known issues found for ${scope}.`;
export const moreText = (n) => `${n} more not shown. Open Known issues by release in the project for the full list.`;
export const notFoundText = (what) =>
  what ? `Not found: ${what}. It does not exist, or you can't see it in Jira.` : "Not found.";
export const INVALID_KNOWN_ISSUES_TEXT =
  "Give one of: an issue key such as ABC-123; a version name with a project key; or a component name with a project key.";
export const INVALID_ISSUE_KEY_TEXT = "Give an issue key such as ABC-123.";
export const UNAVAILABLE_TEXT = "Airworthy could not read Jira just now. Open the issue in Jira to see its card, or try again.";
