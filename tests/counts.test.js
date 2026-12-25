import { test } from "node:test";
import assert from "node:assert/strict";
import { inSet, movement, underAgent } from "../src/counts.js";

const ctx = { state: { project: {}, items: [] }, now: new Date("2026-12-10T12:00:00Z"), today: new Date("2026-12-10T00:00:00Z") };
const items = ["todo", "in_progress", "in_review", "blocked", "done", "cancelled"].map((status) => ({ id: status, status, kind: "task" }));
const ids = (set) => inSet(set, items, ctx).map((i) => i.id);

test("one definition per concept: cancelled is never counted and done is never open", () => {
  assert.deepEqual(ids("all"), ["todo", "in_progress", "in_review", "blocked", "done"]);
  assert.deepEqual(ids("work"), ["todo", "in_progress", "in_review", "blocked"]);
  assert.deepEqual(ids("moving"), ["in_progress", "in_review"]);
  assert.deepEqual(ids("todo"), ["todo"]);
  assert.deepEqual(ids("blocked"), ["blocked"]);
  assert.equal(underAgent({ parentAgent: "a" }, "a"), true);
});

test("movement compares the latest snapshot with the newest one old enough", () => {
  const points = [
    { date: "2026-12-02", done: 10, total: 30 },
    { date: "2026-12-09", done: 18, total: 36 },
    { date: "2026-12-10", done: 21, total: 37 },
  ];
  assert.deepEqual(movement(points, { today: "2026-12-10", days: 1 }), { closed: 3, added: 1, net: -2, from: "2026-12-09", to: "2026-12-10" });
  assert.deepEqual(movement(points, { today: "2026-12-10", days: 7 }), { closed: 11, added: 7, net: -4, from: "2026-12-02", to: "2026-12-10" });
  assert.equal(movement(points.slice(1), { today: "2026-12-10", days: 7 }), null);
  // A gap is not "since yesterday".
  assert.equal(movement([points[0], points[2]], { today: "2026-12-10", days: 1 }), null);
  assert.equal(movement([], { today: "2026-12-10", days: 1 }), null);
});
