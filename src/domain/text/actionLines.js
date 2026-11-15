// Preview, comment, release-list and move-log lines (SPEC 2.4, 8.2, 9, 11.2).
import { ACTIONS, ATTENTION_ORDER, COUNT_KEYS, STATES } from "../constants.js";
import { COMMENT_KINDS } from "../decisions.js";
import { breakdownFragments, hhmm, knownIssues, personPart } from "./format.js";
import { restsOnText } from "./cardLines.js";

// "Will change: ..." (SPEC 9).
export function previewParts(preview, tz) {
  const D = preview.key;
  switch (preview.action) {
    case ACTIONS.BRING_FORWARD:
      return [
        preview.to === null
          ? `Will change: ${D} Fix version → ${preview.from}`
          : `Will change: ${D} Fix version ${preview.to} → ${preview.from}`,
      ];
    case ACTIONS.KEEP:
      return [`Will change: ${D} terms → ${restsOnText(preview.restsOn, tz)} · owner `, personPart(preview.owner)];
    case ACTIONS.WITHDRAW:
      return [`Will change: ${D} known issue → withdrawn`];
    case ACTIONS.OWN:
      return [`Will change: ${D} owner → `, personPart(preview.owner), ` · rests on ${restsOnText(preview.restsOn, tz)}`];
    default:
      return [];
  }
}

// Decision comments on the defect. Dates in comments render in UTC.
export function commentParts(message) {
  if (message.kind === COMMENT_KINDS.WITHDRAWN) return ["Known issue withdrawn by ", personPart(message.actor)];
  return ["Known issue terms changed by ", personPart(message.actor), `: ${restsOnText(message.restsOn, "UTC")}`];
}

export const bringForwardDisabledText = (version) => `${version} is already released`;
export const POLICY_BLOCKED_TEXT = "Can't be shipped as a known issue under your policy.";
export const RECOMPUTED_TEXT = "Recomputed: the stored state didn't match";

// Release list rows (SPEC 2.4).
// `row` = {version, released, open, counts, closed: {fixed: [{version, count}], withdrawn: n}}.
export function releaseRowText(row) {
  const allHolding = row.counts[COUNT_KEYS[STATES.HOLDING]] === row.open && row.open > 0;
  const openFrags = allHolding ? ["holding"] : breakdownFragments(row.counts, ATTENTION_ORDER);
  const closedFrags = [
    ...row.closed.fixed.map((f) => `${f.count} fixed in ${f.version}`),
    row.closed.withdrawn > 0 ? `${row.closed.withdrawn} withdrawn` : null,
  ].filter(Boolean);
  const summary = [...openFrags, ...closedFrags].join(" · ");
  const head = row.released ? `${row.version} · ${knownIssues(row.open)}` : `${row.version} · upcoming`;
  return summary ? `${head} · ${summary}` : head;
}
export const releaseFooterText = (iso, tz) => `as of ${hhmm(iso, tz)} · computed when you open it`;
export const releaseListPartialText = (shown, total) => `Counting the ${shown} newest of ${knownIssues(total)}`;

// Move log (SPEC 8.2): "30 moved out of 4.3 by Sam at 14:02 · no owner yet".
export function moveLogParts(entry, tz) {
  const tail = entry.noOwnerCount > 0 ? " · no owner yet" : "";
  return [`${entry.keys.length} moved out of ${entry.version} by `, personPart(entry.actor), ` at ${hhmm(entry.firstAt, tz)}${tail}`];
}

// Example setup (SPEC 11.2).
export function setupPreviewText(counts) {
  return `Will create: ${counts.projects} project, ${counts.versions} versions, ${counts.issues} issues`;
}
export const exampleKeyTakenText = (key) =>
  `A project with key ${key} already exists on this site. Rename or remove it, then set up the example again.`;
export const cleanupResultText = (left) => (left === 0 ? "Nothing left behind" : `${left} example items could not be removed`);

// "Advance clock" (SPEC 11): the badge every card and the release list show while a project's
// clock is moved forward, and the Setup lines around the control.
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
export const simulatedBadgeText = (n) => `SIMULATED +${days(n)}`;
export const advanceStepText = (n) => `+${days(n)}`;
/** Names the project the clock belongs to (it is kept per project) when its key is known. */
export const clockStatusText = (n, projectKey = null) => {
  const subject = projectKey ? `This project (${projectKey})` : "This project";
  return n > 0 ? `${subject} is evaluated ${days(n)} ahead of the real clock.` : `${subject} uses the real clock.`;
};
export const CLOCK_HELP_TEXT =
  "Moves this project's clock forward to show what happens when a due date passes with nobody touching anything. Only evaluation moves: times written to Jira stay real.";
export const clockLimitText = (max) => `The clock can't move more than ${days(max)} ahead. Reset it first.`;
export const FORBIDDEN_PROJECT_TEXT = "You need Administer project permission on this project to change this.";

// Setup: Teamwork Graph connection (layer 2).
export const graphStatusText = (connected) => `Teamwork Graph: ${connected ? "connected" : "not connected"}`;
export const GRAPH_CONNECT_STEP_TEXT =
  "To connect, an organization admin opens Atlassian Administration > Apps > the site > Connected apps > Airworthy > Connections and selects Connect. Without a connection the app works as before.";
export const GRAPH_VISIBILITY_TEXT =
  "Everyone in the organization can find what is written to the Teamwork Graph in Search and Rovo, including people who can't open this project in Jira. So it is off until a project admin turns it on here, and even then a known issue is left out when its bug or an issue it rests on has an issue security level, or when the bug has a label or component from the policy above. What is written holds issue keys, versions, dates and states only; the summary, owner and customer note stay in Jira.";
export const graphPublishingText = (on) =>
  on ? "This project's known issues are written to the Teamwork Graph." : "This project's known issues are not written to the Teamwork Graph.";
export const GRAPH_ON_NEXT_TEXT = "They are written within five minutes, on the next scheduled update.";
