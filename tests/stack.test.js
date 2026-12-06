import assert from "node:assert/strict";
import test from "node:test";
import { createLocalStore, emptyOverlay, resolveState } from "../src/store.js";
import { mergeBoards } from "../src/writers.js";
import { normalizeBoard } from "../src/lite.js";
import {
  hasStack,
  latestOverride,
  memberStats,
  overrideStatus,
  resolvedHint,
  rosterBreakdown,
  routingChange,
  shown,
} from "../src/stack.js";

const NOW = new Date("2026-12-06T12:00:00Z");

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function board() {
  return {
    project: { id: "field", name: "Field", routingEditable: true },
    roster: [
      { id: "opus", name: "Opus", kind: "model", role: "Hard calls", model: "auto", effort: "high", resolved: { model: "opus", effort: "high" } },
      { id: "sonnet", name: "Sonnet", kind: "model", role: "Implementation", model: "auto", effort: "auto", resolved: { model: "sonnet", effort: "medium" } },
      { id: "builder-agent", name: "Builder agent", kind: "agent", role: "One task", model: "sonnet", effort: "medium" },
    ],
    routing: [
      { taskClass: "code", primary: "builder-agent", fallback: "sonnet", reviewer: "opus", rigor: { level: "standard", review: "second-model", tests: true }, model: "auto", effort: "auto", resolved: { model: "sonnet", effort: "medium" } },
    ],
    items: [
      { id: "CO-1", title: "Ask", by: ["sonnet", "builder-agent"], links: [{ type: "pr", number: 1 }, { type: "issue", number: 2 }] },
      { id: "CO-2", title: "Other", by: "opus", links: [{ type: "pr", number: 3 }] },
    ],
  };
}

test("a board with no roster stays quiet", () => {
  const { board: next, issues } = normalizeBoard({ project: { id: "n", name: "N" }, items: [{ id: "N-1", title: "One" }] }, NOW);
  assert.equal(hasStack(next), false);
  assert.equal(next.roster, undefined);
  assert.equal(next.routing, undefined);
  assert.deepEqual(rosterBreakdown(next), []);
  assert.equal(issues.some((item) => item.path.startsWith("/roster")), false);
});

test("bad roster and routing rows are dropped and a duplicate task class is named", () => {
  const { board: next, issues } = normalizeBoard(
    {
      project: { id: "n", name: "N", routingEditable: "yes" },
      roster: [
        { id: "auto", name: "Nope", kind: "model" },
        { id: "opus", name: "Opus", kind: "model", effort: "huge", model: "nope id" },
        { id: "opus", name: "Again", kind: "model" },
      ],
      routing: [
        { taskClass: "code", primary: "opus" },
        { taskClass: "code", primary: "opus", model: "sideways" },
        { taskClass: "", primary: "opus" },
      ],
      items: [{ id: "N-1", title: "One", by: ["opus", ""] }],
    },
    NOW,
  );
  assert.equal(next.project.routingEditable, undefined);
  assert.deepEqual(next.roster.map((member) => member.id), ["opus"]);
  assert.equal(next.roster[0].effort, undefined);
  assert.equal(next.roster[0].model, undefined);
  assert.deepEqual(next.routing.map((row) => row.taskClass), ["code"]);
  assert.deepEqual(next.items[0].by, ["opus"]);
  assert.ok(issues.some((item) => /Duplicate roster id/.test(item.message)));
  assert.ok(issues.some((item) => /Duplicate task class/.test(item.message)));
});

test("pending stays pending until the board shows the same model and effort", () => {
  const raw = board();
  const pending = resolveState(raw, {
    ...emptyOverlay(),
    routingOverrides: [{ id: "o1", at: "2026-12-06T12:00:00Z", taskClass: "code", model: "opus", effort: "high" }],
  });
  const override = latestOverride(pending.routingOverrides, { taskClass: "code" });
  assert.equal(overrideStatus(pending.routing[0], override), "pending");
  assert.equal(shown(pending.routing[0], "model"), "auto");
  assert.match(resolvedHint(pending, pending.routing[0], "auto", "auto"), /Sonnet/);
  assert.equal(resolvedHint(pending, pending.routing[0], "opus", "high"), "");
  const appliedBoard = structuredClone(raw);
  appliedBoard.routing[0].model = "opus";
  appliedBoard.routing[0].effort = "high";
  const applied = resolveState(appliedBoard, {
    ...emptyOverlay(),
    routingOverrides: [{ id: "o1", at: "2026-12-06T12:00:00Z", taskClass: "code", model: "opus", effort: "high" }],
  });
  assert.equal(overrideStatus(applied.routing[0], latestOverride(applied.routingOverrides, { taskClass: "code" })), "applied");
  assert.match(applied.activity.some((entry) => entry.text === "set code to model opus, effort high") ? "set code" : "", /set code/);
});

test("counts come from by and stay empty when by is absent", () => {
  const stats = memberStats(board());
  assert.equal(stats.find((row) => row.id === "sonnet").items, 1);
  assert.equal(stats.find((row) => row.id === "sonnet").prs, 1);
  assert.equal(stats.find((row) => row.id === "builder-agent").prs, 1);
  assert.equal(stats.find((row) => row.id === "opus").items, 1);
  assert.equal(rosterBreakdown({ roster: board().roster, items: [{ id: "N-1", title: "One" }] }).length, 0);
});

test("a later file cannot replace a routing row", () => {
  const merged = mergeBoards([
    { src: "data/coordinator.json", board: { project: { id: "field" }, routing: [{ taskClass: "code", primary: "sonnet" }] } },
    { src: "data/group-a.json", board: { project: { id: "field" }, routing: [{ taskClass: "code", primary: "opus" }, { taskClass: "audit", primary: "opus" }] } },
  ]);
  assert.deepEqual(
    merged.board.routing.map((row) => row.primary),
    ["sonnet", "opus"],
  );
  assert.match(merged.issues[0].message, /code/);
});

test("routing changes export with the answers and a read-only board refuses them", async () => {
  const store = createLocalStore({
    board: board(),
    env: { storage: undefined, localStorage: memoryStorage() },
  });
  await store.load();
  await store.setRouting({ taskClass: "code", model: "opus", effort: "high" });
  await store.setRouting({ agentId: "builder-agent", model: "auto", effort: "auto" });
  const exp = store.exportAnswers("2026-12-06T12:00:00Z");
  assert.equal(exp.routingOverrides.length, 2);
  assert.equal(exp.routingOverrides[0].taskClass, "code");
  assert.equal(exp.routingOverrides[0].model, "opus");
  assert.equal(exp.routingOverrides[0].effort, "high");
  assert.equal(exp.routingOverrides[1].agentId, "builder-agent");
  assert.equal(exp.routingOverrides[1].model, "auto");
  await assert.rejects(() => store.setRouting({ taskClass: "missing", model: "auto", effort: "auto" }), /Unknown task class/);
  assert.throws(() => routingChange({ project: {}, roster: [], routing: [] }, { taskClass: "code", model: "auto", effort: "auto" }), /read-only/);
});
