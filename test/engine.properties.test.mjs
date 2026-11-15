// Property tests for evaluate() (design notes), with fast-check.
import { test } from "node:test";
import assert from "node:assert/strict";
import fc from "fast-check";
import { evaluate, canonicalJson } from "../src/domain/evaluate.js";

const ISSUES = ["PLN-1", "PLN-2", "PLN-3", "PLN-4"];
const VERSIONS = ["4.1", "4.2", "4.3", "4.4"];
const STATUSES = ["Done", "In Progress", "Open", "Resolved"];
const CODES = ["left-done", "fix-moved", "released-without-fix", "past-due", "unreadable"];
const T0 = Date.parse("2026-11-01T00:00:00Z");
const iso = fc
  .integer({ min: 0, max: 60 * 24 * 3600 })
  .map((s) => new Date(T0 + s * 1000).toISOString());
const actor = fc.option(fc.constantFrom("acc-a", "acc-b"), { nil: null });

const support = fc.oneof(
  fc.record({ kind: fc.constant("done"), key: fc.constantFrom(...ISSUES) }),
  fc.record({ kind: fc.constant("fixIn"), version: fc.constantFrom(...VERSIONS) }),
  fc.record({ kind: fc.constant("due"), at: iso }),
);

const entry = fc.oneof(
  fc.record({
    field: fc.constant("status"),
    from: fc.constantFrom(...STATUSES),
    to: fc.constantFrom(...STATUSES),
    actor,
    at: iso,
  }),
  fc.record({
    field: fc.constant("fixVersion"),
    from: fc.option(fc.constantFrom(...VERSIONS), { nil: null }),
    to: fc.option(fc.constantFrom(...VERSIONS), { nil: null }),
    actor,
    at: iso,
  }),
);

const issue = fc.record({
  done: fc.boolean(),
  fixVersions: fc.uniqueArray(fc.constantFrom(...VERSIONS), { maxLength: 3 }),
  changelog: fc.array(entry, { maxLength: 4 }),
});

const world = fc.record({
  issues: fc.dictionary(fc.constantFrom(...ISSUES), issue),
  versions: fc.dictionary(fc.constantFrom(...VERSIONS), fc.record({ released: fc.boolean() })),
  unreadable: fc.uniqueArray(fc.constantFrom(...ISSUES, ...VERSIONS), { maxLength: 2 }),
});

const card = fc.record({
  defect: fc.constantFrom(...ISSUES),
  owner: fc.option(fc.constantFrom("acc-ana", "acc-luis"), { nil: null }),
  origin: fc.constantFrom("explicit", "silent-move"),
  withdrawn: fc.boolean(),
  restsOn: fc.array(support, { maxLength: 5 }),
});

const input = fc.record({ card, world, now: iso });
const clone = (v) => structuredClone(v);
const RUNS = { numRuns: 500 };

// Can reason r have come from support s (the engine rules)?
function fromSupport(r, s, defectKey) {
  switch (r.code) {
    case "left-done":
      return s.kind === "done" && r.key === s.key;
    case "fix-moved":
      return s.kind === "fixIn" && r.from === s.version;
    case "released-without-fix":
      return s.kind === "fixIn" && r.version === s.version;
    case "past-due":
      return s.kind === "due" && r.at === s.at;
    case "unreadable":
      return s.kind === "done" ? r.key === s.key : s.kind === "fixIn" && (r.key === s.version || r.key === defectKey);
    default:
      return false;
  }
}

