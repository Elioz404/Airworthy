// Hardening tests for evaluate() and canonicalJson() (design notes): golden hashes computed
// independently of the engine, host time-zone independence, strict instants, input domain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import fc from "fast-check";
import { evaluate, canonicalJson } from "../src/domain/evaluate.js";

// Reference canonical form of the fixtures, verbatim.
const canon = (v) =>
  Array.isArray(v)
    ? "[" + v.map(canon).join(",") + "]"
    : v && typeof v === "object"
      ? "{" +
        Object.keys(v)
          .filter((k) => v[k] !== undefined)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canon(v[k]))
          .join(",") +
        "}"
      : JSON.stringify(v);
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

// The fixtures' `values`, built by hand from the card and world (fixture-shaped inputs).
function specValues(card, world) {
  const unr = new Set(world.unreadable ?? []);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k);
  const issue = (k) => (has(world.issues, k) && !unr.has(k) ? world.issues[k] : null);
  const version = (v) => (has(world.versions, v) && !unr.has(v) ? world.versions[v] : null);
  const issues = {};
  const versions = {};
  const addIssue = (k) => {
    const i = issue(k);
    issues[k] = i ? { done: i.done, fixVersions: i.fixVersions } : null;
  };
  const addVersion = (v) => {
    const x = version(v);
    versions[v] = x ? { released: x.released } : null;
  };
  addIssue(card.defect);
  for (const s of card.restsOn) {
    if (s.kind === "done") addIssue(s.key);
    if (s.kind === "fixIn") addVersion(s.version);
  }
  const d = issue(card.defect);
  for (const v of d ? d.fixVersions : []) addVersion(v);
  return { issues, versions };
}
const specHash = (card, world, state) => sha(canon({ supports: card.restsOn, values: specValues(card, world), state }));

const SCEN = fileURLToPath(new URL("./fixtures/scenarios/", import.meta.url));
const scenarios = readdirSync(SCEN)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(SCEN, f), "utf8")));

test("golden hash: every scenario hash equals SHA-256 of the reference canonical form of the fixtures", () => {
  assert.ok(scenarios.length > 0);
  for (const s of scenarios) {
    const out = evaluate(s.card, s.world, s.now);
    assert.equal(out.hash, specHash(s.card, s.world, s.expect.state), s.id);
  }
});

test("golden hash: a fixed hand-written input", () => {
  const card = { defect: "D-1", owner: "acc", withdrawn: false, restsOn: [{ kind: "done", key: "K-1" }, { kind: "fixIn", version: "2.0" }] };
  const world = {
    issues: { "D-1": { done: false, fixVersions: ["2.0", "3.0"], changelog: [] }, "K-1": { done: true, fixVersions: [], changelog: [] } },
    versions: { "2.0": { released: false } },
    unreadable: [],
  };
  const text =
    '{"state":"HOLDING","supports":[{"key":"K-1","kind":"done"},{"kind":"fixIn","version":"2.0"}],' +
    '"values":{"issues":{"D-1":{"done":false,"fixVersions":["2.0","3.0"]},"K-1":{"done":true,"fixVersions":[]}},' +
    '"versions":{"2.0":{"released":false},"3.0":null}}}';
  const out = evaluate(card, world, "2026-11-20T09:00:00Z");
  assert.equal(out.state, "HOLDING", "3.0 is read for the hash but only fixIn versions must be readable");
  assert.equal(out.hash, sha(text));
});

test("hash: restsOn is hashed exactly as given (null, missing and [] differ)", () => {
  const world = { issues: { "D-1": { done: false, fixVersions: [], changelog: [] } }, versions: {}, unreadable: [] };
  const base = { defect: "D-1", owner: "acc", withdrawn: false };
  const now = "2026-11-20T09:00:00Z";
  const hashes = [[], null, undefined, "str"].map((r) => {
    const card = r === undefined ? { ...base } : { ...base, restsOn: r };
    const out = evaluate(card, world, now);
    assert.equal(out.hash, sha(canon({ supports: card.restsOn, values: specValues({ ...card, restsOn: [] }, world), state: out.state })));
    return out.hash;
  });
  assert.equal(new Set(hashes).size, hashes.length);
});

test("canonicalJson equals the reference canonical form on arbitrary JSON values", () => {
  fc.assert(
    fc.property(fc.jsonValue(), (v) => {
      assert.equal(canonicalJson(v), canon(v));
    }),
    { numRuns: 1000 },
  );
  fc.assert(
    fc.property(fc.dictionary(fc.string({ unit: "binary" }), fc.jsonValue({ maxDepth: 2 })), (v) => {
      assert.equal(canonicalJson(v), canon(v));
    }),
    { numRuns: 500 },
  );
});

