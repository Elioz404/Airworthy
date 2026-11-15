// The example project "Planner Web" (design notes). Data only, read by the example setup and clean up.
// Fictional company and people; owners are display labels, not Atlassian accounts.
import { LIMITS } from "../../domain/constants.js";

export const EXAMPLE_LABEL = "airworthy-example";

export const EXAMPLE_PROJECT = Object.freeze({ key: "PLN", name: "Planner Web" });

// Keys tried in order for the example project: a key Jira still holds (a project in the trash,
// or a renamed project) moves the example to the next one.
export const EXAMPLE_KEY_CANDIDATES = Object.freeze([EXAMPLE_PROJECT.key, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => EXAMPLE_PROJECT.key + n)]);

export const EXAMPLE_COMPONENTS = Object.freeze(["Google sync", "Outlook sync", "Recurring events", "Notifications"]);

// Released versions are released on the setup day (no back-dated dates).
export const EXAMPLE_VERSIONS = Object.freeze([
  { name: "4.1", released: true },
  { name: "4.2", released: true },
  { name: "4.3", released: false },
  { name: "4.4", released: false },
]);

// The terms every example card rests on: done <doneRef> · fixIn <fixIn> · due <setup day +
// dueDays, 17:00 UTC>. `doneRef` names an issue below; `fixIn` names a version above.
export const EXAMPLE_CARD_TERMS = Object.freeze({ doneRef: "workaround", fixIn: "4.3", dueDays: LIMITS.DEFAULT_DUE_DAYS });

// `ref` names an issue before Jira assigns its key. `card` describes the known issue the setup
// creates on that issue, resting on EXAMPLE_CARD_TERMS.
export const EXAMPLE_ISSUES = Object.freeze([
  { ref: "workaround", type: "Task", summary: "Sync retry job deduplicates and re-sends failed deliveries", done: true },
  {
    ref: "recurring",
    type: "Bug",
    summary: "Recurring meeting exceptions lost after re-sync",
    components: ["Recurring events"],
    affectsVersions: ["4.1"],
    fixVersions: ["4.3"],
    done: true,
    relatesTo: "workaround",
    card: { ownerLabel: "Luis P.", releases: ["4.1"] },
  },
  {
    ref: "google",
    type: "Bug",
    summary: "Google sync duplicates events after token refresh",
    components: ["Google sync"],
    affectsVersions: ["4.2"],
    fixVersions: ["4.3"],
    done: true,
    relatesTo: "workaround",
    card: {
      ownerLabel: "Ana R.",
      releases: ["4.2"],
      customerNote: "duplicates merge by themselves within 30 min; don't delete them.",
    },
  },
  {
    ref: "outlook",
    type: "Bug",
    summary: "Outlook invites re-sent after sync retry",
    components: ["Outlook sync"],
    affectsVersions: ["4.2"],
    fixVersions: ["4.3"],
    done: false,
    relatesTo: "workaround",
    card: { ownerLabel: "Ana R.", releases: ["4.2"] },
  },
  {
    ref: "reminder",
    type: "Bug",
    summary: "Reminder sent twice for all-day events",
    components: ["Notifications"],
    affectsVersions: [],
    fixVersions: ["4.3"],
    done: false,
    moveFix: { from: "4.3", to: "4.4" },
  },
]);

export const EXAMPLE_COUNTS = Object.freeze({
  projects: 1,
  versions: EXAMPLE_VERSIONS.length,
  issues: EXAMPLE_ISSUES.length,
});

export const exampleOwnerId = (label) => `example:${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