// Independent oracle: the state and reason rules written out directly (inputs here are always canonical ISO UTC).
function oracle(card, world, now) {
  const unr = new Set(world.unreadable);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const issue = (k) => (has(world.issues, k) && !unr.has(k) ? world.issues[k] : null);
  const version = (v) => (has(world.versions, v) && !unr.has(v) ? world.versions[v] : null);
  const T = (x) => Date.parse(x);
  const last = (log, pred) => {
    let best = null;
    for (const e of log) if (pred(e) && (best === null || T(e.at) >= T(best.at))) best = e;
    return best;
  };
  const D = issue(card.defect);
  const reasons = [];
  const seen = new Set();
  let anyUnreadable = false;
  const unreadable = (k) => {
    anyUnreadable = true;
    if (!seen.has(k)) {
      seen.add(k);
      reasons.push({ code: "unreadable", key: k });
    }
  };
  for (const s of card.restsOn) {
    if (s.kind === "done") {
      const K = issue(s.key);
      if (!K) unreadable(s.key);
      else if (!K.done) {
        const e = last(K.changelog, (x) => x.field === "status" && x.from === "Done" && x.to !== "Done");
        reasons.push({ code: "left-done", key: s.key, actor: e ? e.actor : null, at: e ? e.at : null });
      }
    } else if (s.kind === "fixIn") {
      if (!D) {
        unreadable(card.defect);
        continue;
      }
      if (!D.fixVersions.includes(s.version)) {
        const e = last(D.changelog, (x) => x.field === "fixVersion" && x.from === s.version);
        reasons.push({ code: "fix-moved", from: s.version, to: e ? e.to : null, actor: e ? e.actor : null, at: e ? e.at : null });
      }
      const V = version(s.version);
      if (!V) unreadable(s.version);
      else if (V.released && !D.done) reasons.push({ code: "released-without-fix", version: s.version });
    } else if (s.kind === "due" && T(now) >= T(s.at)) {
      reasons.push({ code: "past-due", at: s.at });
    }
  }
  let state;
  let fixedIn;
  if (card.withdrawn === true) state = "WITHDRAWN";
  else {
    fixedIn = D && D.done ? D.fixVersions.find((v) => version(v)?.released === true) : undefined;
    if (fixedIn !== undefined) state = "FIXED";
    else if (card.owner === null) state = "NO_OWNER";
    else if (anyUnreadable) state = "CHECKING";
    else if (reasons.length > 0) state = "NEEDS_DECISION";
    else state = "HOLDING";
  }
  const out = { state, reasons: state === "CHECKING" || state === "NEEDS_DECISION" ? reasons : [] };
  if (state === "FIXED") out.fixedIn = fixedIn;
  return { out, anyUnreadable, reasons };
}

const deepFreeze = (v) => {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
};

test("oracle: state, reasons and fixedIn equal an independent reading of the state and reason rules", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const got = evaluate(card, world, now);
      const { out } = oracle(card, world, now);
      const g = { state: got.state, reasons: got.reasons };
      if ("fixedIn" in got) g.fixedIn = got.fixedIn;
      assert.deepStrictEqual(JSON.parse(JSON.stringify(g)), JSON.parse(JSON.stringify(out)));
    }),
    { numRuns: 2000 },
  );
});

test("determinism: same input gives the same output, hash included", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const a = evaluate(clone(card), clone(world), now);
      const b = evaluate(clone(card), clone(world), now);
      assert.equal(canonicalJson(a), canonicalJson(b));
      assert.deepStrictEqual(a, b);
      assert.match(a.hash, /^[0-9a-f]{64}$/);
      assert.equal(a.evaluatedAt, now);
    }),
    RUNS,
  );
});

test("purity: inputs are not mutated", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const c0 = structuredClone(card);
      const w0 = structuredClone(world);
      deepFreeze(card);
      deepFreeze(world);
      const realNow = Date.now;
      const realRandom = Math.random;
      Date.now = () => {
        throw new Error("evaluate read the clock");
      };
      Math.random = () => {
        throw new Error("evaluate used randomness");
      };
      try {
        evaluate(card, world, now);
      } finally {
        Date.now = realNow;
        Math.random = realRandom;
      }
      assert.deepStrictEqual(structuredClone(card), c0);
      assert.deepStrictEqual(structuredClone(world), w0);
    }),
    RUNS,
  );
});

test("precedence: withdrawn always yields WITHDRAWN with no reasons", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const out = evaluate({ ...card, withdrawn: true }, world, now);
      assert.equal(out.state, "WITHDRAWN");
      assert.deepStrictEqual(out.reasons, []);
      assert.equal("fixedIn" in out, false);
    }),
    RUNS,
  );
});

test("precedence: FIXED iff defect readable and done with a readable released fix version", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const c = { ...card, withdrawn: false };
      const out = evaluate(c, world, now);
      const unr = new Set(world.unreadable);
      const d = c.defect in world.issues && !unr.has(c.defect) ? world.issues[c.defect] : null;
      const first =
        d && d.done
          ? d.fixVersions.find((v) => v in world.versions && !unr.has(v) && world.versions[v].released)
          : undefined;
      if (first !== undefined) {
        assert.equal(out.state, "FIXED");
        assert.equal(out.fixedIn, first);
        assert.deepStrictEqual(out.reasons, []);
        assert.equal(evaluate({ ...c, owner: null }, world, now).state, "FIXED", "FIXED dominates owner null");
      } else {
        assert.notEqual(out.state, "FIXED");
        assert.equal("fixedIn" in out, false);
      }
    }),
    RUNS,
  );
});

