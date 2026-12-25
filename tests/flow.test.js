import assert from "node:assert/strict";
import { setLocale } from "../src/i18n.js";
import test, { before } from "node:test";
import { collectActivity, foldRepoEvents } from "../src/analytics.js";
import { groupProgress, sprintProgress } from "../src/model.js";
import {
  burnup,
  collectPrRecords,
  computeFlow,
  DEFAULT_STAGES,
  filterByStage,
  fmtHours,
  fmtMinutes,
  funnelOf,
  median,
  percentile,
  resolveStages,
  stageOf,
} from "../src/flow.js";

before(() => {
  if (typeof globalThis.location === "undefined") globalThis.location = { href: "http://localhost:8000/" };
});

const WINDOW = { start: "2026-12-01", end: "2026-12-07", tz: "UTC" };

function board(extra = {}) {
  return { project: { id: "p", timezone: "UTC", operator: "you" }, lanes: [], items: [], activity: [], repoActivity: [], ...extra };
}

const EVENTS = [
  { type: "pr_opened", number: 1, at: "2026-12-01T10:00:00Z", lane: "a" },
  { type: "pr_merged", number: 1, at: "2026-12-01T16:00:00Z", lane: "a", queueEnteredAt: "2026-12-01T15:00:00Z", ciMinutes: 10 },
  { type: "pr_opened", number: 2, at: "2026-12-02T00:00:00Z", group: "a" },
  { type: "pr_merged", number: 2, at: "2026-12-03T00:00:00Z", group: "a", ciMinutes: 20 },
  { type: "pr_merged", number: 3, at: "2026-12-05T00:00:00Z", lane: "b", openedAt: "2026-12-02T00:00:00Z" },
  { type: "pr_opened", number: 4, at: "2026-12-06T00:00:00Z", lane: "b" },
  { type: "review", number: 4, at: "2026-12-06T02:00:00Z", lane: "b" },
];

test("stages: defaults, custom entries, and bad ids dropped", () => {
  assert.deepEqual(resolveStages(board()).map((s) => s.id), DEFAULT_STAGES.map((s) => s.id));
  const custom = resolveStages(
    board({ project: { stages: [{ id: "todo", label: "To do", color: "blue" }, { id: "bad id" }, { id: "todo" }, { id: "ship", color: "url(x)" }] } }),
  );
  assert.deepEqual(custom, [
    { id: "todo", label: "To do", color: "blue" },
    { id: "ship", label: "ship", color: "mute" },
  ]);
  assert.equal(resolveStages(board({ project: { stages: [] } })).length, DEFAULT_STAGES.length);
});

test("a link's stage: own id, then same-named state, then the default mapping", () => {
  const stages = resolveStages(board());
  assert.equal(stageOf({ stage: "released", state: "open" }, stages), "released");
  assert.equal(stageOf({ stage: "nope", state: "queued" }, stages), "queue");
  assert.equal(stageOf({ state: "open" }, stages), "review");
  assert.equal(stageOf({ state: "merged" }, stages), "integrated");
  assert.equal(stageOf({}, stages), "");
  const mine = resolveStages(board({ project: { stages: [{ id: "merged" }, { id: "wip" }] } }));
  assert.equal(stageOf({ state: "merged" }, mine), "merged");
  assert.equal(stageOf({ state: "open" }, mine), "", "no default id in a custom list");
});

test("the funnel counts a pull request once and keeps an unstaged row", () => {
  const stages = resolveStages(board());
  const entries = [
    { number: 1, state: "open" },
    { number: 1, state: "open" },
    { number: 2, state: "merged" },
    { number: 3, stage: "released" },
    { number: 4 },
  ];
  const { rows, total } = funnelOf(entries, stages);
  assert.equal(total, 4);
  const by = Object.fromEntries(rows.map((r) => [r.id || "none", r.count]));
  assert.deepEqual(by, { draft: 0, review: 1, queue: 0, integrated: 1, released: 1, closed: 0, none: 1 });
  assert.deepEqual(filterByStage(entries, stages, new Set(["review"])).map((e) => e.number), [1, 1]);
  assert.equal(filterByStage(entries, stages, new Set()).length, 5);
  assert.deepEqual(filterByStage(entries, stages, new Set([""])).map((e) => e.number), [4]);
});

