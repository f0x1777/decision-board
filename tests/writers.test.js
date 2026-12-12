import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseManifest } from "../src/catalog.js";
import { createLocalStore } from "../src/store.js";
import { agentTree, annotateAnswers, blockingItems, countLabel, mergeBoards } from "../src/writers.js";
import { formatNotice, interestingItems, newInteresting, webhookRequest } from "../scripts/notify-diff.mjs";

test("a source list is kept and a broken list is dropped", () => {
  const rows = parseManifest({
    boards: [
      { id: "quarry", name: "Quarry", src: ["data/coordinator.json", "data/group-a.json"] },
      { id: "bad", src: ["data/a.json", ""] },
      { id: "lumen", src: "data/lumen.json" },
    ],
  });
  assert.deepEqual(rows, [
    { id: "quarry", name: "Quarry", src: ["data/coordinator.json", "data/group-a.json"] },
    { id: "lumen", name: "lumen", src: "data/lumen.json" },
  ]);
});

test("merge keeps the first id and names both files", () => {
  const merged = mergeBoards([
    { src: "data/coordinator.json", board: { project: { id: "quarry", name: "Quarry", updatedAt: "2026-12-09T10:00:00.000Z" }, items: [{ id: "CO-1", title: "Ask" }] } },
    { src: "data/group-a.json", board: { project: { id: "quarry", name: "Quarry", updatedAt: "2026-12-09T08:00:00.000Z" }, items: [{ id: "GA-12", title: "Note" }, { id: "CO-1", title: "Other" }] } },
  ]);
  assert.deepEqual(merged.board.items.map((item) => item.id), ["CO-1", "GA-12"]);
  assert.equal(merged.board.items[0].title, "Ask");
  assert.equal(merged.board.project.updatedAt, "2026-12-09T08:00:00.000Z");
  assert.equal(merged.issues.length, 1);
  assert.match(merged.issues[0].message, /CO-1/);
  assert.match(merged.issues[0].message, /group-a\.json/);
  assert.match(merged.issues[0].message, /coordinator\.json/);
});

test("one file reports no duplicate", () => {
  const merged = mergeBoards([{ src: "data/sample.json", board: { project: { id: "quarry" }, items: [{ id: "A", title: "A" }] } }]);
  assert.equal(merged.issues.length, 0);
  assert.equal(merged.board.items.length, 1);
});

test("the agent tree is quiet without the fields and nests when they are set", () => {
  assert.deepEqual(agentTree({ items: [{ id: "A", title: "A", status: "todo", needs: "you", sprint: "s" }], currentSprint: "s" }), []);
  const tree = agentTree({
    project: {},
    currentSprint: "s",
    people: [{ id: "coordinator", name: "coordinator" }, { id: "builder", name: "builder" }],
    items: [
      { id: "GA-12", title: "Note", status: "todo", needs: "you", sprint: "s", agent: "builder", group: "group-a", parentAgent: "coordinator" },
      { id: "GA-9", title: "Wait", status: "blocked", needs: "agent", sprint: "s", agent: "builder", group: "group-a", parentAgent: "coordinator" },
    ],
  });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].id, "coordinator");
  assert.equal(tree[0].children[0].id, "group-a");
  assert.equal(tree[0].children[0].children[0].id, "builder");
  assert.equal(tree[0].children[0].children[0].pending, 1);
  assert.equal(tree[0].children[0].children[0].blocked, 1);
  assert.equal(tree[0].pending, 1);
  assert.match(countLabel(tree[0].children[0].children[0]), /1 pending/);
  assert.match(countLabel(tree[0].children[0].children[0]), /1 blocked/);
});

test("answers name the agent and stay quiet when the item has none", () => {
  const payload = annotateAnswers(
    { answers: [{ question: "q-1", choice: "A" }, { question: "q-2", choice: "B" }], confirmations: [{ item: "GA-12" }], notes: [{ item: "CO-1" }] },
    { items: [{ id: "GA-12", question: "q-1", agent: "builder" }, { id: "CO-1", question: "q-2" }] },
  );
  assert.equal(payload.answers[0].agent, "builder");
  assert.equal("agent" in payload.answers[1], false);
  assert.equal(payload.confirmations[0].agent, "builder");
  assert.equal("agent" in payload.notes[0], false);
});

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("a project loads both files and a later fetch can add a blocking item", async () => {
  let extra = { project: { id: "quarry", name: "Quarry" }, items: [{ id: "GA-12", title: "Note the rows", agent: "builder", group: "group-a", parentAgent: "coordinator" }] };
  const store = createLocalStore({
    sources: [
      { src: "data/coordinator.json", text: JSON.stringify({ project: { id: "quarry", name: "Quarry", operator: "you" }, items: [{ id: "CO-1", title: "Ask the operator", agent: "coordinator" }] }) },
      { src: "data/group-a.json", url: "https://example.test/group-a.json" },
    ],
    env: {
      storage: undefined,
      localStorage: memoryStorage(),
      fetch: async () => ({ ok: true, json: async () => extra }),
    },
  });
  const first = await store.load();
  assert.deepEqual(first.items.map((item) => item.id).sort(), ["CO-1", "GA-12"]);
  assert.equal(store.canFetch(), true);
  extra = {
    project: { id: "quarry", name: "Quarry" },
    items: [{ id: "GA-13", title: "Hold the batch", blocks: ["CO-1"], status: "todo", needs: "you", agent: "builder" }],
  };
  const next = await store.reload();
  assert.equal(blockingItems(next).some((item) => item.id === "GA-13"), true);
  await store.answer(next.questions.find(() => false) || "missing", "A", "").catch(() => {});
});

