import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { before } from "node:test";
import {
  collectActivity,
  filterEvents,
  heatLevel,
  hottestCaption,
  isHumanDecision,
  prTotals,
  slotLabel,
  summarize,
  zonedParts,
} from "../src/analytics.js";
import { isoDay, sprintRange } from "../src/model.js";
import { emptyOverlay, resolveState } from "../src/store.js";

before(() => {
  if (typeof globalThis.location === "undefined") globalThis.location = { href: "http://localhost:8000/" };
});

const RANGE = { start: "2026-12-01", end: "2026-12-31", tz: "UTC" };

function board(extra = {}) {
  return {
    project: { id: "p", timezone: "UTC", operator: "you" },
    items: [],
    activity: [],
    repoActivity: [],
    ...extra,
  };
}

test("buckets an instant in the project timezone", () => {
  const parts = zonedParts("2026-12-05T03:30:00Z", "America/New_York");
  assert.deepEqual(parts, { day: "2026-12-04", hour: 22, weekday: 4 });
  const next = zonedParts("2026-12-05T05:30:00Z", "America/New_York");
  assert.equal(next.day, "2026-12-05");
  assert.equal(next.hour, 0);
  assert.equal(next.weekday, 5);
});

test("a sprint day follows the local date, not UTC", () => {
  const state = board({
    repoActivity: [{ type: "commit", group: "data", at: "2026-12-01T00:30:00Z", title: "late", sha: "abc" }],
  });
  const utc = collectActivity(state, RANGE);
  assert.equal(utc.length, 1);
  const pacific = collectActivity(state, { ...RANGE, tz: "America/Los_Angeles", start: "2026-11-01", end: "2026-11-30" });
  assert.equal(pacific.length, 1);
  assert.equal(pacific[0].day, "2026-11-30");
  assert.equal(collectActivity(state, { ...RANGE, tz: "America/Los_Angeles" }).length, 0);
});

test("linked pull requests count only with updated, and repoActivity wins on number", () => {
  const state = board({
    repoActivity: [{ type: "pr", group: "platform", at: "2026-12-02T15:00:00Z", state: "merged", number: 131, title: "From the feed", url: "javascript:alert(1)" }],
    items: [
      {
        id: "PLT-12",
        lane: "platform",
        links: [
          { type: "pr", number: 131, title: "From the item", state: "open", updated: "2026-12-06T16:12:00Z", url: "https://git.example.org/quarry/pull/131" },
          { type: "pr", number: 200, title: "No time", state: "open", url: "https://git.example.org/quarry/pull/200" },
          { type: "issue", number: 9, title: "Not a PR", state: "open", updated: "2026-12-02T12:00:00Z" },
          { type: "pr", number: 201, title: "Counted link", state: "review", updated: "2026-12-03T11:00:00Z", url: "https://git.example.org/quarry/pull/201", lane: "docs" },
        ],
      },
    ],
  });
  const events = collectActivity(state, RANGE);
  assert.deepEqual(events.map((ev) => ev.number).sort(), [131, 201]);
  const feed = events.find((ev) => ev.number === 131);
  assert.equal(feed.title, "From the feed");
  assert.equal(feed.state, "merged");
  assert.equal(feed.url, null);
  const link = events.find((ev) => ev.number === 201);
  assert.equal(link.group, "docs");
  assert.equal(link.source, "link");
  assert.equal(link.url, "https://git.example.org/quarry/pull/201");
});

test("skips commits and pull requests that are not well formed", () => {
  const events = collectActivity(
    board({
      repoActivity: [
        { type: "commit", group: "data", at: "not-a-date", title: "nope" },
        { type: "note", group: "data", at: "2026-12-02T10:00:00Z" },
        { group: "data", at: "2026-12-02T10:00:00Z" },
        null,
        { type: "commit", group: "web", at: "2026-11-02T10:00:00Z", title: "last month" },
      ],
    }),
    RANGE,
  );
  assert.equal(events.length, 0);
});

