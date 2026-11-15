// Structural validation of the frozen fixtures (the scenario and battery formats).
// No engine is involved: this only checks that every file parses and carries the
// required top-level fields with the right shapes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FIX = fileURLToPath(new URL("./fixtures/", import.meta.url));
const STATES = ["NO_OWNER", "HOLDING", "NEEDS_DECISION", "FIXED", "WITHDRAWN", "CHECKING"];
const KINDS = ["done", "fixIn", "due"];
const CODES = ["left-done", "fix-moved", "released-without-fix", "past-due", "unreadable"];
const EVENTS = [
  "transition", "fixVersionChange", "release", "createIssue", "bulkMove", "propertyTamper",
  "clockAdvance",
];
const ORIGINS = ["explicit", "silent-move"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isIso = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

function jsonFiles(dir) {
  const abs = join(FIX, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({ name: `${dir}/${f}`, path: join(abs, f) }));
}

function load(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function checkCard(c, where, { system = false } = {}) {
  assert.ok(isObj(c), `${where}: card must be an object`);
  if (system) assert.equal(typeof c.id, "string", `${where}: card.id must be a string`);
  assert.equal(typeof c.defect, "string", `${where}: card.defect must be a string`);
  assert.ok(c.owner === null || typeof c.owner === "string", `${where}: card.owner string|null`);
  assert.ok(ORIGINS.includes(c.origin), `${where}: card.origin must be one of ${ORIGINS}`);
  assert.equal(typeof c.withdrawn, "boolean", `${where}: card.withdrawn must be boolean`);
  assert.ok(Array.isArray(c.restsOn), `${where}: card.restsOn must be an array`);
  c.restsOn.forEach((s, i) => {
    const w = `${where}: restsOn[${i}]`;
    assert.ok(isObj(s) && KINDS.includes(s.kind), `${w}.kind must be one of ${KINDS}`);
    if (s.kind === "done") assert.equal(typeof s.key, "string", `${w}.key must be a string`);
    if (s.kind === "fixIn") assert.equal(typeof s.version, "string", `${w}.version must be a string`);
    if (s.kind === "due") assert.ok(isIso(s.at), `${w}.at must be an ISO instant`);
  });
  if (system && c.releases !== undefined) {
    assert.ok(Array.isArray(c.releases), `${where}: card.releases must be an array`);
  }
}

function checkWorld(w, where) {
  assert.ok(isObj(w), `${where}: world must be an object`);
  assert.ok(isObj(w.issues), `${where}: world.issues must be an object`);
  assert.ok(isObj(w.versions), `${where}: world.versions must be an object`);
  assert.ok(Array.isArray(w.unreadable), `${where}: world.unreadable must be an array`);
  for (const [k, iss] of Object.entries(w.issues)) {
    const at = `${where}: world.issues[${k}]`;
    assert.ok(isObj(iss), `${at} must be an object`);
    assert.equal(typeof iss.done, "boolean", `${at}.done must be boolean`);
    assert.ok(Array.isArray(iss.fixVersions), `${at}.fixVersions must be an array`);
    assert.ok(Array.isArray(iss.changelog), `${at}.changelog must be an array`);
    iss.changelog.forEach((e, i) => {
      assert.ok(
        isObj(e) && (e.field === "status" || e.field === "fixVersion"),
        `${at}.changelog[${i}].field must be status|fixVersion`,
      );
    });
  }
  for (const [v, ver] of Object.entries(w.versions)) {
    assert.ok(isObj(ver), `${where}: world.versions[${v}] must be an object`);
    assert.equal(typeof ver.released, "boolean", `${where}: world.versions[${v}].released must be boolean`);
  }
}

function checkUnit(s, where) {
  assert.ok(isObj(s), `${where}: top level must be an object`);
  assert.equal(typeof s.id, "string", `${where}: id must be a string`);
  assert.equal(typeof s.title, "string", `${where}: title must be a string`);
  checkCard(s.card, where);
  checkWorld(s.world, where);
  assert.ok(isIso(s.now), `${where}: now must be an ISO instant`);
  assert.ok(isObj(s.expect), `${where}: expect must be an object`);
  assert.ok(STATES.includes(s.expect.state), `${where}: expect.state must be one of ${STATES}`);
  assert.ok(Array.isArray(s.expect.reasons), `${where}: expect.reasons must be an array`);
  s.expect.reasons.forEach((r, i) =>
    assert.ok(isObj(r) && CODES.includes(r.code), `${where}: expect.reasons[${i}].code invalid`),
  );
  if (s.expect.state === "FIXED") {
    assert.equal(typeof s.expect.fixedIn, "string", `${where}: expect.fixedIn required for FIXED`);
  } else {
    assert.equal(s.expect.fixedIn, undefined, `${where}: expect.fixedIn only allowed for FIXED`);
  }
}

function checkBattery(b, where) {
  assert.ok(isObj(b), `${where}: top level must be an object`);
  assert.equal(typeof b.id, "string", `${where}: id must be a string`);
  assert.equal(typeof b.title, "string", `${where}: title must be a string`);
  assert.equal(typeof b.why_rules_fail, "string", `${where}: why_rules_fail must be a string`);
  assert.ok(isObj(b.initial), `${where}: initial must be an object`);
  assert.ok(Array.isArray(b.initial.cards), `${where}: initial.cards must be an array`);
  b.initial.cards.forEach((c, i) => checkCard(c, `${where}: initial.cards[${i}]`, { system: true }));
  checkWorld(b.initial.world, `${where}: initial`);
  assert.ok(Array.isArray(b.steps) && b.steps.length > 0, `${where}: steps must be a non-empty array`);
  b.steps.forEach((st, i) => {
    const w = `${where}: steps[${i}]`;
    assert.ok(isObj(st), `${w} must be an object`);
    assert.ok(isObj(st.event) && EVENTS.includes(st.event.type), `${w}.event.type must be one of ${EVENTS}`);
    if (st.event.type === "clockAdvance") assert.ok(isIso(st.event.to), `${w}.event.to must be ISO`);
    else assert.ok(isIso(st.event.at), `${w}.event.at must be ISO`);
    assert.ok(isObj(st.expect), `${w}.expect must be an object`);
    if (st.expect.cards !== undefined) {
      assert.ok(isObj(st.expect.cards), `${w}.expect.cards must be an object`);
      for (const [id, e] of Object.entries(st.expect.cards)) {
        assert.ok(STATES.includes(e?.state), `${w}.expect.cards[${id}].state invalid`);
      }
    }
  });
}

const groups = [
  { dir: "scenarios", check: checkUnit },
  { dir: "held-out", check: checkUnit },
  { dir: "battery", check: checkBattery },
];

for (const { dir, check } of groups) {
  const files = jsonFiles(dir);
  test(`${dir}: ids are unique`, () => {
    const ids = new Map();
    for (const f of files) {
      let id;
      try {
        id = load(f.path).id;
      } catch {
        continue; // parse errors are reported by the per-file test
      }
      assert.ok(!ids.has(id), `duplicate id ${id} in ${f.name} and ${ids.get(id)}`);
      ids.set(id, f.name);
    }
  });
  for (const f of files) {
    test(`${f.name} is structurally valid`, () => {
      let data;
      assert.doesNotThrow(() => {
        data = load(f.path);
      }, `${f.name} must be valid JSON`);
      check(data, f.name);
    });
  }
}