test("canonicalJson orders keys by UTF-16 code units, not by locale", () => {
  const v = { b: 1, B: 2, a: 3, "é": 4, "￿": 5, "\u{1F600}": 6, "": 7, __proto__x: 8 };
  const want = '{"":7,"B":2,"__proto__x":8,"a":3,"b":1,"é":4,"\u{1F600}":6,"￿":5}';
  assert.equal(canonicalJson(v), want);
  assert.equal(canon(v), want);
  const np = Object.assign(Object.create(null), { z: [{ y: 1, x: [{ w: undefined, v: null }] }] });
  assert.equal(canonicalJson(np), '{"z":[{"x":[{"v":null}],"y":1}]}');
  const proto = JSON.parse('{"__proto__":1,"a":2}');
  assert.equal(canonicalJson(proto), canon(proto));
});

test("canonicalJson handles very deep nesting without a stack overflow", () => {
  let deep = {};
  for (let i = 0; i < 20000; i++) deep = { n: deep };
  const s = canonicalJson(deep);
  assert.ok(s.startsWith('{"n":{"n":'));
  const out = evaluate(
    { defect: "D-1", owner: "acc", withdrawn: false, restsOn: [{ kind: "due", at: "2030-01-01T00:00:00Z", extra: deep }] },
    { issues: { "D-1": { done: false, fixVersions: [], changelog: [] } }, versions: {}, unreadable: [] },
    "2026-11-20T09:00:00Z",
  );
  assert.equal(out.state, "HOLDING");
});

// ---------------------------------------------------------------------------------------------
// Instants.

const W = (extra = {}) => ({
  issues: { "D-1": { done: false, fixVersions: [], changelog: [] }, ...extra },
  versions: {},
  unreadable: [],
});
const C = (restsOn, more = {}) => ({ defect: "D-1", owner: "acc", withdrawn: false, restsOn, ...more });

test("due: an `at` that is not an ISO-8601 instant with a zone is unreadable, never HOLDING", () => {
  for (const at of ["2026-11-20T07:00:00", "garbage", "Nov 1 2026", "2026-11-20", "2026-02-30T00:00:00Z", "2026-11-20T24:00:00Z", "2026-11-20t07:00:00z", 12345, null]) {
    const out = evaluate(C([{ kind: "due", at }]), W(), "2026-11-20T09:00:00Z");
    assert.equal(out.state, "CHECKING", String(at));
    assert.deepStrictEqual(out.reasons, [{ code: "unreadable", key: typeof at === "string" ? at : null }]);
  }
});

test("due: explicit offsets and full fractional precision are compared as instants", () => {
  const ev = (at, now) => evaluate(C([{ kind: "due", at }]), W(), now).state;
  assert.equal(ev("2026-11-20T06:00:00-03:00", "2026-11-20T09:00:00Z"), "NEEDS_DECISION");
  assert.equal(ev("2026-11-20T06:00:01-03:00", "2026-11-20T09:00:00Z"), "HOLDING");
  assert.equal(ev("2026-11-20T09:00:00.0009Z", "2026-11-20T09:00:00.000Z"), "HOLDING");
  assert.equal(ev("2026-11-20T09:00:00.0009Z", "2026-11-20T09:00:00.00090Z"), "NEEDS_DECISION");
  assert.equal(ev("2026-11-20T09:00:00.000Z", "2026-11-20T09:00:00Z"), "NEEDS_DECISION");
  assert.equal(ev("2026-11-20T09:00:00.001Z", "2026-11-20T09:00:00Z"), "HOLDING");
});

test("now: a value that is not an ISO-8601 instant with a zone throws", () => {
  for (const now of ["garbage", "2026-11-20T09:00:00", undefined, null, 0]) {
    assert.throws(() => evaluate(C([{ kind: "due", at: "2020-01-01T00:00:00Z" }]), W(), now), TypeError);
  }
});

test("LAST changelog entry: zoneless `at` is not an instant and sorts before real instants", () => {
  const world = W({
    "K-1": {
      done: false,
      fixVersions: [],
      changelog: [
        { field: "status", from: "Done", to: "Open", actor: "zulu", at: "2026-11-20T12:00:00Z" },
        { field: "status", from: "Done", to: "Open", actor: "nozone", at: "2026-11-20T10:00:00" },
      ],
    },
  });
  const out = evaluate(C([{ kind: "done", key: "K-1" }]), world, "2026-11-21T00:00:00Z");
  assert.equal(out.reasons[0].actor, "zulu");
});

