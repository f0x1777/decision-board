import assert from "node:assert/strict";
import test from "node:test";
import { backlogSteps, forecast, recentWindow , mergeDays, runsByMember } from "../src/anstats.js";

const p = (date, done, total) => ({ date, done, total });

test("backlog steps split scope change into added and removed", () => {
  const steps = backlogSteps([p("2026-12-01", 0, 10), p("2026-12-02", 2, 13), p("2026-12-05", 5, 11)]);
  assert.deepEqual(steps.map((s) => [s.added, s.removed, s.done, s.days]), [[3, 0, 2, 1], [0, 2, 3, 3]]);
});

test("the recent window starts at the newest snapshot at least a week old", () => {
  const w = recentWindow([p("2026-12-01", 0, 10), p("2026-12-03", 1, 10), p("2026-12-08", 3, 12), p("2026-12-10", 8, 12)]);
  assert.deepEqual([w.from, w.days, w.done, w.added, w.open], ["2026-12-03", 7, 7, 2, -5]);
  assert.equal(recentWindow([p("2026-12-01", 0, 1)]), null);
});

test("the forecast compares the recent pace with the days left", () => {
  const points = [p("2026-12-01", 0, 100), p("2026-12-08", 70, 100)];
  const at = (end) => forecast({ total: 100, done: 70, today: "2026-12-08", end, points });
  assert.deepEqual([at("2026-12-11").state, at("2026-12-11").needed], ["ontrack", 10]);
  assert.deepEqual([at("2026-12-10").state, at("2026-12-10").short], ["behind", 10]);
  assert.equal(at("2026-12-01").state, "ended");
  assert.equal(forecast({ total: 5, done: 5, today: "2026-12-08", end: "2026-12-31", points }).state, "done");
  assert.equal(forecast({ total: 5, done: 1, today: "2026-12-08", end: "2026-12-31", points: [] }).state, "unknown");
});

test("merge medians are blank below five pull requests, never zero", () => {
  const at = (iso) => ({ day: iso.slice(0, 10), hour: Number(iso.slice(11, 13)) });
  const pr = (day, hours) => ({ mergedAt: `${day}T12:00:00Z`, openedAt: `${day}T${String(12 - hours).padStart(2, "0")}:00:00Z` });
  const records = [1, 2, 3, 4, 10].map((h) => pr("2026-12-02", h)).concat([1, 2, 3, 4].map((h) => pr("2026-12-03", h)));
  const [busy, quiet] = mergeDays(records, ["2026-12-02", "2026-12-03"], at);
  assert.equal(busy.n, 5);
  assert.equal(busy.open, 3);
  assert.equal(busy.queue, null);
  assert.equal(busy.hours[12], 5);
  assert.equal(quiet.open, null);
});

test("runs are summed per member inside the range only", () => {
  const usage = [{ date: "2026-12-01", member: "a", runs: 9 }, { date: "2026-12-02", member: "a", runs: 2 }, { date: "2026-12-03", member: "b", runs: 5 }];
  assert.deepEqual(runsByMember(usage, "2026-12-02", "2026-12-03"), [{ member: "b", runs: 5 }, { member: "a", runs: 2 }]);
});