test("reasons use section 4 codes and follow support order", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const c = { ...card, owner: "acc-ana", withdrawn: false };
      const out = evaluate(c, world, now);
      fc.pre(out.state !== "FIXED");
      assert.equal(out.reasons.length, oracle(c, world, now).reasons.length);
      let i = 0;
      for (const r of out.reasons) {
        assert.ok(CODES.includes(r.code), `unknown code ${r.code}`);
        while (i < card.restsOn.length && !fromSupport(r, card.restsOn[i], card.defect)) i++;
        assert.ok(i < card.restsOn.length, `reason ${JSON.stringify(r)} out of support order`);
      }
    }),
    RUNS,
  );
});

test("HOLDING iff no reasons, all readable, owner set, not closed; CHECKING iff unreadable, owner set, not closed", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const out = evaluate(card, world, now);
      const { anyUnreadable, reasons } = oracle(card, world, now);
      const unr = new Set(world.unreadable);
      const d = card.defect in world.issues && !unr.has(card.defect) ? world.issues[card.defect] : null;
      const closed =
        card.withdrawn === true ||
        Boolean(d && d.done && d.fixVersions.some((v) => v in world.versions && !unr.has(v) && world.versions[v].released));
      const open = !closed && card.owner !== null;
      assert.equal(out.state === "HOLDING", open && !anyUnreadable && reasons.length === 0);
      assert.equal(out.state === "CHECKING", open && anyUnreadable);
    }),
    RUNS,
  );
});

test("HOLDING only with no reasons, owner set and not closed; state matches reasons", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const out = evaluate(card, world, now);
      if (out.state === "HOLDING") {
        assert.deepStrictEqual(out.reasons, []);
        assert.notEqual(card.owner, null);
        assert.equal(card.withdrawn, false);
      }
      if (out.state === "CHECKING") assert.ok(out.reasons.some((r) => r.code === "unreadable"));
      if (out.state === "NEEDS_DECISION") {
        assert.ok(out.reasons.length > 0);
        assert.ok(out.reasons.every((r) => r.code !== "unreadable"));
      }
    }),
    RUNS,
  );
});

test("adding a holding support never turns NEEDS_DECISION into HOLDING", () => {
  fc.assert(
    fc.property(input, fc.integer({ min: 0, max: 5 }), ({ card, world, now }, pos) => {
      const before = evaluate(card, world, now);
      fc.pre(before.state === "NEEDS_DECISION");
      const w = clone(world);
      w.issues["SUP-9"] = { done: true, fixVersions: [], changelog: [] };
      const extra = [
        { kind: "done", key: "SUP-9" },
        { kind: "due", at: "2099-01-01T00:00:00Z" },
      ];
      for (const s of extra) {
        const restsOn = card.restsOn.slice();
        restsOn.splice(Math.min(pos, restsOn.length), 0, s);
        const after = evaluate({ ...card, restsOn }, w, now);
        assert.equal(after.state, "NEEDS_DECISION");
        assert.deepStrictEqual(after.reasons, before.reasons);
      }
    }),
    RUNS,
  );
});

test("adding an unreadable support never yields HOLDING or NEEDS_DECISION", () => {
  fc.assert(
    fc.property(input, fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 4 }), ({ card, world, now }, pos, how) => {
      const w = clone(world);
      const restsOn = card.restsOn.slice();
      let s;
      if (how === 0) s = { kind: "done", key: "GONE-1" }; // missing issue
      else if (how === 1) {
        w.issues["SUP-8"] = { done: true, fixVersions: [], changelog: [] }; // listed unreadable
        w.unreadable = [...w.unreadable, "SUP-8"];
        s = { kind: "done", key: "SUP-8" };
      } else if (how === 2) s = { kind: "fixIn", version: "9.9" }; // missing version
      else if (how === 3) {
        w.versions["9.8"] = { released: false }; // listed unreadable version
        w.unreadable = [...w.unreadable, "9.8"];
        s = { kind: "fixIn", version: "9.8" };
      } else {
        w.unreadable = [...w.unreadable, card.defect]; // defect unreadable, reached via fixIn
        s = { kind: "fixIn", version: "4.1" };
      }
      restsOn.splice(Math.min(pos, restsOn.length), 0, s);
      const out = evaluate({ ...card, restsOn }, w, now);
      assert.ok(!["HOLDING", "NEEDS_DECISION"].includes(out.state));
    }),
    RUNS,
  );
});