test("output does not depend on the host time zone", (t) => {
  const engine = new URL("../src/domain/evaluate.js", import.meta.url).href;
  const probe = {
    cases: [
      [C([{ kind: "due", at: "2026-11-20T07:00:00" }]), W(), "2026-11-20T09:00:00Z"],
      [C([{ kind: "due", at: "Nov 1 2026" }]), W(), "2026-11-20T09:00:00Z"],
      [C([{ kind: "due", at: "2026-11-20T07:00:00+02:00" }]), W(), "2026-11-20T05:30:00Z"],
      [
        C([{ kind: "done", key: "K-1" }]),
        W({
          "K-1": {
            done: false,
            fixVersions: [],
            changelog: [
              { field: "status", from: "Done", to: "Open", actor: "zulu", at: "2026-11-20T12:00:00Z" },
              { field: "status", from: "Done", to: "Open", actor: "nozone", at: "2026-11-20T10:00:00" },
            ],
          },
        }),
        "2026-11-21T00:00:00Z",
      ],
    ],
  };
  const script =
    `import { evaluate } from ${JSON.stringify(engine)};` +
    `const p = JSON.parse(process.argv[1]);` +
    `process.stdout.write(JSON.stringify({ off: new Date(2026, 0, 1).getTimezoneOffset(),` +
    ` out: p.cases.map(([c, w, n]) => evaluate(c, w, n)) }));`;
  const runs = [];
  for (const tz of [undefined, "UTC", "America/New_York", "Asia/Tokyo", "Etc/GMT-14"]) {
    const env = { ...process.env };
    if (tz === undefined) delete env.TZ;
    else env.TZ = tz;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", script, JSON.stringify(probe)], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    runs.push(JSON.parse(r.stdout));
  }
  if (new Set(runs.map((r) => r.off)).size < 2) {
    t.skip("this host cannot run node under two different time zones");
    return;
  }
  for (const r of runs) assert.deepStrictEqual(r.out, runs[0].out);
});

// ---------------------------------------------------------------------------------------------
// Input domain.

test("unknown or malformed supports are unreadable (CHECKING), never ignored", () => {
  const now = "2026-11-20T09:00:00Z";
  const cases = [
    [{ kind: "foo", key: "X" }, "X"],
    [null, null],
    ["done", null],
    [{ kind: "done" }, null],
    [{ kind: "done", key: 7 }, null],
    [{ kind: "fixIn" }, null],
    [{ kind: "fixIn", version: ["4.3"] }, null],
  ];
  for (const [s, key] of cases) {
    const out = evaluate(C([s]), W(), now);
    assert.equal(out.state, "CHECKING", JSON.stringify(s));
    assert.deepStrictEqual(out.reasons, [{ code: "unreadable", key }]);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(out.reasons)), out.reasons, "reason keys survive JSON");
  }
});

test("a non-array world.unreadable makes nothing readable (fail closed)", () => {
  const world = { ...W({ "K-1": { done: true, fixVersions: [], changelog: [] } }), unreadable: "K-1" };
  const out = evaluate(C([{ kind: "done", key: "K-1" }]), world, "2026-11-20T09:00:00Z");
  assert.equal(out.state, "CHECKING");
  assert.deepStrictEqual(out.reasons, [{ code: "unreadable", key: "K-1" }]);
});

test("NO_OWNER only for owner === null (the engine rules); a card with no defect key reads nothing", () => {
  const now = "2026-11-20T09:00:00Z";
  assert.equal(evaluate(C([], { owner: null }), W(), now).state, "NO_OWNER");
  const noOwnerField = C([]);
  delete noOwnerField.owner;
  assert.equal(evaluate(noOwnerField, W(), now).state, "HOLDING");
  const out = evaluate({ owner: "acc", withdrawn: false, restsOn: [{ kind: "fixIn", version: "4.3" }] }, W(), now);
  assert.equal(out.state, "CHECKING");
  assert.deepStrictEqual(out.reasons, [{ code: "unreadable", key: null }]);
  assert.equal(out.hash, sha(canon({ supports: [{ kind: "fixIn", version: "4.3" }], values: { issues: {}, versions: { "4.3": null } }, state: "CHECKING" })));
});

test("large changelogs are indexed once per issue", () => {
  const changelog = [];
  for (let i = 0; i < 200000; i++) {
    changelog.push({ field: "fixVersion", from: `v${i % 1000}`, to: "x", actor: "a", at: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString() });
  }
  const restsOn = [];
  for (let i = 0; i < 500; i++) restsOn.push({ kind: "fixIn", version: `v${i}` });
  const versions = Object.fromEntries(restsOn.map((s) => [s.version, { released: false }]));
  const world = { issues: { "D-1": { done: false, fixVersions: [], changelog } }, versions, unreadable: [] };
  const t0 = performance.now();
  const out = evaluate(C(restsOn), world, "2027-01-01T00:00:00Z");
  const ms = performance.now() - t0;
  assert.equal(out.state, "NEEDS_DECISION");
  assert.equal(out.reasons.length, 500);
  assert.equal(out.reasons[0].at, changelog[199000].at);
  assert.ok(ms < 5000, `took ${ms} ms`);
});