test("median, percentile and the hour formatter", () => {
  assert.equal(median([]), null);
  assert.equal(median([5]), 5);
  assert.equal(median([1, 9, 3, 7]), 5);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9);
  assert.equal(percentile([6, 24, 72], 0.9), 72);
  assert.equal(fmtHours(0.25), "15m");
  assert.equal(fmtHours(6.54), "6.5h");
  assert.equal(fmtHours(72), "3d");
  assert.equal(fmtHours(null), "n/a");
});

test("lifecycle events fold into one pull request record each", () => {
  const records = collectPrRecords(board({ repoActivity: EVENTS }));
  const one = records.find((r) => r.number === 1);
  assert.equal(one.state, "merged");
  assert.equal(one.openedAt, "2026-12-01T10:00:00.000Z");
  assert.equal(one.mergedAt, "2026-12-01T16:00:00.000Z");
  assert.equal(one.ciMinutes, 10);
  assert.equal(records.find((r) => r.number === 3).openedAt, "2026-12-02T00:00:00.000Z");
  assert.equal(records.find((r) => r.number === 4).state, "review");
  assert.equal(records.length, 4);
});

test("a merged link's `updated` stands in for the merge time, and events win", () => {
  const links = [{ type: "pr", number: 7, title: "x", state: "merged", updated: "2026-12-02T08:00:00Z", lane: "a" }];
  const state = board({ items: [{ id: "I", lane: "a", links }] });
  assert.equal(collectPrRecords(state)[0].mergedAt, "2026-12-02T08:00:00.000Z");
  state.repoActivity = [{ type: "pr_merged", number: 7, at: "2026-12-02T09:30:00Z" }];
  const [rec] = collectPrRecords(state);
  assert.equal(rec.mergedAt, "2026-12-02T09:30:00.000Z");
  assert.equal(rec.lane, "a", "lane from the link survives");
});

test("flow: merged per day with a 7-day average, cycle, queue, CI, lanes, funnel", () => {
  const flow = computeFlow(board({ repoActivity: EVENTS }), WINDOW);
  assert.equal(flow.merged.total, 3);
  const day = (d) => flow.merged.days.find((x) => x.day === d);
  assert.equal(day("2026-12-01").merged, 1);
  assert.equal(day("2026-12-02").merged, 0);
  assert.equal(day("2026-12-05").merged, 1);
  assert.equal(day("2026-12-01").avg7, 0.14);
  assert.equal(day("2026-12-05").avg7, 0.43);
  assert.equal(flow.merged.days.length, 7);
  assert.deepEqual({ n: flow.cycle.n, median: flow.cycle.median, p90: flow.cycle.p90 }, { n: 3, median: 24, p90: 72 });
  assert.deepEqual({ n: flow.queue.n, median: flow.queue.median }, { n: 1, median: 1 });
  assert.deepEqual({ n: flow.ci.n, median: flow.ci.median, p90: flow.ci.p90, total: flow.ci.total }, { n: 2, median: 15, p90: 20, total: 30 });
  assert.deepEqual(flow.throughput.lanes, [
    { lane: "a", merged: 2, cycleMedian: 15 },
    { lane: "b", merged: 1, cycleMedian: 72 },
  ]);
  const by = Object.fromEntries(flow.funnel.rows.map((r) => [r.id, r.count]));
  assert.equal(by.integrated, 3);
  assert.equal(by.review, 1);
  assert.equal(flow.cycle.missing, "");
});

test("flow: the lane filter narrows every section", () => {
  const flow = computeFlow(board({ repoActivity: EVENTS }), { ...WINDOW, lane: "b" });
  assert.equal(flow.merged.total, 1);
  assert.equal(flow.cycle.n, 1);
  assert.equal(flow.queue.missing.includes("queueEnteredAt"), true);
});

test("flow: merges outside the window are not counted, but still feed the average", () => {
  const flow = computeFlow(board({ repoActivity: [{ type: "pr_merged", number: 1, at: "2026-11-30T10:00:00Z", lane: "a" }] }), WINDOW);
  assert.equal(flow.merged.total, 0);
  assert.equal(flow.merged.missing, "");
  assert.equal(flow.merged.days[0].avg7, 0.14);
});

test("flow: empty sections name the field they need", () => {
  const flow = computeFlow(board(), WINDOW);
  assert.match(flow.merged.missing, /mergedAt/);
  assert.match(flow.cycle.missing, /openedAt/);
  assert.match(flow.queue.missing, /queueEnteredAt/);
  assert.match(flow.ci.missing, /ciMinutes/);
  assert.match(flow.throughput.missing, /lane/);
  assert.match(flow.funnel.missing, /links/);
  assert.match(flow.burnup.missing, /snapshots/);
});

