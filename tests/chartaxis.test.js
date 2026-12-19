import assert from "node:assert/strict";
import test from "node:test";
import { averageHours, chartWindow, filterDays, fmtTick, fmtValue, labelStride, niceTicks, normalizeChartPrefs, visibleTotal } from "../src/chartaxis.js";

test("niceTicks gives round steps that reach the max", () => {
  assert.deepEqual(niceTicks(28), { top: 30, step: 10, ticks: [0, 10, 20, 30] });
  assert.deepEqual(niceTicks(7).ticks, [0, 2, 4, 6, 8]);
  assert.deepEqual(niceTicks(3).ticks, [0, 1, 2, 3]);
  assert.deepEqual(niceTicks(1).ticks, [0, 1]);
  assert.deepEqual(niceTicks(130).ticks, [0, 50, 100, 150]);
  for (const max of [1, 2, 5, 9, 11, 17, 42, 99, 101, 999, 1234]) {
    const { ticks, top, step } = niceTicks(max);
    assert.ok(top >= max, `top ${top} >= ${max}`);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${max}: ${ticks.length} ticks`);
    assert.ok(Number.isInteger(step) && /^[125]0*$/.test(String(step)), `${max}: step ${step}`);
  }
});

test("niceTicks handles an empty axis and fractional data", () => {
  assert.deepEqual(niceTicks(0), { top: 1, step: 1, ticks: [0, 1] });
  assert.deepEqual(niceTicks(Number.NaN).ticks, [0, 1]);
  assert.deepEqual(niceTicks(0.6, { integer: false }).ticks, [0, 0.2, 0.4, 0.6]);
  assert.deepEqual(niceTicks(1.3, { integer: false }).ticks, [0, 0.5, 1, 1.5]);
});

test("fmtTick prints whole numbers in full and compacts from 10K", () => {
  assert.equal(fmtTick(0), "0");
  assert.equal(fmtTick(250), "250");
  assert.equal(fmtTick(20000), "20K");
  assert.equal(fmtTick(0.25), "0.25");
});

test("chartWindow: sprint keeps every day, 7 and 14 end at today", () => {
  const sprint = { start: "2026-12-01", end: "2026-12-31" };
  const all = chartWindow({ ...sprint, today: "2026-12-12", range: "sprint" });
  assert.equal(all.days.length, 31);
  assert.equal(all.days[0], "2026-12-01");
  const week = chartWindow({ ...sprint, today: "2026-12-12", range: "7" });
  assert.deepEqual(week, { start: "2026-12-06", end: "2026-12-12", days: ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"] });
  const two = chartWindow({ ...sprint, today: "2026-12-05", range: "14" });
  assert.equal(two.start, "2026-11-22", "reaches before the sprint start");
  assert.equal(two.days.length, 14);
});

test("chartWindow clamps today into the sprint and ignores unknown ranges", () => {
  const sprint = { start: "2026-12-01", end: "2026-12-31" };
  assert.equal(chartWindow({ ...sprint, today: "2027-02-01", range: "7" }).end, "2026-12-31");
  const early = chartWindow({ ...sprint, today: "2026-11-01", range: "7" });
  assert.deepEqual([early.start, early.end], ["2026-12-01", "2026-12-07"]);
  assert.equal(chartWindow({ ...sprint, today: "2026-12-12", range: "30" }).days.length, 31);
});

test("filterDays keeps the days inside a window", () => {
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  assert.deepEqual(filterDays(days, { start: "2026-12-02", end: "2026-12-03" }), ["2026-12-02", "2026-12-03"]);
});

test("labelStride thins labels on narrow widths", () => {
  assert.equal(labelStride(7, 700), 1);
  assert.equal(labelStride(31, 1500), 1);
  assert.equal(labelStride(31, 700), 2);
  assert.equal(labelStride(31, 360), 7);
  assert.equal(labelStride(31, 0), 14);
  assert.equal(labelStride(24, 700, 24, [1, 2, 3, 4, 6, 12]), 1);
  assert.equal(labelStride(24, 330, 24, [1, 2, 3, 4, 6, 12]), 2);
});

test("averageHours divides each hour by the days in the range", () => {
  const events = [
    { type: "pr", day: "2026-12-01", hour: 9 },
    { type: "pr", day: "2026-12-02", hour: 9 },
    { type: "commit", day: "2026-12-02", hour: 9 },
    { type: "you", day: "2026-12-03", hour: 22 },
    { type: "pr", day: "2026-11-30", hour: 9 },
  ];
  const hours = averageHours(events, ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  assert.equal(hours.length, 24);
  assert.deepEqual(hours[9], { hour: 9, prs: 0.5, commits: 0.25, yours: 0, total: 0.75 });
  assert.equal(hours[22].yours, 0.25);
  assert.equal(averageHours(events, [])[9].total, 0);
});

test("visibleTotal sums only the series that are on", () => {
  const cell = { prs: 3, commits: 5, yours: 1 };
  assert.equal(visibleTotal(cell, { pr: true, commit: true, you: true }), 9);
  assert.equal(visibleTotal(cell, { pr: true, commit: false, you: false }), 3);
});

test("normalizeChartPrefs falls back to defaults and never hides every series", () => {
  assert.deepEqual(normalizeChartPrefs(null), { range: "sprint", series: { pr: true, commit: true, you: true }, avg: false, table: false });
  assert.deepEqual(normalizeChartPrefs({ range: "7", series: { pr: false, commit: "x" }, avg: true, table: 1 }), {
    range: "7",
    series: { pr: false, commit: true, you: true },
    avg: true,
    table: false,
  });
  assert.equal(normalizeChartPrefs({ range: "<script>" }).range, "sprint");
  assert.deepEqual(normalizeChartPrefs({ series: { pr: false, commit: false, you: false } }).series, { pr: true, commit: true, you: true });
});

test("every delivery chart label has a Spanish translation", async () => {
  const { translate } = await import("../src/i18n.js");
  const keys = ["an.chart.range", "an.chart.range.sprint", "an.chart.range.14", "an.chart.range.7", "an.chart.series", "an.chart.pr", "an.chart.commit", "an.chart.you", "an.chart.table", "an.chart.yDay", "an.chart.yHour", "an.chart.yAvg", "an.chart.xHour", "an.chart.hourMode", "an.chart.oneDay", "an.chart.average", "an.chart.avgOver", "an.chart.perDayAvg", "an.chart.day", "an.chart.today", "an.chart.upcoming", "an.chart.off"];
  for (const key of keys) {
    const en = translate("en", key);
    assert.notEqual(en, key, `${key} has English`);
    if (!["an.chart.range.sprint", "an.chart.series", "an.chart.pr", "an.chart.commit"].includes(key)) assert.notEqual(translate("es", key), en, `${key} has Spanish`);
  }
  assert.equal(translate("es", "an.chart.xHour", { tz: "America/Argentina/Buenos_Aires" }), "Hora del día (America/Argentina/Buenos_Aires)");
});

test("fmtValue keeps sparse hourly averages visible with two decimals", () => {
  assert.equal(fmtValue(1 / 31), "0.03");
  assert.equal(fmtValue(0.5), "0.50");
  assert.equal(fmtValue(7), "7");
  assert.equal(fmtValue(0), "0");
});

test("fmtAxisDay: dd/mm in Spanish, month name otherwise", async () => {
  const { fmtAxisDay } = await import("../src/chartaxis.js");
  assert.equal(fmtAxisDay("2026-12-05", "es"), "05/12");
  assert.equal(fmtAxisDay("2026-12-05", "es-AR"), "05/12");
  assert.equal(fmtAxisDay("2026-12-05", "en"), "Dec 5");
});

test("labelPlan labels every bar with room, thins narrow axes, and keeps first, last and today", async () => {
  const { labelPlan } = await import("../src/chartaxis.js");
  const wide = labelPlan(7, 700, { must: [3] });
  assert.ok(wide.every(Boolean));
  const narrow = labelPlan(31, 330, { must: [18] });
  assert.equal(narrow[0], true);
  assert.equal(narrow[30], true);
  assert.equal(narrow[18], true);
  const shown = narrow.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  assert.ok(shown.length < 31 && shown.length >= 4);
  // 44px labels over a 330px axis: no two printed labels closer than 44px.
  const slot = 330 / 31;
  for (let i = 1; i < shown.length; i += 1) assert.ok((shown[i] - shown[i - 1]) * slot >= 44, `gap ${shown[i - 1]}->${shown[i]}`);
  assert.deepEqual(labelPlan(0, 300), []);
});
