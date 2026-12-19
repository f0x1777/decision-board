import assert from "node:assert/strict";
import test from "node:test";
import { deliveryEntries, entriesForItem, pendingEntries } from "../src/delivery.js";
import { createLocalStore, emptyOverlay, memoryBackend, parseOverlay } from "../src/store.js";

const BOARD = {
  version: 1,
  project: { id: "demo", name: "Demo", operator: "you", timezone: "UTC", asOf: "2026-12-06T12:00:00Z" },
  currentSprint: "s1",
  sprints: [{ id: "s1", name: "S1", start: "2026-12-01", length: 2 }],
  lanes: [{ id: "l", name: "Lane" }],
  items: [
    { id: "C-1", kind: "confirm", title: "Ship", status: "todo", sprint: "s1", lane: "l", agent: "a", package: "pkg" },
    { id: "D-1", kind: "decision", title: "Pick", status: "todo", sprint: "s1", lane: "l", agent: "a", question: "q1" },
  ],
  packages: [{ id: "pkg", object: { pr: 1, sha: "abc" } }],
  questions: [{ id: "q1", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }],
};

async function mk() {
  const store = createLocalStore({ board: structuredClone(BOARD), env: { backends: () => [memoryBackend()] } });
  await store.load();
  return store;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("overlay carries a delivered map, empty by default and repaired when malformed", () => {
  assert.deepEqual(emptyOverlay().delivered, {});
  assert.deepEqual(parseOverlay(JSON.stringify({ v: 1, delivered: [] })).delivered, {});
  assert.deepEqual(parseOverlay(JSON.stringify({ v: 1, delivered: { "n-1": "2026-12-06T12:00:00Z" } })).delivered, { "n-1": "2026-12-06T12:00:00Z" });
});

test("without a channel every saved entry is not sent", async () => {
  const store = await mk();
  await store.addNote("C-1", "left from my phone");
  await store.answer("q1", "a", "why");
  const state = store.exportAnswers();
  const entries = deliveryEntries(state, store.deliveredMap(), null, { questions: BOARD.questions, items: BOARD.items });
  assert.equal(entries.length, 2);
  assert.ok(entries.every((e) => e.sent === false && e.deliveredAt === null));
  assert.equal(entries.find((e) => e.kind === "answers").itemId, "D-1", "an answer maps to its card through the question");
  assert.equal(pendingEntries(entries).length, 2);
  assert.equal(entriesForItem(entries, "C-1").length, 1);
});

test("a write that resolves true marks the entry delivered; false or a throw leaves it pending", async () => {
  const store = await mk();
  const results = [true, false, "throw"];
  store.setSync({
    write: async () => {
      const next = results.shift();
      if (next === "throw") throw new Error("down");
      return next;
    },
  });
  await store.addNote("C-1", "one");
  await tick();
  await store.addNote("C-1", "two");
  await tick();
  await store.addNote("C-1", "three");
  await tick();
  await tick();
  const delivered = Object.keys(store.deliveredMap());
  assert.equal(delivered.length, 1);
  const notes = store.exportAnswers().notes;
  assert.equal(delivered[0], notes[0].id);
});

test("a sync that resolves undefined does not count as delivered", async () => {
  const store = await mk();
  store.setSync({ write: async () => undefined });
  await store.addNote("C-1", "x");
  await tick();
  assert.deepEqual(store.deliveredMap(), {});
});

test("resendPending writes the pending entries in saved order, marks them, and stops at the first failure", async () => {
  const store = await mk();
  await store.addNote("C-1", "first");
  await store.addNote("C-1", "second");
  await store.addNote("C-1", "third");
  const noChannel = await store.resendPending();
  assert.deepEqual(noChannel, { sent: 0, failed: 3, total: 3 }, "no channel: nothing is attempted");
  const seen = [];
  let calls = 0;
  store.setSync({
    write: async (kind, entry) => {
      calls += 1;
      if (calls === 3) return false;
      seen.push(entry.text);
      return true;
    },
  });
  const first = await store.resendPending();
  assert.deepEqual(seen, ["first", "second"]);
  assert.deepEqual(first, { sent: 2, failed: 1, total: 3 });
  const second = await store.resendPending();
  assert.deepEqual(seen, ["first", "second", "third"], "only the one left is written again");
  assert.deepEqual(second, { sent: 1, failed: 0, total: 1 });
  assert.equal(Object.keys(store.deliveredMap()).length, 3);
  assert.deepEqual(await store.resendPending(), { sent: 0, failed: 0, total: 0 });
});

test("resendPending skips entries the agent already acked", async () => {
  const store = await mk();
  await store.addNote("C-1", "acked");
  await store.addNote("C-1", "open");
  const ackedId = store.exportAnswers().notes[0].id;
  const written = [];
  store.setSync({ write: async (kind, entry) => (written.push(entry.text), true) });
  await store.resendPending({ skip: new Set([ackedId]) });
  assert.deepEqual(written, ["open"]);
});

test("an agent ack counts as delivered even without a local mark", async () => {
  const store = await mk();
  await store.addNote("C-1", "n");
  const id = store.exportAnswers().notes[0].id;
  const entries = deliveryEntries(store.exportAnswers(), store.deliveredMap(), new Map([[id, { ackAt: "2026-12-06T13:00:00Z" }]]), BOARD);
  assert.equal(entries[0].sent, true);
  assert.equal(entries[0].deliveredAt, "2026-12-06T13:00:00Z");
});

test("the delivered map stays out of the export", async () => {
  const store = await mk();
  store.setSync({ write: async () => true });
  await store.addNote("C-1", "n");
  await tick();
  await tick();
  assert.equal(Object.keys(store.deliveredMap()).length, 1);
  assert.equal("delivered" in store.exportAnswers(), false);
});
