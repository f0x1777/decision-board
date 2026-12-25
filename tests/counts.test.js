import { test } from "node:test";
import assert from "node:assert/strict";
import { inSet, underAgent } from "../src/counts.js";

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
