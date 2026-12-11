import test from "node:test";
import assert from "node:assert/strict";
import { absTime, relTime } from "../src/reltime.js";

const NOW = new Date("2026-03-10T12:00:00Z");
const at = (secondsAgo) => new Date(NOW.getTime() - secondsAgo * 1000).toISOString();

test("under a minute is just now, both directions", () => {
  assert.equal(relTime(at(0), NOW, "en"), "just now");
  assert.equal(relTime(at(59), NOW, "en"), "just now");
  assert.equal(relTime(at(-59), NOW, "en"), "just now");
  assert.equal(relTime(at(30), NOW, "es"), "ahora");
});

test("minutes", () => {
  assert.equal(relTime(at(60), NOW, "en"), "1 min ago");
  assert.equal(relTime(at(5 * 60), NOW, "en"), "5 min ago");
  assert.equal(relTime(at(3599), NOW, "en"), "59 min ago");
  assert.equal(relTime(at(5 * 60), NOW, "es"), "hace 5 min");
});

test("hours", () => {
  assert.equal(relTime(at(3600), NOW, "en"), "1 hour ago");
  assert.equal(relTime(at(3 * 3600), NOW, "en"), "3 hours ago");
  assert.equal(relTime(at(86399), NOW, "en"), "23 hours ago");
  assert.equal(relTime(at(3 * 3600), NOW, "es"), "hace 3 h");
});

test("days", () => {
  assert.equal(relTime(at(86400), NOW, "en"), "1 day ago");
  assert.equal(relTime(at(2 * 86400), NOW, "en"), "2 days ago");
  assert.equal(relTime(at(6 * 86400 + 3600), NOW, "en"), "6 days ago");
  assert.equal(relTime(at(86400), NOW, "es"), "hace 1 día");
  assert.equal(relTime(at(2 * 86400), NOW, "es-AR"), "hace 2 días");
});

test("weeks, months, years", () => {
  assert.equal(relTime(at(7 * 86400), NOW, "en"), "1 week ago");
  assert.equal(relTime(at(21 * 86400), NOW, "en"), "3 weeks ago");
  assert.equal(relTime(at(30 * 86400), NOW, "en"), "1 month ago");
  assert.equal(relTime(at(90 * 86400), NOW, "es"), "hace 3 meses");
  assert.equal(relTime(at(400 * 86400), NOW, "en"), "1 year ago");
  assert.equal(relTime(at(800 * 86400), NOW, "es"), "hace 2 años");
});

test("future timestamps", () => {
  assert.equal(relTime(at(-5 * 60), NOW, "en"), "in 5 min");
  assert.equal(relTime(at(-3 * 3600), NOW, "es"), "en 3 h");
  assert.equal(relTime(at(-86400), NOW, "en"), "in 1 day");
  assert.equal(relTime(at(-86400), NOW, "es"), "en 1 día");
  assert.equal(relTime(at(-10 * 86400), NOW, "en"), "in 1 week");
});

test("a bare day compares by calendar day", () => {
  assert.equal(relTime("2026-03-10", NOW, "en"), "today");
  assert.equal(relTime("2026-03-10", NOW, "es"), "hoy");
  assert.equal(relTime("2026-03-11", NOW, "en"), "in 1 day");
  assert.equal(relTime("2026-03-11", NOW, "es"), "en 1 día");
  assert.equal(relTime("2026-03-08", NOW, "en"), "2 days ago");
  assert.equal(relTime("2026-03-08", NOW, "es"), "hace 2 días");
  assert.equal(relTime("2026-03-10", new Date("2026-03-10T23:59:00Z"), "en"), "today");
});

test("bad input gives an empty string", () => {
  assert.equal(relTime("", NOW), "");
  assert.equal(relTime(undefined, NOW), "");
  assert.equal(relTime("not a date", NOW), "");
  assert.equal(relTime("2026-03-10T00:00:00Z", new Date("x")), "");
});

test("unknown locales fall back to English", () => {
  assert.equal(relTime(at(120), NOW, "fr"), "2 min ago");
  assert.equal(relTime(at(120), NOW), "2 min ago");
});

test("absTime uses the zone and handles days", () => {
  assert.match(absTime("2026-03-10T12:00:00Z", "UTC", "en"), /Mar 10, 2026/);
  assert.match(absTime("2026-03-10T02:30:00Z", "America/Argentina/Buenos_Aires", "en"), /Mar 9, 2026/);
  assert.match(absTime("2026-03-10", undefined, "es"), /2026/);
  assert.equal(absTime("nope"), "");
});

test("refreshRelTimes moves stale labels on and reports the count", async () => {
  const { refreshRelTimes } = await import("../src/reltime.js");
  const mk = (rel, textContent) => ({ dataset: { rel }, textContent });
  const els = [mk("2026-03-10T11:55:00Z", "5 min ago"), mk("2026-03-10T11:00:00Z", "1 hour ago"), mk("bad", "keep")];
  const root = { querySelectorAll: () => els };
  assert.equal(refreshRelTimes(root, new Date("2026-03-10T12:00:00Z"), "en"), 0);
  assert.equal(refreshRelTimes(root, new Date("2026-03-10T12:05:00Z"), "en"), 1);
  assert.equal(els[0].textContent, "10 min ago");
  assert.equal(refreshRelTimes(root, new Date("2026-03-10T14:00:00Z"), "es"), 2);
  assert.equal(els[1].textContent, "hace 3 h");
  assert.equal(els[2].textContent, "keep");
});

test("past: true never reads as the future", () => {
  assert.equal(relTime(at(-2 * 86400), NOW, "en", { past: true }), "just now");
  assert.equal(relTime(at(-2 * 86400), NOW, "es", { past: true }), "ahora");
  assert.equal(relTime(at(-2 * 86400), NOW, "en"), "in 2 days"); // a due time may be ahead
  assert.equal(relTime("2026-03-12", NOW, "en", { past: true }), "today");
  assert.equal(relTime("2026-03-12", NOW, "en"), "in 2 days");
  assert.equal(relTime(at(3600), NOW, "en", { past: true }), "1 hour ago");
});
