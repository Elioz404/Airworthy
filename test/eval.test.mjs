// `npm run eval` (design notes): Airworthy matches every step of the seven battery cases, and the
// naive rule chain's per-case outcomes (full and states only) stay what they were when measured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runEval, formatReport, summaryLines } from "../scripts/eval.mjs";

const results = await runEval();

test("Airworthy matches every step of all seven battery cases", () => {
  assert.equal(results.length, 7);
  for (const r of results) assert.equal(r.airworthy.correct, true, `${r.id}: ${r.airworthy.diffs.join("; ")}`);
});

test("the naive rule chain's outcome per case is stable", () => {
  const outcome = Object.fromEntries(results.map((r) => [r.id, { correct: r.rules.correct, firstFailingStep: r.rules.firstFailingStep }]));
  assert.deepEqual(outcome, {
    "B-1": { correct: false, firstFailingStep: 3 },
    "B-2": { correct: false, firstFailingStep: 1 },
    "B-3": { correct: false, firstFailingStep: 1 },
    "B-4": { correct: false, firstFailingStep: 2 },
    "B-5": { correct: false, firstFailingStep: 3 },
    "B-6": { correct: false, firstFailingStep: 2 },
    "B-7": { correct: true, firstFailingStep: null },
  });
});

test("the naive rule chain's states-only outcome and the label of each miss are stable", () => {
  const outcome = Object.fromEntries(
    results.map((r) => [r.id, { stateOnly: r.rulesStateOnly.correct, kind: r.rules.firstFailingKind, firstWrongStep: r.rules.firstWrongStep }]),
  );
  assert.deepEqual(outcome, {
    "B-1": { stateOnly: false, kind: "wrong", firstWrongStep: 3 },
    "B-2": { stateOnly: true, kind: "missing feature", firstWrongStep: null },
    "B-3": { stateOnly: false, kind: "missing feature", firstWrongStep: 4 },
    "B-4": { stateOnly: false, kind: "missing feature", firstWrongStep: null },
    "B-5": { stateOnly: false, kind: "wrong", firstWrongStep: 3 },
    "B-6": { stateOnly: false, kind: "wrong", firstWrongStep: 2 },
    "B-7": { stateOnly: true, kind: null, firstWrongStep: null },
  });
});

test("the report ends with the two measured summary lines", () => {
  const lines = formatReport(results).split("\n");
  assert.deepEqual(lines.slice(-2), [
    "Naive rule chain: 1/7 · Airworthy: 7/7",
    "States only (card states and JQL count): naive rule chain 2/7 · Airworthy 7/7",
  ]);
  assert.deepEqual(summaryLines(results), lines.slice(-2));
});

test("with the reconcile on clockAdvance only, Airworthy misses B-6 step 2 (the five-minute gap)", async () => {
  const clockOnly = await runEval(undefined, { reconcile: "clock" });
  const missed = clockOnly.filter((r) => !r.airworthy.correct).map((r) => [r.id, r.airworthy.firstFailingStep]);
  assert.deepEqual(missed, [["B-6", 2]]);
});

test("with fixed bugs out of R1/R2 scope, B-3 passes on states only (3/7), full score unchanged", async () => {
  const variant = await runEval(undefined, { fixedInScope: false });
  assert.equal(variant.filter((r) => r.rules.correct).length, 1);
  assert.deepEqual(variant.filter((r) => r.rulesStateOnly.correct).map((r) => r.id), ["B-2", "B-3", "B-7"]);
});