test("flow: ignores events with a bad date, a negative or text ciMinutes", () => {
  const flow = computeFlow(
    board({
      repoActivity: [
        { type: "pr_merged", number: 1, at: "not a date" },
        { type: "pr_opened", number: 2, at: "2026-12-01T00:00:00Z" },
        { type: "pr_merged", number: 2, at: "2026-12-01T02:00:00Z", ciMinutes: -4 },
        { type: "pr_merged", number: 3, at: "2026-12-01T02:00:00Z", ciMinutes: "9" },
      ],
    }),
    WINDOW,
  );
  assert.equal(flow.merged.total, 2);
  assert.equal(flow.ci.n, 0);
  assert.equal(flow.cycle.n, 1);
});

test("burn-up: dates inside the window, total from counts or `total`, newest entry wins a date", () => {
  const state = board({
    snapshots: [
      { date: "2026-11-30", counts: { done: 1, todo: 9 } },
      { date: "2026-12-02", counts: { done: 2, todo: 8 } },
      { date: "2026-12-04", counts: { done: 5, todo: 5 }, total: 12 },
      { date: "2026-12-04", counts: { done: 6, todo: 4 } },
      { date: "bad", counts: { done: 1 } },
      { date: "2026-12-05" },
    ],
  });
  const { points, max, missing } = burnup(state, WINDOW);
  assert.deepEqual(points.map(({ byState, ...p }) => p), [
    { date: "2026-12-02", total: 10, done: 2, t: 0 },
    { date: "2026-12-04", total: 10, done: 6, t: 1 },
  ]);
  assert.equal(max, 10);
  assert.equal(missing, "");
  assert.deepEqual(points[1].byState, { done: 6, review: 0, progress: 0, blocked: 0, todo: 4 });
  assert.match(burnup(board({ snapshots: [{ date: "2026-10-01", counts: { done: 1 } }] }), WINDOW).missing, /inside this sprint/);
});

test("Analytics counts a lifecycle pull request once, at its merge time", () => {
  const folded = foldRepoEvents(EVENTS);
  assert.equal(folded.filter((e) => e.type === "pr").length, 4);
  const events = collectActivity(board({ repoActivity: EVENTS }), WINDOW);
  const merged = events.filter((e) => e.state === "merged");
  assert.equal(merged.length, 3);
  assert.equal(merged.find((e) => e.number === 1).at, "2026-12-01T16:00:00.000Z");
  assert.equal(events.find((e) => e.number === 4).state, "review");
  assert.equal(events.find((e) => e.number === 1).group, "a");
});

// ---------- review findings on #28 ----------

test("the lane alias reaches commit and legacy pr events", () => {
  const events = collectActivity(
    board({
      repoActivity: [
        { type: "commit", at: "2026-12-02T10:00:00Z", sha: "abc", lane: "a", group: "old" },
        { type: "pr", at: "2026-12-02T11:00:00Z", number: 9, state: "open", lane: "a" },
      ],
    }),
    WINDOW,
  );
  assert.deepEqual(events.map((e) => e.group), ["a", "a"]);
});

test("lifecycle events sort by instant, not by text", () => {
  // 02:00+02:00 is 00:00Z, earlier than 01:00Z, though it sorts later as text.
  const folded = foldRepoEvents([
    { type: "pr_opened", number: 7, at: "2026-12-02T01:00:00Z", title: "later" },
    { type: "pr_opened", number: 7, at: "2026-12-02T02:00:00+02:00", title: "earlier" },
  ]);
  assert.equal(folded.length, 1);
  assert.equal(folded[0].at, "2026-12-02T01:00:00Z");
  assert.equal(folded[0].title, "later");
});

test("events with no number and no url stay separate PR records", () => {
  const records = collectPrRecords(
    board({
      repoActivity: [
        { type: "pr_merged", at: "2026-12-02T10:00:00Z", title: "one" },
        { type: "pr_merged", at: "2026-12-03T10:00:00Z", title: "two" },
      ],
    }),
  );
  assert.equal(records.length, 2);
  assert.equal(records[0].url, null);
});

