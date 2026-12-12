import assert from "node:assert/strict";
import test from "node:test";
import { prMergeStatus, progressOf, spanRange } from "../src/model.js";
import { readRoadmapGroup, readRoadmapScope, writeRoadmapGroup, writeRoadmapScope } from "../src/prefs.js";

test("a roadmap merge mark comes only from pull requests", () => {
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "merged" }, { type: "pr", state: "merged" }] }),
    { kind: "merged", label: "Merged" },
  );
  assert.deepEqual(
    prMergeStatus({
      links: [
        { type: "pr", state: "merged" },
        { type: "issue", state: "open" },
        { type: "pr", state: "review" },
      ],
    }),
    { kind: "partial", label: "1/2 merged" },
  );
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "open" }, { type: "pr", state: "review" }] }),
    { kind: "review", label: "In review" },
  );
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "draft" }] }).label, "In review");
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "queued" }] }).label, "In review");
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "closed" }] }), null);
  assert.equal(prMergeStatus({ links: [{ type: "issue", state: "merged" }] }), null);
  assert.equal(prMergeStatus({}), null);
});

test("the roadmap group choice stays in local storage and ignores a bad value", () => {
  assert.equal(writeRoadmapGroup("agent"), "agent");
  assert.equal(readRoadmapGroup(), "agent");
  assert.equal(writeRoadmapGroup("none"), "none");
  assert.equal(readRoadmapGroup(), "none");
  assert.equal(writeRoadmapGroup("week"), "lane");
  assert.equal(readRoadmapGroup(), "lane");
});

test("roadmap progress counts done of total and splits the rest by status", () => {
  const p = progressOf([
    { status: "done" },
    { status: "done" },
    { status: "in_progress" },
    { status: "in_review" },
    { status: "blocked" },
    { status: "todo" },
    { status: "something-new" },
  ]);
  assert.equal(p.total, 7);
  assert.equal(p.done, 2);
  assert.equal(p.pct, 28);
  assert.deepEqual(p.counts, { done: 2, in_review: 1, in_progress: 1, blocked: 1, todo: 2 });
  assert.equal(progressOf([{ status: "done" }, { status: "done" }, { status: "done" }]).pct, 100);
  // Rounds down: 199 of 200 is not 100%.
  const almost = Array.from({ length: 200 }, (_, i) => ({ status: i ? "done" : "todo" }));
  assert.equal(progressOf(almost).pct, 99);
  assert.deepEqual(progressOf([]), { total: 0, done: 0, pct: 0, counts: { done: 0, in_review: 0, in_progress: 0, blocked: 0, todo: 0 } });
});

test("the everything window covers every sprint and every dated item", () => {
  const sprints = [
    { id: "a", start: "2026-03-02", length: 2 },
    { id: "b", start: "2026-03-16", length: "month" },
  ];
  const items = [
    { start: "2026-02-20", due: "2026-03-03" },
    { start: "2026-04-01", due: "2026-04-30" },
    { start: "2026-04-05" },
    { start: "2026-05-10", due: "2026-05-01" },
  ];
  const r = spanRange(sprints, items);
  assert.equal(r.start.toISOString().slice(0, 10), "2026-02-20");
  assert.equal(r.end.toISOString().slice(0, 10), "2026-04-30");
  assert.equal(r.days, 70);
  assert.equal(r.weeks.length, 10);
  assert.equal(spanRange([], [{ start: "2026-01-01" }]), null);
});

test("the roadmap scope stays in local storage and ignores a bad value", () => {
  assert.equal(readRoadmapScope(), "sprint");
  assert.equal(writeRoadmapScope("all"), "all");
  assert.equal(readRoadmapScope(), "all");
  assert.equal(writeRoadmapScope("forever"), "sprint");
  assert.equal(readRoadmapScope(), "sprint");
});

test("sprintProgress rounds down: 199 of 200 is not 100%, and progressOf agrees", async () => {
  const { sprintProgress, progressOf } = await import("../src/model.js");
  const items = Array.from({ length: 200 }, (_, i) => ({ status: i < 199 ? "done" : "todo" }));
  assert.equal(sprintProgress(items).pct, 99);
  assert.equal(progressOf(items).pct, 99);
  assert.equal(sprintProgress(items.map(() => ({ status: "done" }))).pct, 100);
  assert.equal(sprintProgress([{ status: "weird" }, {}]).todo, 2);
});

test("sprintProgress leaves cancelled items out of numerator and denominator", async () => {
  const { sprintProgress, progressOf, turn } = await import("../src/model.js");
  const items = [{ status: "done" }, { status: "todo" }, { status: "cancelled" }, { status: "cancelled" }];
  assert.deepEqual(sprintProgress(items), { total: 2, done: 1, review: 0, progress: 0, moving: 0, blocked: 0, todo: 1, pct: 50 });
  assert.equal(progressOf(items).total, 2);
  assert.equal(sprintProgress([{ status: "cancelled" }]).pct, 0);
  assert.equal(turn({ id: "x", kind: "decision", status: "cancelled" }, { decisions: [], questions: [] }), "cancelled");
});

test("sprintProgress totals match for the lane view: one done plus one cancelled is 1 of 1", async () => {
  const { sprintProgress } = await import("../src/model.js");
  assert.equal(sprintProgress([{ status: "done" }, { status: "cancelled" }]).total, 1);
});
