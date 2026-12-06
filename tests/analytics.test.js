import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { before } from "node:test";
import {
  collectActivity,
  filterEvents,
  heatLevel,
  hottestCaption,
  isHumanDecision,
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
