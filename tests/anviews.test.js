import "./helpers/fakedom.js";
import assert from "node:assert/strict";
import test from "node:test";
import { decisionVerb } from "../src/analytics.js";
import { forecast } from "../src/anstats.js";
import { progressCharts } from "../src/views/charts.js";
import { intakeSection, paceSection } from "../src/views/flow.js";

const todayIso = "2026-12-20";
const point = (date, done) => ({ date, done, total: 10, byState: { todo: 10 - done, review: 0, progress: 0, blocked: 0 } });
const flowOf = (stored, live = []) => ({ stored: { points: stored, scoped: true }, burnup: { points: [...stored, ...live], scoped: true } });
const pace = (flow) => paceSection(flow, { start: "2026-12-01", end: "2026-12-31", todayIso, progress: { total: 10, done: 5 }, open: new Set() });
const days = (el) => el.find("day").map((c) => c.dataset.day);

test("the progress charts include today's live count", () => {
  const [total, states] = progressCharts(flowOf([point("2026-12-19", 2)], [point(todayIso, 5)]), { todayIso, open: new Set() });
  assert.match(total.find("numbers")[0].textContent, /Dec 20105/);
  assert.match(states.find("numbers")[0].textContent, /Dec 200005/);
});

test("pace shows the last 7 calendar days and says when its data is old", () => {
  const el = pace(flowOf([point("2026-12-01", 0), point("2026-12-02", 1), point("2026-12-15", 2), point("2026-12-16", 3)]));
  assert.deepEqual(days(el), ["2026-12-15", "2026-12-16"]);
  assert.equal(el.find("stale").length, 1);
  assert.equal(pace(flowOf([point("2026-12-19", 1), point(todayIso, 2)])).find("stale").length, 0);
});

test("the backlog counts the last 7 calendar days and says when its data is old", () => {
  const row = (date) => ({ date, opened: 1, closed: 1 });
  const intake = (issueDays, stored = []) => intakeSection({ issueDays }, flowOf(stored), { todayIso, open: new Set() });
  const el = intake([row("2026-12-02"), row("2026-12-15")]);
  assert.deepEqual(days(el), ["2026-12-15"]);
  assert.equal(el.find("stale").length, 1);
  const outside = intake([row("2026-12-02")]);
  assert.deepEqual([days(outside), outside.find("stale").length, outside.find("missing").length], [[], 1, 0]);
  assert.equal(intake([], [point("2026-12-01", 0), point("2026-12-09", 1)]).find("stale").length, 1);
});

test("a note is never a confirmation", () => {
  assert.equal(decisionVerb({ kind: "note", human: true, text: "confirmó el proveedor que llega el lunes" }), null);
  assert.equal(decisionVerb({ kind: "note", verb: "confirmed" }), null);
});

test("the forecast ignores snapshots dated after today", () => {
  const points = [point("2026-12-01", 0), point("2026-12-20", 5), point("2026-12-30", 10)];
  const out = forecast({ total: 10, done: 5, today: todayIso, end: "2026-12-31", points });
  assert.equal(out.recent.to, todayIso);
});
