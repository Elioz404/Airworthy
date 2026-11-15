// Every fixed value the rules and the surfaces share (SPEC 3, 4, 8, 9). Frozen, data only.

export const STATES = Object.freeze({
  NO_OWNER: "NO_OWNER",
  HOLDING: "HOLDING",
  NEEDS_DECISION: "NEEDS_DECISION",
  FIXED: "FIXED",
  WITHDRAWN: "WITHDRAWN",
  CHECKING: "CHECKING",
});

// JQL values of the `knownIssueState` alias (SPEC 3).
export const JQL_STATE = Object.freeze({
  NO_OWNER: "no-owner",
  HOLDING: "holding",
  NEEDS_DECISION: "needs-decision",
  FIXED: "fixed",
  WITHDRAWN: "withdrawn",
  CHECKING: "checking",
});

// Count keys of the open states in view models and text (SPEC 2.2, 2.4), and the orders they
// are listed in: state order for support issues, attention first for release rows.
export const COUNT_KEYS = Object.freeze({
  [STATES.HOLDING]: "holding",
  [STATES.NEEDS_DECISION]: "needsDecision",
  [STATES.NO_OWNER]: "noOwner",
  [STATES.CHECKING]: "checking",
});
const countKeysOf = (states) => Object.freeze(states.map((s) => COUNT_KEYS[s]));
export const COUNT_ORDER = countKeysOf([STATES.HOLDING, STATES.NEEDS_DECISION, STATES.NO_OWNER, STATES.CHECKING]);
export const ATTENTION_ORDER = countKeysOf([STATES.NEEDS_DECISION, STATES.NO_OWNER, STATES.CHECKING, STATES.HOLDING]);
export const zeroCounts = () => Object.fromEntries(COUNT_ORDER.map((k) => [k, 0]));

export const CLOSED_STATES = Object.freeze([STATES.FIXED, STATES.WITHDRAWN]);
export const isClosed = (state) => CLOSED_STATES.includes(state);

export const REASON_CODES = Object.freeze({
  LEFT_DONE: "left-done",
  FIX_MOVED: "fix-moved",
  RELEASED_WITHOUT_FIX: "released-without-fix",
  PAST_DUE: "past-due",
  UNREADABLE: "unreadable",
});

export const SUPPORT_KINDS = Object.freeze({ DONE: "done", FIX_IN: "fixIn", DUE: "due" });

export const ACTIONS = Object.freeze({
  BRING_FORWARD: "bring-forward",
  KEEP: "keep",
  WITHDRAW: "withdraw",
  OWN: "own",
});
// Actions a person can take from the decision bar (SPEC 9); "own" has its own button.
export const DECISION_ACTIONS = Object.freeze([ACTIONS.BRING_FORWARD, ACTIONS.KEEP, ACTIONS.WITHDRAW]);

export const ORIGINS = Object.freeze({ EXPLICIT: "explicit", SILENT_MOVE: "silent-move" });
export const MATCHED_BY = Object.freeze({ LINK: "link", STRUCTURED: "component+version" });
export const MOVE_CAUSE = Object.freeze({ MANUAL: "manual", RELEASE: "release" });

export const PROPERTY_KEYS = Object.freeze({
  KNOWN_ISSUE: "knownIssue",
  HOLDING_UP: "holdingUp",
  KNOWN_ISSUE_REF: "knownIssueRef",
});

// Pseudo actors with a fixed rendering (SPEC 2.5).
export const ACTORS = Object.freeze({ APP: "app:airworthy", EXAMPLE_SETUP: "app:example-setup" });

export const DONE_STATUS_NAME = "Done";
export const BUG_TYPE = "bug";

export const LIMITS = Object.freeze({
  GROUP_WINDOW_MS: 120_000, // SPEC 8.2
  INTENT_WINDOW_MS: 120_000, // app-assisted writes filtered from the detector (SPEC 9)
  DEFAULT_DUE_DAYS: 21, // SPEC 8.5
  KEEP_DUE_SHIFT_DAYS: 42, // SPEC 9
  DUE_HOUR_UTC: 17,
  MAX_SUPPORTS: 10,
  MAX_RELEASES: 10,
  MAX_NOTE_LENGTH: 500,
  MAX_VERSION_NAME: 255,
  MOVE_LOG_SIZE: 200,
  RECENT_RELEASES: 20,
  EVENT_MARKER_TTL_DAYS: 30,
  TIME_BUDGET_MS: 20_000,
  SAFETY_MARGIN_MS: 3_000, // long-running work stops this long before the Jira time budget ends
  KVS_BATCH: 20, // keys per KVS batch call
  RELEASE_LIST_CARDS: 200, // cards evaluated per project page load, newest first
  PRUNE_INTERVAL_MS: 86_400_000, // event markers and move rows are pruned at most once a day
  TRIGGER_CARD_BATCH: 25,
  MAX_POLICY_ENTRIES: 50,
});

// Answers of the Rovo agent actions (get_known_issues, before_you_touch): a few items and a
// small JSON body, far under the 5 MB action data limit, so the agent reads them whole.
// https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/
export const AGENT_LIMITS = Object.freeze({ MAX_ITEMS: 20, MAX_BYTES: 16_384, MAX_SUMMARY: 200 });

// Teamwork Graph writes (layer 2). Documented limits: at most 500 associations per object
// (https://developer.atlassian.com/platform/teamwork-graph/create-relationships/), 1-100 objects
// per setObjects call
// (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/set-objects/),
// 1-100 ids per deleteObjectsByExternalId call
// (https://developer.atlassian.com/platform/teamwork-graph/connector-reference/object-operations/delete-objects-by-external-id/).
export const GRAPH_LIMITS = Object.freeze({ MAX_ASSOCIATIONS: 500, OBJECTS_PER_CALL: 100, IDS_PER_DELETE: 100 });

export const DEFAULT_POLICY = Object.freeze({ labels: ["security", "data-loss"], components: [] });

export const DAY_MS = 86_400_000;

// "Advance clock" for the past-due example (SPEC 11): per-project simulated days, set from the
// Setup tab in these steps only and never beyond MAX_DAYS in total.
export const SIMULATED_CLOCK = Object.freeze({ STEPS_DAYS: Object.freeze([1, 7, 14]), MAX_DAYS: 60 });
