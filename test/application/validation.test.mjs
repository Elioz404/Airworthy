// Resolver glue: invalid payload rejection, context-only identity, error envelopes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFINITIONS, makeResolverFunctions, toContext } from "../../src/handlers/resolver.js";
import { SCHEMAS } from "../../src/handlers/validation/schemas.js";
import { AppError } from "../../src/domain/errors.js";
import { silentLogger } from "../support/fakes/fakeJira.mjs";

const issueContext = (key = "PLN-215") => ({ accountId: "acc-you", extension: { issue: { key }, project: { id: "10001" } }, timezone: "Europe/Madrid" });
const valid = { restsOn: [{ kind: "done", key: "PLN-7" }], releases: ["4.2"], customerNote: " ok " };

function harness(impl = async (input, ctx) => ({ input, ctx })) {
  const calls = [];
  const useCases = new Proxy({}, { get: () => async (input, ctx) => (calls.push({ input, ctx }), impl(input, ctx)) });
  return { calls, fns: makeResolverFunctions(() => useCases, silentLogger()) };
}

test("every resolver has a schema and a use case", () => {
  for (const def of Object.values(DEFINITIONS)) assert.equal(typeof SCHEMAS[def.schema], "function");
});

test("a valid payload reaches the use case cleaned, with identity from the context", async () => {
  const { fns, calls } = harness();
  const res = await fns.shipAsKnownIssue({ context: issueContext(), payload: valid });
  assert.equal(res.ok, true);
  assert.deepEqual(calls[0].input, { restsOn: [{ kind: "done", key: "PLN-7" }], releases: ["4.2"], customerNote: "ok" });
  assert.deepEqual(calls[0].ctx, { accountId: "acc-you", issueKey: "PLN-215", projectId: "10001", timezone: "Europe/Madrid" });
});

const INVALID = [
  ["unknown field", { ...valid, extra: 1 }],
  ["issue key in the payload", { ...valid, issueKey: "PLN-1" }],
  ["owner in the payload", { ...valid, owner: "acc-x" }],
  ["no supports", { ...valid, restsOn: [] }],
  ["unknown support kind", { ...valid, restsOn: [{ kind: "vibes" }] }],
  ["extra support field", { ...valid, restsOn: [{ kind: "done", key: "PLN-7", note: "x" }] }],
  ["bad issue key", { ...valid, restsOn: [{ kind: "done", key: "pln-7; DROP" }] }],
  ["zoneless due", { ...valid, restsOn: [{ kind: "due", at: "2026-12-04T17:00:00" }] }],
  ["control characters in a version", { ...valid, releases: ["4.2\u0000"] }],
  ["too many supports", { ...valid, restsOn: Array(11).fill({ kind: "done", key: "PLN-7" }) }],
  ["note too long", { ...valid, customerNote: "x".repeat(501) }],
  ["payload not an object", ["x"]],
];
for (const [name, payload] of INVALID) {
  test(`rejects ${name}`, async () => {
    const { fns, calls } = harness();
    const res = await fns.shipAsKnownIssue({ context: issueContext(), payload });
    assert.deepEqual(res.ok, false);
    assert.equal(res.error.code, "INVALID_INPUT");
    assert.equal(calls.length, 0);
  });
}

test("decide: only the three actions, terms only with keep, confirm must be boolean", async () => {
  const { fns } = harness();
  const code = async (payload) => (await fns.decide({ context: issueContext(), payload })).error?.code ?? "OK";
  assert.equal(await code({ action: "keep", confirm: false }), "OK");
  assert.equal(await code({ action: "own", confirm: false }), "INVALID_INPUT");
  assert.equal(await code({ action: "withdraw", confirm: "yes" }), "INVALID_INPUT");
  assert.equal(await code({ action: "withdraw", confirm: true, restsOn: valid.restsOn }), "INVALID_INPUT");
});

test("context: missing account, bad issue key or missing project are refused", () => {
  assert.throws(() => toContext({ extension: { issue: { key: "PLN-1" } } }, "issue"), { code: "FORBIDDEN" });
  assert.throws(() => toContext({ accountId: "a", extension: { issue: { key: "../x" } } }, "issue"), { code: "INVALID_INPUT" });
  assert.throws(() => toContext({ accountId: "a", extension: {} }, "project"), { code: "INVALID_INPUT" });
});

test("errors become envelopes; unexpected errors never leak details", async () => {
  const known = harness(async () => {
    throw new AppError("POLICY_BLOCKED", { reason: "label" });
  });
  assert.deepEqual(await known.fns.getCard({ context: issueContext(), payload: {} }), {
    ok: false,
    error: { code: "POLICY_BLOCKED", reason: "label" },
  });
  const unknown = harness(async () => {
    throw new Error("secret stack with summary text");
  });
  assert.deepEqual(await unknown.fns.getCard({ context: issueContext(), payload: {} }), {
    ok: false,
    error: { code: "INTERNAL", reason: null },
  });
});

test("resolver rethrows a consent error instead of hiding it in an envelope", async () => {
  const consent = Object.assign(new Error("needs consent"), { name: "NEEDS_AUTHENTICATION_ERR" });
  const fns = makeResolverFunctions(() => ({ listByRelease: async () => { throw consent; } }), silentLogger);
  const req = { context: { accountId: "557058:0f7e3c1a-1b2c-4d5e-8f90-123456789abc", extension: { project: { id: "10000" } } }, payload: {} };
  await assert.rejects(fns.getReleaseList(req), (e) => e === consent);
});
