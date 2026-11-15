#!/usr/bin/env node
// Recomputes fixture hashes and compares them with test/fixtures/FROZEN.sha256.
// Exits 1 on any changed, missing or extra file.
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, FROZEN, compute, parse } from "./freeze.mjs";

const actual = compute();
const frozenPath = join(ROOT, FROZEN);

if (!existsSync(frozenPath)) {
  if (actual.size === 0) {
    console.log(`verify:frozen: no fixtures and no ${FROZEN} yet; nothing to verify.`);
    process.exit(0);
  }
  console.error(`verify:frozen: ${FROZEN} is missing but ${actual.size} fixture file(s) exist.`);
  console.error("Run: node scripts/freeze.mjs");
  process.exit(1);
}

let expected;
try {
  expected = parse(readFileSync(frozenPath, "utf8"));
} catch (e) {
  console.error(`verify:frozen: ${e.message}`);
  process.exit(1);
}

const problems = [];
for (const [p, h] of expected) {
  if (!actual.has(p)) problems.push(`MISSING  ${p} (listed in ${FROZEN}, not on disk)`);
  else if (actual.get(p) !== h) problems.push(`CHANGED  ${p} (expected ${h}, got ${actual.get(p)})`);
}
for (const p of actual.keys()) {
  if (!expected.has(p)) problems.push(`EXTRA    ${p} (on disk, not in ${FROZEN})`);
}

if (problems.length) {
  console.error(`verify:frozen: ${problems.length} problem(s); frozen fixtures must not change.`);
  for (const l of problems) console.error("  " + l);
  process.exit(1);
}
console.log(`verify:frozen: ok (${actual.size} file(s) match ${FROZEN}).`);
