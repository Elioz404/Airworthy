#!/usr/bin/env node
// `npm run eval` (SPEC 7): runs the seven battery cases against the naive rule chain
// (scripts/eval/naiveRules.mjs, the pre-registered baseline of
// test/fixtures/battery/naive-rules.md) and against the Airworthy application replayed on
// in-memory fakes (scripts/eval/airworthyReplay.mjs). A case counts only when every step
// matches its expectations.
//
// Two scores are printed side by side:
// - full: every field a step expects (SPEC 7.2 plus holdingUpOwners);
// - states only: card states and jqlNeedsDecisionCount only. Part of the chain's full-score
//   misses are on things naive-rules.md defines it never to have (no rule writes holdingUp,
//   lists owners, matches an incoming bug, groups the audit log or creates a card); the second
//   score leaves those fields out.
// Each case the chain misses is labelled by what differs at its first failing step: "missing
// feature" (only fields or cards the chain has no rule for) or "wrong" (a state or count it
// does keep). The first step where it is wrong is shown too.
//
// Usage:
//   node scripts/eval.mjs                      # both scores
//   node scripts/eval.mjs --state-only         # the states-only score alone
//   node scripts/eval.mjs --reconcile clock    # Airworthy's reconcile runs on clockAdvance only
//   node scripts/eval.mjs --fixed-out-of-scope # R1/R2 leave bugs already fixed alone (the
//                                              # other reading of naive-rules.md, see naiveRules.mjs)
//
// By default the replay runs the scheduled reconcile after every step (SPEC 7.1). In production
// it is a scheduled trigger every five minutes (manifest.yml, reconcile-schedule), so a value
// edited by REST stays wrong for up to that interval; `--reconcile clock` measures that variant.
// Exits 1 if Airworthy misses any case in the default run.
import { fileURLToPath } from "node:url";
import { loadBattery, compareStepDetailed, isMissingFeature } from "./eval/battery.mjs";
import { runNaiveRules } from "./eval/naiveRules.mjs";
import { runAirworthy } from "./eval/airworthyReplay.mjs";

function score(battery, observations, { compareReasons, stateOnly }) {
  const given = new Set(battery.initial.cards.map((c) => c.id));
  let first = null;
  let firstWrong = null;
  for (const [i, step] of battery.steps.entries()) {
    const diffs = compareStepDetailed(step.expect, observations[i], { compareReasons, stateOnly });
    if (!diffs.length) continue;
    if (!first) first = { step: i + 1, diffs };
    const wrong = diffs.filter((d) => !isMissingFeature(d, given));
    if (!firstWrong && wrong.length) firstWrong = { step: i + 1, diffs: wrong };
  }
  return {
    correct: first === null,
    firstFailingStep: first?.step ?? null,
    diffs: first?.diffs.map((d) => d.text) ?? [],
    // what differs at the first failing step: only things the chain has no rule for, or not
    firstFailingKind: first ? (first.diffs.every((d) => isMissingFeature(d, given)) ? "missing feature" : "wrong") : null,
    firstWrongStep: firstWrong?.step ?? null,
    firstWrongDiffs: firstWrong?.diffs.map((d) => d.text) ?? [],
  };
}

/**
 * @param {object[]} battery
 * @param {{reconcile?: "every-step"|"clock", fixedInScope?: boolean}} options: reconcile goes to the
 *   Airworthy replay, fixedInScope to the rule chain
 * @returns {Promise<{id, title, steps, rules, rulesStateOnly, airworthy, airworthyStateOnly}[]>}
 */
export async function runEval(battery = loadBattery(), { reconcile = "every-step", fixedInScope = true } = {}) {
  const results = [];
  for (const c of battery) {
    const ruleObs = runNaiveRules(c, { fixedInScope });
    const awObs = await runAirworthy(c, { reconcile });
    results.push({
      id: c.id,
      title: c.title,
      steps: c.steps.length,
      rules: score(c, ruleObs, { compareReasons: false, stateOnly: false }),
      rulesStateOnly: score(c, ruleObs, { compareReasons: false, stateOnly: true }),
      airworthy: score(c, awObs, { compareReasons: true, stateOnly: false }),
      airworthyStateOnly: score(c, awObs, { compareReasons: true, stateOnly: true }),
    });
  }
  return results;
}

