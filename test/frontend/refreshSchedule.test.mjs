import { test } from "node:test";
import assert from "node:assert/strict";
import { createRefreshSchedule, isOtherIssue } from "../../src/frontend/shared/refreshSchedule.js";

// Fake clock with manual timers.
function harness(opts = {}) {
  let t = 0;
  const timers = new Map();
  let nextId = 1;
  const runs = [];
  const s = createRefreshSchedule({
    run: () => runs.push(t),
    now: () => t,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: t + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    debounceMs: 1000,
    minIntervalMs: 30000,
    ...opts,
  });
  const advance = (ms) => {
    t += ms;
    for (const [id, tm] of [...timers]) {
      if (tm.at <= t) {
        timers.delete(id);
        tm.fn();
      }
    }
  };
  return { s, runs, advance, timers };
}

test("a burst of issue events gives one refetch after the debounce", () => {
  const { s, runs, advance } = harness();
  s.issueChanged();
  advance(500);
  s.issueChanged();
  advance(500);
  s.issueChanged();
  assert.equal(runs.length, 0);
  advance(999);
  assert.equal(runs.length, 0);
  advance(1);
  assert.deepEqual(runs, [2000]);
});

test("issue events are not limited by the focus interval", () => {
  const { s, runs, advance } = harness();
  s.issueChanged();
  advance(1000);
  s.issueChanged();
  advance(1000);
  assert.equal(runs.length, 2);
});

test("regaining focus refetches only after the minimum interval", () => {
  const { s, runs, advance } = harness();
  s.regained();
  assert.equal(runs.length, 0, "just opened: the first load is recent");
  advance(29999);
  s.regained();
  assert.equal(runs.length, 0);
  advance(1);
  s.regained();
  assert.equal(runs.length, 1);
  s.regained();
  assert.equal(runs.length, 1, "a second focus right after does nothing");
});

test("a manual refetch restarts the interval", () => {
  const { s, runs, advance } = harness();
  advance(40000);
  s.ran();
  advance(10000);
  s.regained();
  assert.equal(runs.length, 0);
  advance(20000);
  s.regained();
  assert.equal(runs.length, 1);
});

test("focus while a debounced refetch is pending does not add another", () => {
  const { s, runs, advance } = harness();
  advance(60000);
  s.issueChanged();
  s.regained();
  assert.equal(runs.length, 0);
  advance(1000);
  assert.equal(runs.length, 1);
});

test("nothing is scheduled without an event: no polling", () => {
  const { s, runs, advance, timers } = harness();
  advance(10 * 60000);
  assert.equal(runs.length, 0);
  assert.equal(timers.size, 0);
  assert.equal(s.pending, false);
});

test("stop cancels the pending refetch and ignores later calls", () => {
  const { s, runs, advance, timers } = harness();
  s.issueChanged();
  s.stop();
  assert.equal(timers.size, 0);
  advance(60000);
  s.issueChanged();
  s.regained();
  advance(60000);
  assert.equal(runs.length, 0);
});

test("isOtherIssue only rejects events that name a different issue", () => {
  assert.equal(isOtherIssue({ issueId: "10001" }, "10001"), false);
  assert.equal(isOtherIssue({ issueId: 10001 }, "10001"), false);
  assert.equal(isOtherIssue({ issueId: "10002" }, "10001"), true);
  assert.equal(isOtherIssue({}, "10001"), false);
  assert.equal(isOtherIssue(undefined, "10001"), false);
  assert.equal(isOtherIssue({ issueId: "10002" }, undefined), false);
});

test("after the view refetched by other means, the echo of its own writes is ignored", () => {
  const { s, runs, advance } = harness({ echoMs: 8000 });
  s.issueChanged(); // an event already pending when the decision lands
  s.ran(); // the card was read again after the decision
  advance(2000);
  assert.equal(runs.length, 0, "the pending timer is cancelled");
  s.issueChanged(); // fix version echo
  advance(3000);
  s.issueChanged(); // comment echo, more than a debounce later
  advance(2000);
  assert.equal(runs.length, 0, "no fetch inside the window");
  advance(2000);
  s.issueChanged(); // a later change by someone else
  advance(1000);
  assert.equal(runs.length, 1);
});