test("overlay confirmations and answers count, notes do not", () => {
  const base = board({
    items: [{ id: "DAT-7", lane: "data", links: [] }],
    activity: [{ id: "a-18", at: "2026-12-03T16:40:00Z", actor: "you", item: "DAT-7", text: "confirmed the snapshot bucket deletion as is" }],
  });
  const overlay = emptyOverlay();
  overlay.confirmations.push({ id: "c1", item: "DAT-7", at: "2026-12-02T15:00:00Z", object: { ok: true } });
  overlay.answers.push({ id: "a1", question: "q1", at: "2026-12-04T09:00:00Z", choice: "B", text: "" });
  overlay.notes.push({ id: "n1", item: "DAT-7", at: "2026-12-04T10:00:00Z", text: "after 02:00" });
  base.questions = [{ id: "q1", item: "DAT-7", options: [{ id: "B", label: "Keep it" }] }];
  const state = resolveState(base, overlay);
  const events = collectActivity(state, RANGE);
  assert.equal(events.filter((ev) => ev.type === "you").length, 2);
  assert.equal(events.find((ev) => ev.title.startsWith("confirmed ")).group, "data");
  assert.equal(isHumanDecision({ human: true, at: "2026-12-02T15:00:00Z", text: "moved to Done" }), false);
  const summary = summarize(filterEvents(events, { type: "you" }));
  assert.equal(summary.kpis.yours, 2);
  assert.equal(summary.kpis.commits, 0);
});

test("counters, the hottest hour, and the cell label", () => {
  const events = collectActivity(
    board({
      repoActivity: [
        { type: "pr", group: "data", at: "2026-12-01T15:10:00Z", state: "open", number: 1, title: "Open one" },
        { type: "pr", group: "data", at: "2026-12-01T15:20:00Z", state: "merged", number: 2, title: "Merged one" },
        { type: "pr", group: "data", at: "2026-12-01T15:30:00Z", state: "review", number: 3, title: "Review one" },
        { type: "commit", group: "web", at: "2026-12-01T15:40:00Z", sha: "aaa", title: "A commit" },
        { type: "commit", group: "platform", at: "2026-12-03T09:00:00Z", sha: "bbb", title: "Morning" },
      ],
    }),
    RANGE,
  );
  const summary = summarize(events);
  assert.deepEqual(summary.kpis, { open: 1, merged: 1, review: 1, commits: 2, yours: 0 });
  assert.equal(summary.caption, "Hottest hour: Tue 15:00 · 4 events");
  assert.equal(summary.heat[1][15].total, 4);
  assert.equal(summary.heat[1][15].commits, 1);
  assert.equal(summary.heat[1][15].prs, 3);
  assert.equal(slotLabel(1, 15, summary.heat[1][15]), "Tuesday 15:00, 1 commit, 3 pull requests");
  assert.equal(heatLevel(0, 4), 0);
  assert.equal(heatLevel(1, 4), 1);
  assert.equal(heatLevel(4, 4), 4);
  assert.equal(hottestCaption(null), "No events in this sprint yet");
  const data = summary.groups.find((g) => g.id === "data");
  assert.equal(data.open, 1);
  assert.equal(data.merged, 1);
  assert.equal(data.review, 1);
  assert.equal(filterEvents(events, { type: "commit" }).length, 2);
  assert.equal(filterEvents(events, { type: "pr", group: "web" }).length, 0);
});

test("the sample board's hottest hour is Tuesday 15:00", () => {
  const sample = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  const sprint = sample.sprints.find((s) => s.id === sample.currentSprint);
  const range = sprintRange(sprint);
  const events = collectActivity(sample, { start: isoDay(range.start), end: isoDay(range.end), tz: sample.project.timezone });
  const summary = summarize(events);
  assert.equal(summary.caption, "Hottest hour: Tue 15:00 · 8 events");
  assert.ok(summary.kpis.open > 0);
  assert.ok(summary.kpis.merged > 0);
  assert.ok(summary.kpis.review > 0);
  assert.ok(summary.kpis.commits > 0);
  for (const lane of ["platform", "data", "web", "docs"]) {
    assert.ok(events.some((ev) => ev.group === lane && ev.type === "commit"), lane);
  }
});

