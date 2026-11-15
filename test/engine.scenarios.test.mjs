// Runs every unit scenario (test/fixtures/scenarios, SPEC 6) through evaluate().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate } from "../src/domain/evaluate.js";

const DIR = fileURLToPath(new URL("./fixtures/scenarios/", import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();

test("scenario folder is not empty", () => {
  assert.ok(files.length > 0);
});

for (const f of files) {
  const s = JSON.parse(readFileSync(join(DIR, f), "utf8"));
  test(`${s.id} ${s.title}`, () => {
    const out = evaluate(s.card, s.world, s.now);
    const got = { state: out.state, reasons: out.reasons };
    if ("fixedIn" in out) got.fixedIn = out.fixedIn;
    const want = { state: s.expect.state, reasons: s.expect.reasons };
    if (s.expect.fixedIn !== undefined) want.fixedIn = s.expect.fixedIn;
    assert.deepStrictEqual(got, want);
    assert.equal(out.evaluatedAt, s.now);
    assert.match(out.hash, /^[0-9a-f]{64}$/);
    assert.equal(evaluate(s.card, s.world, s.now).hash, out.hash, "hash is stable across runs");
  });
}
