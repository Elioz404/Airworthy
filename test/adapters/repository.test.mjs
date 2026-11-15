// CardRepository batch paths: many cards saved with one index read, event markers for many
// cards in one read, and cards already in hand never read again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCardRepository } from "../../src/adapters/kvs/cardRepository.js";
import { makeMemoryKvs } from "../support/fakes/memoryKvs.mjs";
import { card } from "../support/world.mjs";

const many = (n) => Array.from({ length: n }, (_, i) => card(`PLN-${1000 + i + 1}`));

test("saveCards leaves the store exactly as one saveCard per card would", async () => {
  const one = makeMemoryKvs();
  const batch = makeMemoryKvs();
  const cards = many(30);
  for (const c of cards) await makeCardRepository({ kvs: one }).saveCard(c, null);
  await makeCardRepository({ kvs: batch }).saveCards(cards.map((c) => ({ card: c, previous: null })));
  assert.deepEqual(new Map([...batch.store].sort()), new Map([...one.store].sort()));
});

test("saveCards keeps each card's writes in one transaction of at most 25 operations", async () => {
  const kvs = makeMemoryKvs();
  const sizes = [];
  const transact = kvs.transact.bind(kvs);
  kvs.transact = () => {
    const tx = transact();
    let ops = 0;
    const out = { set: (k, v) => (ops++, tx.set(k, v), out), delete: (k) => (ops++, tx.delete(k), out), execute: () => (sizes.push(ops), tx.execute()) };
    return out;
  };
  const repo = makeCardRepository({ kvs });
  const cards = many(30);
  await repo.saveCards(cards.map((c) => ({ card: c, previous: null })));
  assert.ok(sizes.every((n) => n <= 25), `transaction sizes ${sizes}`);
  assert.ok(sizes.length < cards.length, "cards share transactions");
  const moved = { ...cards[0], restsOn: [{ kind: "done", key: "PLN-9" }] };
  await repo.saveCards([{ card: moved, previous: cards[0] }]);
  assert.deepEqual((await repo.listCardsRestingOn("PLN-7")).length, 29);
  assert.deepEqual((await repo.listCardsRestingOn("PLN-9")).map((c) => c.id), [moved.id]);
});

test("markEvents marks many cards with one read and reports only the unseen ones", async () => {
  const kvs = makeMemoryKvs();
  const repo = makeCardRepository({ kvs });
  assert.equal(await repo.markEvent("e:1", "c-a", "t"), true);
  kvs.calls.get = 0;
  kvs.calls.batchGet = 0;
  assert.deepEqual(await repo.markEvents("e:1", ["c-a", "c-b", "c-c"], "t"), ["c-b", "c-c"]);
  assert.equal(kvs.calls.get + kvs.calls.batchGet, 1);
  assert.deepEqual(await repo.markEvents("e:1", ["c-a", "c-b", "c-c"], "t"), []);
  assert.equal(await repo.markEvent("e:1", "c-c", "t"), false);
});

test("listCardsRestingOnAny does not read the cards already in hand", async () => {
  const kvs = makeMemoryKvs();
  const repo = makeCardRepository({ kvs });
  const cards = many(3);
  await repo.saveCards(cards.map((c) => ({ card: c, previous: null })));
  const known = new Map(cards.slice(0, 2).map((c) => [c.id, c]));
  kvs.calls.batchGet = 0;
  const found = await repo.listCardsRestingOnAny(["PLN-7"], known);
  assert.deepEqual(found.map((c) => c.id), cards.map((c) => c.id));
  assert.equal(found[0], known.get(cards[0].id), "the card in hand is returned as is");
  assert.equal(kvs.calls.batchGet, 2, "one read for the list, one for the single missing card");
});