test("linked pull requests without `updated` still count on a large board (regression)", async () => {
  const { largeUndatedBoard } = await import("./fixtures/large-undated-board.js");
  const { collectUndated } = await import("../src/analytics.js");
  const state = largeUndatedBoard();
  const range = { start: "2026-12-01", end: "2026-12-31", tz: state.project.timezone };
  const dated = collectActivity(state, range);
  assert.equal(dated.length, 0, "nothing on the board has a time");
  const undated = collectUndated(state, "s-1", dated);
  assert.equal(undated.length, 80, "80 distinct linked PRs, the duplicate counted once");
  const summary = summarize(dated, undated);
  assert.equal(summary.kpis.open, 14);
  assert.equal(summary.kpis.merged, 26);
  assert.equal(summary.kpis.review, 14);
  assert.equal(summary.undated, 80);
  assert.equal(summary.groups.length, 8, "four lanes only hold items without links");
  assert.equal(summary.groups.reduce((n, g) => n + g.prs, 0), 80);
  assert.equal(summary.hottest, null, "undated PRs never reach the heatmap");
  assert.notEqual(summary.caption, "No events in this sprint yet");
  assert.match(summary.caption, /80 linked pull requests without an `updated` time/);
  // A dated PR with the same number wins over the undated link.
  const withFeed = { ...state, repoActivity: [{ type: "pr", number: 1001, state: "merged", group: "lane-2", at: "2026-12-03T12:00:00Z" }] };
  const datedFeed = collectActivity(withFeed, range);
  assert.equal(collectUndated(withFeed, "s-1", datedFeed).length, 79);
  // Another sprint's items are not counted.
  assert.equal(collectUndated(state, "s-0", []).length, 0);
});

test("prTotals counts repoActivity PRs and linked PRs like Analytics, once per number", () => {
  const state = {
    project: { timezone: "UTC" },
    items: [{ id: "T-1", sprint: "s1", links: [
      { type: "pr", number: 1, state: "open", updated: "2026-12-02T10:00:00Z" },
      { type: "pr", number: 2, state: "merged" },
      { type: "pr", number: 3, state: "draft" },
    ] }],
    repoActivity: [
      { type: "pr", number: 1, state: "merged", at: "2026-12-03T10:00:00Z" },
      { type: "pr", number: 10, state: "merged", at: "2026-12-04T10:00:00Z" },
      { type: "pr", number: 11, state: "merged", at: "2026-12-05T10:00:00Z" },
      { type: "pr", number: 12, state: "closed", at: "2026-12-05T11:00:00Z" },
      { type: "pr", number: 13, state: "merged", at: "2027-01-05T10:00:00Z" },
    ],
  };
  const totals = prTotals(state, "s1", RANGE);
  assert.deepEqual(totals.byState, { draft: 1, open: 0, review: 0, queued: 0, merged: 4, closed: 1 });
  assert.equal(totals.total, 6);
  const analytics = summarize(collectActivity(state, RANGE), []);
  assert.equal(analytics.kpis.merged, totals.byState.merged - 1); // the undated linked #2 is the only difference
});

test("shareSlices keeps at most six named slices, folds the rest into Other, and adds up to the total", async () => {
  const { shareSlices } = await import("../src/analytics.js");
  const counts = new Map([["a", 50], ["b", 20], ["c", 10], ["d", 8], ["e", 5], ["f", 4], ["g", 2], ["h", 1]]);
  const s = shareSlices(counts);
  assert.equal(s.total, 100);
  assert.deepEqual(s.slices.map((x) => (x.other ? "Other" : x.key)), ["a", "b", "c", "d", "e", "f", "Other"]);
  assert.equal(s.slices.at(-1).count, 3);
  assert.equal(s.slices.reduce((n, x) => n + x.count, 0), 100);
  assert.equal(s.slices[0].pct, 50);
  // Zeros are dropped; ties keep a stable order by key; six groups fit without an Other slice.
  assert.deepEqual(shareSlices(new Map([["x", 1], ["y", 1], ["z", 0]])).slices.map((x) => x.key), ["x", "y"]);
  assert.equal(shareSlices(new Map([["a", 1], ["b", 1], ["c", 1], ["d", 1], ["e", 1], ["f", 1]])).slices.length, 6);
  assert.deepEqual(shareSlices(new Map()), { total: 0, slices: [] });
});

test("shareSlices folds into Other once there are more than six groups, and marks Other apart from lane ids", async () => {
  const { shareSlices } = await import("../src/analytics.js");
  const seven = shareSlices(new Map([["a", 7], ["b", 6], ["c", 5], ["d", 4], ["e", 3], ["f", 2], ["g", 1]]));
  assert.equal(seven.slices.filter((s) => !s.other).length, 6);
  assert.equal(seven.slices.at(-1).other, true);
  // A lane whose id happens to be "__other" stays a lane.
  const odd = shareSlices(new Map([["__other", 2], ["x", 1]]));
  assert.deepEqual(odd.slices.map((s) => [s.key, Boolean(s.other)]), [["__other", false], ["x", false]]);
});
