import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { checkRefs } from "../scripts/check-refs.mjs";
import { lanesWithMoves, movedFrom, plannedOf, plannedSprintProblems, planProgress } from "../src/plan.js";
import { sprintShortName } from "../src/sprints.js";

const DEC = "s-2026-12";
const JAN = "s-2027-01";
const it = (id, lane, status, extra = {}) => ({ id, kind: "task", title: id, lane, status, sprint: DEC, ...extra });
const moved = (id, lane, status = "todo") => it(id, lane, status, { sprint: JAN, plannedSprint: DEC });

test("with nothing moved out there is no original plan to report", () => {
  assert.equal(planProgress([it("A", "x", "done"), it("B", "x", "todo")], DEC), null);
  // Cards that moved IN are not part of December's plan, so January reports nothing either.
  assert.equal(planProgress([moved("A", "x")], JAN), null);
});

test("the original plan counts what stayed and what moved; progress is measured on what stayed", () => {
  const items = [it("A", "x", "done"), it("B", "x", "done"), it("C", "x", "todo"), moved("D", "y"), moved("E", "y"), moved("F", "x", "done")];
  const p = planProgress(items, DEC);
  assert.deepEqual(p, { planned: 6, done: 3, pct: 50, moved: 3, movedTo: [JAN], kept: 3, keptDone: 2, keptPct: 66 });
  // N - M is what stayed.
  assert.equal(p.planned - p.moved, p.kept);
});

test("per lane, and a lane whose cards all moved still reports", () => {
  const items = [it("A", "x", "done"), it("B", "x", "todo"), moved("C", "y"), moved("D", "y")];
  assert.deepEqual(planProgress(items, DEC, { lane: "x" }), null);
  const y = planProgress(items, DEC, { lane: "y" });
  assert.equal(y.planned, 2);
  assert.equal(y.moved, 2);
  assert.equal(y.kept, 0);
  assert.equal(y.keptPct, 0);
  assert.deepEqual([...lanesWithMoves(items, DEC)], ["y"]);
});

test("cancelled cards are out of the plan; percentages round down", () => {
  const items = [it("A", "x", "cancelled"), moved("B", "x", "cancelled"), it("C", "x", "done"), it("D", "x", "todo"), it("E", "x", "todo"), moved("F", "x")];
  const p = planProgress(items, DEC);
  assert.equal(p.planned, 4);
  assert.equal(p.moved, 1);
  assert.equal(p.pct, 25);
  assert.equal(p.keptPct, 33);
});

test("moved to two sprints lists both; moved back reads as never moved", () => {
  const items = [it("A", "x", "todo"), { ...moved("B", "x"), sprint: "s-2027-02" }, moved("C", "x")];
  assert.deepEqual(planProgress(items, DEC).movedTo.sort(), [JAN, "s-2027-02"].sort());
  assert.equal(movedFrom(it("Z", "x", "todo", { plannedSprint: DEC })), null);
  assert.equal(movedFrom(moved("Z", "x")), DEC);
  assert.equal(plannedOf(it("Z", "x", "todo")), DEC);
  assert.equal(plannedOf(moved("Z", "x")), DEC);
});

test("a plannedSprint that is not a sprint on the board is a problem", () => {
  const sprints = [{ id: DEC }, { id: JAN }];
  assert.deepEqual(plannedSprintProblems([moved("A", "x")], sprints), []);
  assert.deepEqual(plannedSprintProblems([it("A", "x", "todo", { plannedSprint: "gone" })], sprints), ['item A: plannedSprint "gone" is not a sprint on this board']);
  assert.deepEqual(plannedSprintProblems([it("A", "x", "todo", { plannedSprint: "gone" })], []), []);
  const bad = checkRefs({ items: [it("A", "x", "todo", { plannedSprint: "gone" })], sprints, questions: [], packages: [] });
  assert.ok(bad.some((m) => m.includes("plannedSprint")));
});

test("a month sprint is named by its month in the viewer's language", () => {
  const dec = { id: DEC, name: "Diciembre 2026", start: "2026-12-01", length: "month" };
  assert.equal(sprintShortName(dec, "es"), "diciembre");
  assert.equal(sprintShortName(dec, "en"), "December");
  assert.equal(sprintShortName({ id: "w", name: "Sprint 0.8", start: "2026-10-01", length: 2 }, "es"), "Sprint 0.8");
  assert.equal(sprintShortName(null), "");
});

test("the schema accepts plannedSprint and rejects a bad id", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(readFileSync(new URL("../schema/board.schema.json", import.meta.url), "utf8")));
  const sample = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  const withPlanned = (v) => ({ ...sample, items: sample.items.map((x, i) => (i ? x : { ...x, plannedSprint: v })) });
  assert.equal(validate(withPlanned("s-2026-11")), true, JSON.stringify(validate.errors));
  assert.equal(validate(withPlanned("not a sprint!")), false);
});