test("a link with no url keeps url null and a lone funnel entry counts once each", () => {
  const records = collectPrRecords(board({ lanes: [{ id: "a", links: [{ type: "pr", title: "x", state: "open" }, { type: "pr", title: "y", state: "open" }] }] }));
  assert.equal(records.length, 2);
  assert.ok(records.every((r) => r.url === null));
});

test("burn-up positions follow elapsed days", () => {
  const snap = (date) => ({ date, counts: { done: 1, todo: 1 } });
  const { points } = burnup(board({ snapshots: [snap("2026-12-01"), snap("2026-12-02"), snap("2026-12-09")] }), {});
  assert.deepEqual(points.map((p) => Number(p.t.toFixed(3))), [0, 0.125, 1]);
  assert.equal(burnup(board({ snapshots: [snap("2026-12-01")] }), {}).points[0].t, 0.5);
});

test("sprintProgress is the one definition of progress and the burn-up ends on it", () => {
  const items = [{ status: "done" }, { status: "done" }, { status: "in_review" }, { status: "in_progress" }, { status: "blocked" }, { status: "todo" }];
  assert.deepEqual(sprintProgress(items), { total: 6, done: 2, review: 1, progress: 1, moving: 2, blocked: 1, todo: 1, pct: 33 });
  assert.deepEqual(sprintProgress([]), { total: 0, done: 0, review: 0, progress: 0, moving: 0, blocked: 0, todo: 0, pct: 0 });
  const state = board({ snapshots: [{ date: "2026-12-02", counts: { done: 1, todo: 5 } }] });
  const live = { date: "2026-12-05", total: 6, done: 2 };
  const last = burnup(state, { ...WINDOW, live }).points.at(-1);
  assert.deepEqual([last.date, last.done, last.total], ["2026-12-05", 2, 6]);
  assert.equal(last.live, true);
  assert.equal(burnup(board({}), { ...WINDOW, live }).points.length, 0); // no snapshots: nothing invented
  assert.equal(burnup(state, { ...WINDOW, live: { ...live, date: "2027-02-01" } }).points.length, 1); // outside the window
});

test("groupProgress reports item progress per lane, most remaining first, with open linked work", () => {
  const lanes = [{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }, { id: "c", name: "Gamma" }];
  const items = [
    { lane: "a", status: "done", links: [{ type: "pr", state: "merged" }] },
    { lane: "a", status: "in_review", links: [{ type: "pr", state: "review" }, { type: "pr", state: "queued" }, { type: "issue", state: "open" }, { type: "issue", state: "closed" }, { type: "issue" }] },
    { lane: "b", status: "todo" },
    { lane: "b", status: "blocked" },
    { lane: "b", status: "in_progress", links: [{ type: "pr", state: "draft" }] },
    { lane: "x", status: "done" },
  ];
  const rows = groupProgress(items, lanes);
  assert.deepEqual(rows.map((r) => r.lane.id), ["b", "a", "x"]);
  const [b, a, x] = rows;
  assert.deepEqual([b.total, b.done, b.pct, b.todo, b.blocked, b.progress, b.review, b.remaining, b.openPrs, b.openIssues], [3, 0, 0, 1, 1, 1, 0, 3, 1, 0]);
  assert.deepEqual([a.total, a.done, a.pct, a.review, a.remaining, a.openPrs, a.openIssues], [2, 1, 50, 1, 1, 2, 1]);
  assert.equal(x.lane.name, "x"); // an unknown lane id keeps its id as the name
  assert.equal(groupProgress([], lanes).length, 0);
});

test("today is the live count even when a snapshot of the same day exists", () => {
  const state = board({ snapshots: [{ date: "2026-12-02", counts: { done: 4, todo: 4, cancelled: 2 } }, { date: "2026-12-05", counts: { done: 4, todo: 4 } }] });
  const { points } = burnup(state, { ...WINDOW, live: { date: "2026-12-05", total: 3, done: 0 } });
  assert.equal(points.length, 2);
  assert.equal(points[0].total, 8); // cancelled items are out of scope, as in sprintProgress
  assert.deepEqual([points[1].done, points[1].total, points[1].live], [0, 3, true]);
});

test("durations use the board language's decimal mark", () => {
  setLocale("es");
  try {
    assert.equal(fmtHours(6.54), "6,5h");
    assert.equal(fmtMinutes(120.5), "2h");
  } finally {
    setLocale("en");
  }
});
