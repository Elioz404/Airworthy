// Version order, placeholder buckets and the bot check of the impact script
// (scripts/impact/apacheSilentDeferrals.mjs). The script itself only runs when called directly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareNames, parseVersion, isPlaceholder, isBot } from "../scripts/impact/apacheSilentDeferrals.mjs";

test("a pre-release with its own separator sorts before the plain version", () => {
  assert.equal(compareNames("3.0.0-beta-2", "3.0.0"), -1);
  assert.equal(compareNames("3.0.0", "3.0.0-beta-2"), 1);
  assert.equal(compareNames("3.0.0-beta-1", "3.0.0-beta-2"), -1);
  assert.equal(compareNames("3.0.0-beta2", "3.0.0-beta-2"), 0);
  assert.equal(compareNames("3.0.0-alpha-1", "3.0.0-beta-1"), -1);
  assert.equal(compareNames("2.0.0-rc1", "2.0.0"), -1);
  assert.deepEqual(parseVersion("3.0.0-beta-2").nums, [3, 0, 0]);
});

test("plain numbers, x buckets and later words", () => {
  assert.equal(compareNames("4.3", "4.4"), -1);
  assert.equal(compareNames("4.10", "4.9"), 1);
  assert.equal(compareNames("5.0.x", "5.0.3"), 1);
  assert.equal(compareNames("Future", "9.9"), 1);
});

test("only never-released major-line buckets and later words are placeholders", () => {
  assert.equal(isPlaceholder("5.x", false), true);
  assert.equal(isPlaceholder("Future", false), true);
  assert.equal(isPlaceholder("4.0.x", false), false);
  assert.equal(isPlaceholder("5.x", true), false);
  assert.equal(isPlaceholder("4.4", false), false);
});

test("bot needs a whole word: a person's name ending in -bot is not a bot", () => {
  assert.equal(isBot({ displayName: "ASF GitHub Bot" }), true);
  assert.equal(isBot({ displayName: "Flink Jira Bot" }), true);
  assert.equal(isBot({ displayName: "Hadoop QA" }), true);
  assert.equal(isBot({ name: "flinkbot" }), true);
  assert.equal(isBot({ displayName: "J. Chabot" }), false);
});