test("hash changes when only the state changes, and only hashed inputs move it", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      // Same supports and values; owner null vs set changes only the state.
      const a = evaluate({ ...card, owner: null }, world, now);
      const b = evaluate({ ...card, owner: "acc-ana" }, world, now);
      if (a.state !== b.state) assert.notEqual(a.hash, b.hash);
      else assert.equal(a.hash, b.hash);
    }),
    RUNS,
  );
  fc.assert(
    fc.property(input, iso, fc.constantFrom("acc-x", "acc-y"), ({ card, world, now }, now2, owner) => {
      // Not hashed: changelogs, owner id, origin, now (whenever the state is unchanged).
      const base = evaluate(card, world, now);
      const w = clone(world);
      for (const k of Object.keys(w.issues)) w.issues[k].changelog = [];
      const c = {
        ...card,
        owner: card.owner === null ? null : owner,
        origin: card.origin === "explicit" ? "silent-move" : "explicit",
      };
      const other = evaluate(c, w, now2);
      if (other.state === base.state) assert.equal(other.hash, base.hash);
    }),
    RUNS,
  );
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const open = evaluate({ ...card, withdrawn: false }, world, now);
      const closed = evaluate({ ...card, withdrawn: true }, world, now);
      if (open.state !== closed.state) assert.notEqual(open.hash, closed.hash);
    }),
    RUNS,
  );
});

test("hash changes when a read value changes", () => {
  fc.assert(
    fc.property(input, ({ card, world, now }) => {
      const base = evaluate(card, world, now);
      const w = clone(world);
      const readable = card.defect in w.issues && !w.unreadable.includes(card.defect);
      if (readable) w.issues[card.defect].done = !w.issues[card.defect].done;
      else {
        w.unreadable = w.unreadable.filter((k) => k !== card.defect);
        w.issues[card.defect] = w.issues[card.defect] ?? { done: false, fixVersions: [], changelog: [] };
      }
      assert.notEqual(evaluate(card, w, now).hash, base.hash);
    }),
    RUNS,
  );
  // Other read values: a done-support issue, the defect's fixVersions, a fixIn version's
  // released flag, and a version reached only through the defect's fixVersions.
  fc.assert(
    fc.property(input, fc.integer({ min: 0, max: 3 }), ({ card, world, now }, how) => {
      const unr = new Set(world.unreadable);
      const readableIssue = (k) => k in world.issues && !unr.has(k);
      const w = clone(world);
      let c = card;
      if (how === 0) {
        const k = card.restsOn.find((s) => s.kind === "done" && readableIssue(s.key))?.key;
        fc.pre(k !== undefined);
        w.issues[k].done = !w.issues[k].done;
      } else if (how === 1) {
        fc.pre(readableIssue(card.defect));
        w.issues[card.defect].fixVersions = [...w.issues[card.defect].fixVersions, "9.0"];
      } else if (how === 2) {
        const v = card.restsOn.find((s) => s.kind === "fixIn" && s.version in world.versions && !unr.has(s.version))?.version;
        fc.pre(v !== undefined);
        w.versions[v].released = !w.versions[v].released;
      } else {
        fc.pre(readableIssue(card.defect));
        c = { ...card, restsOn: card.restsOn.filter((s) => s.kind !== "fixIn") };
        w.issues[card.defect].fixVersions = ["8.0"];
        w.versions["8.0"] = { released: false };
        const w2 = clone(w);
        w2.versions["8.0"].released = true;
        assert.notEqual(evaluate(c, w2, now).hash, evaluate(c, w, now).hash);
        return;
      }
      assert.notEqual(evaluate(c, w, now).hash, evaluate(c, world, now).hash);
    }),
    RUNS,
  );
});

test("canonicalJson orders by UTF-16 code units and matches the reference canonical form", () => {
  const ref = (v) =>
    Array.isArray(v)
      ? "[" + v.map(ref).join(",") + "]"
      : v && typeof v === "object"
        ? "{" + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + ref(v[k])).join(",") + "}"
        : JSON.stringify(v);
  const v = { b: 1, B: 2, a: 3, "\u00e9": 4, "\uffff": 5, "\u{1F600}": 6 };
  assert.equal(canonicalJson(v), '{"B":2,"a":3,"b":1,"\u00e9":4,"\u{1F600}":6,"\uffff":5}');
  fc.assert(
    fc.property(fc.jsonValue(), (x) => assert.equal(canonicalJson(x), ref(x))),
    RUNS,
  );
});

test("canonicalJson sorts keys, drops undefined, has no whitespace", () => {
  assert.equal(
    canonicalJson({ b: 1, a: [2, { d: undefined, c: "x" }], e: null }),
    '{"a":[2,{"c":"x"}],"b":1,"e":null}',
  );
});
