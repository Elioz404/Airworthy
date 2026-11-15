// The Teamwork Graph document of one card (layer 2), in neutral form; the graph adapter maps it
// to the `atlassian:document` object. A document can only be shown to everyone in the workspace
// (see docs/ARCHITECTURE.md, Teamwork Graph), so it is written only for projects that turned it on
// and never for an issue under a security level (graphSync.js), and it carries issue keys,
// versions, dates and states only: no summary, no customer note, no person. People open the
// defect in Jira, where Jira's own permissions apply, for the rest. Version names go in the title
// and in `labels`, so Search and Rovo find a document by release ("4.2 known issues").
import { GRAPH_LIMITS, STATES, SUPPORT_KINDS } from "../constants.js";
import { hashOf } from "../hash.js";
import { headerText, reasonParts, restsOnText, seenInText, stateLabel } from "./cardLines.js";
import { partsToText } from "./format.js";

const TZ = "UTC";
const DOC_FORMAT = 2; // bump when the text or the hashed fields change, so every card is sent again
const nobody = () => "someone";

/**
 * Defect first, then the issues it rests on; each key once, at most the documented number of
 * associations per object. Incoming bugs are counted in the text but not associated: their keys
 * are not read on the passes that publish, so whether they sit under a security level is unknown.
 */
export function graphAssociations(card) {
  const done = (card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.DONE).map((s) => s.key);
  return [...new Set([card.defect, ...done])].slice(0, GRAPH_LIMITS.MAX_ASSOCIATIONS);
}

const uniq = (list) => [...new Set(list.filter((v) => typeof v === "string" && v !== ""))];

/** Version names the card is about: releases, "also in", the planned fix version, fixed in. */
export function graphLabels(card, result) {
  const fixes = (card.restsOn ?? []).filter((s) => s.kind === SUPPORT_KINDS.FIX_IN).map((s) => s.version);
  return uniq([...(card.releases ?? []), ...(card.alsoIn ?? []), ...fixes, ...(result.state === STATES.FIXED ? [result.fixedIn] : [])]);
}

const SHORT_STATE = {
  [STATES.NO_OWNER]: "No owner yet",
  [STATES.HOLDING]: "Holding",
  [STATES.NEEDS_DECISION]: "Needs a decision",
  [STATES.CHECKING]: "Checking",
};

/** "Known issue in 4.2: PLN-4 · Holding"; a closed card reads "Known issue: PLN-4 · Fixed in 4.3". */
export function graphTitle(card, result) {
  const releases = uniq(card.releases ?? []);
  const where = releases.length ? ` in ${releases.join(", ")}` : "";
  const state = result.state === STATES.FIXED ? `Fixed in ${result.fixedIn}` : (SHORT_STATE[result.state] ?? "");
  return `Known issue${where}: ${card.defect}${state ? ` · ${state}` : ""}`;
}

function fixLine(card, result) {
  if (result.state === STATES.FIXED) return `Fixed in ${result.fixedIn}`;
  const fix = (card.restsOn ?? []).find((s) => s.kind === SUPPORT_KINDS.FIX_IN);
  return fix ? `Fix planned in ${fix.version}` : "No fix version";
}

/**
 * @returns {{id:string, defect:string, title:string, header:string, text:string, labels:string[],
 *   associations:string[], createdAt:string, hash:string}}
 */
export function knownIssueDocument(card, result, incomingKeys = []) {
  const associations = graphAssociations(card);
  const title = graphTitle(card, result);
  const labels = graphLabels(card, result);
  const vm = { ...result, releases: card.releases ?? [], alsoIn: card.alsoIn ?? [] };
  const reasons = (result.reasons ?? []).map((r) => partsToText(reasonParts(r, TZ), nobody));
  const lines = [
    `State: ${stateLabel(result.state, result, TZ)}`,
    card.owner ? "Owner: set on the card" : "Owner: no owner yet",
    `Rests on: ${restsOnText(card.restsOn ?? [], TZ) || "nothing"}`,
    `Fix: ${fixLine(card, result)}`,
    ...(reasons.length ? [`Why: ${reasons.join("; ")}`] : []),
    ...(incomingKeys.length ? [seenInText(incomingKeys.length)] : []),
    `Open ${card.defect} in Jira for the summary, the owner and the customer note.`,
  ];
  const hash = hashOf({
    format: DOC_FORMAT,
    card: result.hash,
    state: result.state,
    releases: vm.releases,
    alsoIn: vm.alsoIn,
    owned: Boolean(card.owner),
    incoming: incomingKeys.length,
    title,
    labels,
    associations,
  });
  return {
    id: card.id,
    defect: card.defect,
    title,
    header: headerText(vm, TZ),
    text: lines.join("\n"),
    labels,
    associations,
    createdAt: card.createdAt,
    hash,
  };
}
