import assert from "node:assert/strict";
import test from "node:test";
import { defaultSprintId, localDay, rememberedView, sprintOptions, sprintParamFor } from "../src/sprints.js";

const sprints = [
  { id: "s-2027-01", name: "Enero 2027", start: "2027-01-01", length: "month" },
  { id: "s-2026-12", name: "Diciembre 2026", start: "2026-12-01", length: "month" },
  { id: "s-2026-11", name: "Noviembre 2026", start: "2026-11-01", length: "month" },
];
const board = (asOf, extra = {}, tz = "America/Argentina/Buenos_Aires") => ({
  project: { id: "p", timezone: tz, asOf },
  currentSprint: "s-2026-12",
  sprints,
  ...extra,
});

test("the default sprint is the one whose range contains today", () => {
  assert.equal(defaultSprintId(board("2026-12-21T15:00:00Z")), "s-2026-12");
  assert.equal(defaultSprintId(board("2027-01-15T15:00:00Z")), "s-2027-01");
  assert.equal(defaultSprintId(board("2026-11-30T12:00:00Z")), "s-2026-11");
});

test("today is read in the project time zone, not in UTC", () => {
  // 02:00 UTC on 1 January is still 31 December at 23:00 in Buenos Aires.
  assert.equal(localDay(board("2027-01-01T02:00:00Z")), "2026-12-31");
  assert.equal(defaultSprintId(board("2027-01-01T02:00:00Z")), "s-2026-12");
  assert.equal(defaultSprintId(board("2027-01-01T04:00:00Z")), "s-2027-01");
  assert.equal(defaultSprintId(board("2027-01-01T02:00:00Z", {}, "UTC")), "s-2027-01");
  // A time zone the runtime does not know falls back to UTC instead of throwing.
  assert.equal(defaultSprintId(board("2027-01-01T02:00:00Z", {}, "Nope/Nowhere")), "s-2027-01");
});

test("outside every sprint the default is currentSprint, then the first sprint", () => {
  assert.equal(defaultSprintId(board("2027-03-10T12:00:00Z")), "s-2026-12");
  assert.equal(defaultSprintId(board("2027-03-10T12:00:00Z", { currentSprint: "gone" })), "s-2027-01");
  assert.equal(defaultSprintId({ project: {}, sprints: [] }), null);
});

test("overlapping sprints pick the latest start", () => {
  const b = board("2026-12-20T12:00:00Z", { sprints: [...sprints, { id: "sp-x", name: "X", start: "2026-12-15", length: 2 }] });
  assert.equal(defaultSprintId(b), "sp-x");
});

test("a link to the default sprint carries no parameter", () => {
  const b = board("2027-01-15T15:00:00Z");
  assert.equal(sprintParamFor(b, "s-2027-01"), null);
  assert.equal(sprintParamFor(b, "s-2026-12"), "s-2026-12");
});

test("the selector lists every sprint in date order", () => {
  assert.deepEqual(sprintOptions(board("2026-12-21T15:00:00Z")).map((s) => s.id), ["s-2026-11", "s-2026-12", "s-2027-01"]);
});

test("a remembered choice is dropped when it is now the default, or gone", () => {
  const dec = board("2026-12-21T15:00:00Z");
  assert.equal(rememberedView({ sprint: "s-2027-01" }, dec).sprint, "s-2027-01");
  assert.equal(rememberedView({ sprint: "s-2026-12" }, dec).sprint, null);
  assert.equal(rememberedView({ sprint: "s-2099-01" }, dec).sprint, null);
  // On 1 January the default rolls to January, so a remembered January is the default and needs no parameter.
  const jan = board("2027-01-02T15:00:00Z");
  assert.equal(rememberedView({ sprint: "s-2027-01" }, jan).sprint, null);
  assert.equal(rememberedView({ sprint: "s-2026-12" }, jan).sprint, "s-2026-12");
});
