// Pure rules beyond evaluate: terms, policy, incoming match, grouping, decisions, text rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { proposeTerms, prefillKeepTerms } from "../../src/domain/terms.js";
import { isBlockedByPolicy } from "../../src/domain/policy.js";
import { matchIncoming } from "../../src/domain/incomingMatch.js";
import { groupMove } from "../../src/domain/moveLog.js";
import { planDecision, EFFECTS } from "../../src/domain/decisions.js";
import { ACTIONS } from "../../src/domain/constants.js";
import { breakdownFragments, hhmm, joinReleases, mmmd } from "../../src/domain/text/format.js";

const versions = [
  { name: "4.1", released: true, releaseDate: "2026-10-01", order: 0 },
  { name: "4.2", released: true, releaseDate: "2026-11-01", order: 1 },
  { name: "4.3", released: false, releaseDate: "2026-12-10", order: 2 },
  { name: "4.4", released: false, releaseDate: null, order: 3 },
];

test("proposed due date uses the fix version's release date at 17:00 UTC", () => {
  const out = proposeTerms({ links: [], fixVersions: ["4.4", "4.3"], affectsVersions: ["4.1", "4.2"] }, versions, "2026-11-14T08:00:00Z");
  assert.deepEqual(out.restsOn, [
    { kind: "fixIn", version: "4.3" },
    { kind: "due", at: "2026-12-10T17:00:00Z" },
  ]);
  assert.deepEqual(out.releases, ["4.2"]);
  const noAffects = proposeTerms({ links: [], fixVersions: [], affectsVersions: [] }, versions, "2026-11-14T08:00:00Z");
  assert.deepEqual(noAffects.releases, ["4.3"]);
});

test("keep prefill: fix to the earliest unreleased fix version, due +42 days, done kept", () => {
  const out = prefillKeepTerms(
    [{ kind: "done", key: "PLN-7" }, { kind: "fixIn", version: "4.3" }, { kind: "due", at: "2026-12-04T17:00:00Z" }],
    ["4.4"],
    versions,
  );
  assert.deepEqual(out, [{ kind: "done", key: "PLN-7" }, { kind: "fixIn", version: "4.4" }, { kind: "due", at: "2027-01-15T17:00:00Z" }]);
});

test("policy is case-insensitive over labels and components", () => {
  const policy = { labels: ["security"], components: ["Billing"] };
  assert.deepEqual(isBlockedByPolicy({ labels: ["SECURITY"], components: [] }, policy), { blocked: true, by: "label", value: "SECURITY" });
  assert.equal(isBlockedByPolicy({ labels: [], components: ["billing"] }, policy).by, "component");
  assert.equal(isBlockedByPolicy({ labels: ["ui"], components: [] }, policy).blocked, false);
});

test("incoming match never matches the bug to its own card and refuses ambiguous matches", () => {
  const c = (defect) => ({ card: { id: defect, defect, releases: ["4.2"] }, defectComponents: ["G"] });
  const bug = { key: "PLN-1000", links: [], components: ["G"], affectsVersions: ["4.2"] };
  assert.equal(matchIncoming(bug, [c("PLN-212"), c("PLN-1000"), c("PLN-99")]), null);
  assert.equal(matchIncoming(bug, [c("PLN-1000"), c("PLN-99")]).cardId, "PLN-99");
});

test("grouping never mutates the log and keeps keys unique", () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom("PLN-1", "PLN-2", "PLN-3"), { maxLength: 20 }), (keys) => {
      let log = [];
      keys.forEach((key, i) => {
        const before = JSON.stringify(log);
        const next = groupMove(log, { actor: "a", version: "4.3", key, at: `2026-11-14T14:00:${String(i).padStart(2, "0")}Z` }, []);
        assert.equal(JSON.stringify(log), before);
        log = next;
      });
      assert.ok(log.length <= 1);
      if (log[0]) assert.equal(new Set(log[0].keys).size, log[0].keys.length);
    }),
  );
});

test("every decision plan has at most two Jira writes, Jira writes first", () => {
  const card = { id: "c", defect: "D-1", owner: "o", withdrawn: false, restsOn: [{ kind: "fixIn", version: "4.3" }] };
  const result = { state: "NEEDS_DECISION", reasons: [{ code: "fix-moved", from: "4.3", to: "4.4", actor: null, at: null }] };
  const jiraTypes = new Set([EFFECTS.SET_FIX_VERSIONS, EFFECTS.ADD_COMMENT]);
  for (const action of [ACTIONS.BRING_FORWARD, ACTIONS.KEEP, ACTIONS.WITHDRAW]) {
    const plan = planDecision(action, { card, result, actor: "me", now: "2026-11-14T00:00:00Z", terms: card.restsOn, isReleased: () => false });
    const kinds = plan.effects.map((e) => jiraTypes.has(e.type));
    assert.ok(kinds.filter(Boolean).length <= 2, action);
    assert.deepEqual(kinds, [...kinds].sort((a, b) => b - a), `${action}: Jira writes come first`);
  }
  assert.deepEqual(planDecision("drop-table", { card, result }), { error: "unknown-action" });
});

test("text rules: joins, breakdown, viewer time zone", () => {
  assert.equal(joinReleases(["4.1"]), "4.1");
  assert.equal(joinReleases(["4.1", "4.2"]), "4.1 and 4.2");
  assert.equal(joinReleases(["4.1", "4.2", "4.3"]), "4.1, 4.2 and 4.3");
  assert.deepEqual(breakdownFragments({ holding: 2, needsDecision: 1, noOwner: 0 }, ["holding", "needsDecision", "noOwner"]), [
    "2 holding",
    "1 needs a decision",
  ]);
  assert.equal(hhmm("2026-11-14T23:30:00Z", "UTC"), "23:30");
  assert.equal(hhmm("2026-11-14T23:30:00Z", "Asia/Tokyo"), "08:30");
  assert.equal(mmmd("2026-12-04T17:00:00Z", "Pacific/Kiritimati"), "Dec 5");
  assert.equal(hhmm("garbage"), "--:--");
});