test("notify stays empty until a new pending or blocking item appears", () => {
  const before = { items: [{ id: "CO-1", title: "Ask", status: "todo", needs: "you" }] };
  const same = { items: [{ id: "CO-1", title: "Ask", status: "todo", needs: "you" }, { id: "CO-2", title: "Done", status: "done", needs: "you", blocks: ["CO-1"] }] };
  assert.deepEqual(newInteresting(before, same), []);
  const after = { items: [...same.items, { id: "GA-12", title: "Note the rows", status: "todo", needs: "you", blocks: ["CO-1"] }] };
  const found = newInteresting(before, after);
  assert.equal(found.length, 1);
  assert.match(formatNotice(found), /GA-12 pending blocking/);
  assert.equal(webhookRequest("", "hello"), null);
  assert.equal(webhookRequest("javascript:alert(1)", "hello"), null);
  const discord = webhookRequest("https://discord.com/api/webhooks/1/abc", "hello");
  assert.match(discord.init.body, /"content":"hello"/);
  const slack = webhookRequest("https://hooks.slack.com/services/T/B/x", "hello");
  assert.match(slack.init.body, /"text":"hello"/);
  const ntfy = webhookRequest("https://ntfy.sh/board", "hello");
  assert.equal(ntfy.init.body, "hello");
  assert.equal(webhookRequest("https://api.telegram.org/bot123/sendMessage", "hello", ""), null);
  const telegram = webhookRequest("https://api.telegram.org/bot123/sendMessage", "hello", "42");
  assert.match(telegram.init.body, /"chat_id":"42"/);
});

test("merging the quarry sources keeps roster and routing", () => {
  const sample = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  const group = JSON.parse(readFileSync(new URL("../data/quarry-group.json", import.meta.url), "utf8"));
  const merged = mergeBoards([
    { src: "data/sample.json", board: sample },
    { src: "data/quarry-group.json", board: group },
  ]);
  assert.equal(merged.board.roster.length, sample.roster.length);
  assert.equal(merged.board.routing.length, sample.routing.length);
  assert.ok(merged.board.roster.some((row) => row.id === "opus"));
  assert.ok(merged.board.routing.some((row) => row.taskClass === "code"));
  assert.equal(merged.board.project.color, "#2231dd");
});

test("snapshots from every board file are kept, in source order", () => {
  const snap = (date) => ({ date, counts: { done: 1 } });
  const { board } = mergeBoards([
    { src: "a", board: { project: { id: "p" }, snapshots: [snap("2026-12-01")] } },
    { src: "b", board: { project: { id: "p" }, snapshots: [snap("2026-12-02"), snap("2026-12-01")] } },
    { src: "c", board: { project: { id: "p" } } },
  ]);
  assert.deepEqual(board.snapshots.map((s) => s.date), ["2026-12-01", "2026-12-02", "2026-12-01"]);
  assert.equal(mergeBoards([{ src: "a", board: { project: { id: "p" } } }]).board.snapshots, undefined);
});

test("a cancelled item takes no confirmation, decision or answer, and raises no alerts", async () => {
  const board = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  for (const id of ["PLT-12", "WEB-9"]) board.items.find((i) => i.id === id).status = "cancelled";
  const store = createLocalStore({ board, env: { storage: undefined, localStorage: memoryStorage() } });
  const state = await store.load();
  const pkg = state.packages.find((p) => p.id === "pkg-plt-12");
  await assert.rejects(store.confirm("PLT-12", pkg.object), /cancelled/);
  await assert.rejects(store.decide("PLT-12", "not_yet"), /cancelled/);
  await assert.rejects(store.answer("q-web-9", "A"), /cancelled/);
  const pending = { id: "N-1", status: "cancelled", needs: "you", blocks: ["X"], sprint: state.currentSprint, kind: "task" };
  assert.equal(interestingItems({ items: [pending] }).size, 0);
  assert.equal(blockingItems({ currentSprint: state.currentSprint, items: [pending] }).length, 0);
});