const count = (results, key) => results.filter((r) => r[key].correct).length;

/** The two published lines, from measured results. */
export function summaryLines(results) {
  const n = results.length;
  return [
    `Naive rule chain: ${count(results, "rules")}/${n} · Airworthy: ${count(results, "airworthy")}/${n}`,
    `States only (card states and JQL count): naive rule chain ${count(results, "rulesStateOnly")}/${n} · Airworthy ${count(results, "airworthyStateOnly")}/${n}`,
  ];
}

export function formatReport(results, { stateOnly = false, reconcile = "every-step", fixedInScope = true } = {}) {
  const yes = (b) => (b ? "yes" : "no");
  const dash = (v) => (v === null || v === undefined ? "-" : String(v));
  const header = stateOnly
    ? ["case", "steps", "rules, states only", "Airworthy, states only", "rules first failing step"]
    : ["case", "steps", "rules", "rules, states only", "Airworthy", "rules first failing step", "what differs there", "rules first wrong step"];
  const row = (r) =>
    stateOnly
      ? [r.id, String(r.steps), yes(r.rulesStateOnly.correct), yes(r.airworthyStateOnly.correct), dash(r.rulesStateOnly.firstFailingStep)]
      : [r.id, String(r.steps), yes(r.rules.correct), yes(r.rulesStateOnly.correct), yes(r.airworthy.correct), dash(r.rules.firstFailingStep), dash(r.rules.firstFailingKind), dash(r.rules.firstWrongStep)];
  const rows = [header, ...results.map(row)];
  const widths = rows[0].map((_, i) => Math.max(...rows.map((x) => x[i].length)));
  const line = (x) => x.map((cell, i) => cell.padEnd(widths[i])).join("  ").trimEnd();
  const out = [line(rows[0]), widths.map((w) => "-".repeat(w)).join("  "), ...rows.slice(1).map(line), ""];
  const sections = stateOnly
    ? [["Rules, states only", "rulesStateOnly"], ["Airworthy, states only", "airworthyStateOnly"]]
    : [["Rules", "rules"], ["Airworthy", "airworthy"]];
  for (const [who, key] of sections) {
    const failing = results.filter((r) => !r[key].correct);
    if (!failing.length) continue;
    out.push(`${who}, first difference per case:`);
    for (const r of failing) {
      out.push(`  ${r.id} step ${r[key].firstFailingStep} (${r[key].firstFailingKind}): ${r[key].diffs.join("; ")}`);
      if (r[key].firstWrongStep !== null && r[key].firstWrongStep !== r[key].firstFailingStep)
        out.push(`  ${r.id} first wrong at step ${r[key].firstWrongStep}: ${r[key].firstWrongDiffs.join("; ")}`);
    }
    out.push("");
  }
  out.push(
    "Baseline: the pre-registered, deliberately simple rule chain of test/fixtures/battery/naive-rules.md,",
    "not the best a team could build by hand. A score says how that chain does, nothing more.",
    reconcile === "clock"
      ? "Airworthy's reconcile ran on clockAdvance only, not after every step."
      : "Airworthy's scheduled reconcile ran after every step (SPEC 7.1); in production it runs every five minutes.",
    ...(fixedInScope ? [] : ["Rule chain variant: R1/R2 leave bugs already fixed alone."]),
    "",
  );
  const [full, states] = summaryLines(results);
  out.push(...(stateOnly ? [states] : [full, states]));
  return out.join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const stateOnly = args.includes("--state-only");
  const r = args.indexOf("--reconcile");
  const reconcile = r >= 0 && args[r + 1] === "clock" ? "clock" : "every-step";
  const fixedInScope = !args.includes("--fixed-out-of-scope");
  const results = await runEval(loadBattery(), { reconcile, fixedInScope });
  console.log(formatReport(results, { stateOnly, reconcile, fixedInScope }));
  if (reconcile === "every-step" && results.some((x) => !x.airworthy.correct)) process.exit(1);
}
