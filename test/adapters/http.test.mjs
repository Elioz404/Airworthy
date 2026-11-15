// http.js with a mocked requestJira: retries, Retry-After, error mapping, time budget, route-only paths.
import { test } from "node:test";
import assert from "node:assert/strict";
import { route } from "@forge/api";
import { makeHttp, statusToCode } from "../../src/adapters/jira/http.js";
import { mockRequestJira, response, noSleep } from "../support/mockRequestJira.mjs";

test("JSON round trip with route-built paths only", async () => {
  const { requestJira, calls } = mockRequestJira(() => response(200, { ok: 1 }));
  const http = makeHttp({ requestJira, sleep: noSleep });
  assert.deepEqual(await http.json(route`/rest/api/3/issue/${"PLN-1"}`, { method: "PUT", body: { a: 1 } }), { ok: 1 });
  assert.deepEqual(calls[0], { method: "PUT", path: "/rest/api/3/issue/PLN-1", body: { a: 1 } });
  await assert.rejects(http.json("/rest/api/3/issue/PLN-1"), TypeError);
});

test("route refuses path manipulation in interpolated values", () => {
  assert.throws(() => route`/rest/api/3/issue/${"PLN-1/../../admin"}`);
});

test("429 then 200: retried once, honouring Retry-After", async () => {
  const waits = [];
  const { requestJira, calls } = mockRequestJira((_c, n) => (n === 1 ? response(429, {}, { "Retry-After": "2" }) : response(200, { v: 2 })));
  const http = makeHttp({ requestJira, sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(await http.json(route`/x`), { v: 2 });
  assert.equal(calls.length, 2);
  assert.deepEqual(waits, [2000]);
});

test("retries stop after two; the error is mapped", async () => {
  const { requestJira, calls } = mockRequestJira(() => response(503, {}));
  const http = makeHttp({ requestJira, sleep: noSleep });
  await assert.rejects(http.json(route`/x`), { code: "UPSTREAM_UNAVAILABLE", status: 503 });
  assert.equal(calls.length, 3);
});

test("status codes map to error codes; 4xx is never retried", async () => {
  assert.equal(statusToCode(400), "INVALID_INPUT");
  assert.equal(statusToCode(401), "FORBIDDEN");
  assert.equal(statusToCode(403), "FORBIDDEN");
  assert.equal(statusToCode(404), "NOT_FOUND");
  assert.equal(statusToCode(409), "CONFLICT");
  assert.equal(statusToCode(429), "RATE_LIMITED");
  assert.equal(statusToCode(500), "UPSTREAM_UNAVAILABLE");
  const { requestJira, calls } = mockRequestJira(() => response(403, {}));
  await assert.rejects(makeHttp({ requestJira, sleep: noSleep }).json(route`/x`), { code: "FORBIDDEN" });
  assert.equal(calls.length, 1);
});

test("network failure and an exhausted time budget are upstream errors", async () => {
  const failing = makeHttp({ requestJira: async () => Promise.reject(new Error("socket")), sleep: noSleep });
  await assert.rejects(failing.json(route`/x`), { code: "UPSTREAM_UNAVAILABLE" });
  let t = 0;
  const { requestJira, calls } = mockRequestJira(() => response(200, {}));
  const slow = makeHttp({ requestJira, nowMs: () => (t += 15_000), budgetMs: 20_000 });
  await slow.json(route`/x`);
  await assert.rejects(slow.json(route`/x`), { code: "UPSTREAM_UNAVAILABLE", details: { reason: "time-budget" } });
  assert.equal(calls.length, 1);
});

test("204 and empty bodies return null", async () => {
  const { requestJira } = mockRequestJira(() => response(204));
  assert.equal(await makeHttp({ requestJira }).json(route`/x`), null);
});

test("a consent error from Forge is rethrown untouched so Jira can ask for access", async () => {
  const consent = Object.assign(new Error("needs consent"), { name: "NEEDS_AUTHENTICATION_ERR" });
  const http = makeHttp({ requestJira: async () => { throw consent; }, sleep: noSleep });
  await assert.rejects(http.json(route`/rest/api/3/project`), (e) => e === consent);
});

test("other transport errors keep only the error class in the reason", async () => {
  const http = makeHttp({ requestJira: async () => { throw new TypeError("socket hang up with details"); }, sleep: noSleep });
  await assert.rejects(http.json(route`/rest/api/3/project`), (e) => e.details.reason === "network:TypeError");
});
