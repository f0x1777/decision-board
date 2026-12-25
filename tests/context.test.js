import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { contextFor, readContext } from "../src/context.js";
import { checkRefs } from "../scripts/check-refs.mjs";

const bars = { kind: "bars", title: "Open tasks", rows: [{ label: "A", value: 3 }] };

test("a valid context is read whole", () => {
  const { context, problems } = readContext({ why: "Why", ifNoAnswer: "Wait", options: { A: "Ships" }, graphic: bars }, ["A", "B"]);
  assert.deepEqual(problems, []);
  assert.equal(context.options.A, "Ships");
  assert.equal(context.graphic.kind, "bars");
});

test("an unknown option id or graphic kind is reported and left out", () => {
  const { context, problems } = readContext({ why: "Why", options: { Z: "x" }, graphic: { kind: "pie", title: "t" } }, ["A"]);
  assert.equal(problems.length, 2);
  assert.deepEqual(context.options, {});
  assert.equal(context.graphic, null);
  assert.equal(context.why, "Why");
});

test("graphic shapes are checked", () => {
  for (const graphic of [
    { kind: "bars", title: "t", rows: [{ label: "A", value: -1 }] },
    { kind: "parts", title: "t", rows: [{ label: "A", value: 0 }] },
    { kind: "steps", title: "t", steps: [{ label: "A", state: "later" }] },
    { kind: "steps", title: "t", rows: [] },
  ]) assert.equal(readContext({ graphic }).problems.length, 1, JSON.stringify(graphic));
});

test("without a context only what the card does not show is derived", () => {
  const pkg = { changes: "A flag turns on", undo: "Turn it off" };
  assert.equal(contextFor({ summary: "Short" }, {}), null, "the summary is already on screen");
  const derived = contextFor({ summary: "Short", lede: "Long" }, {});
  assert.equal(derived.why, "Short");
  assert.equal(derived.whyKey, "ctx.about", "a summary is not shown as the reason for asking");
  assert.equal(contextFor({}, { pkg }), null, "the card already prints the package");
  assert.equal(contextFor({}, { pkg, packageShown: false }).derived.length, 2);
  assert.equal(contextFor({ context: {} }, {}), null);
});

test("the question's context wins, and a linked question does not borrow the item's", () => {
  const item = { context: { why: "item" } };
  const question = { options: [{ id: "A" }], context: { why: "question" } };
  assert.equal(contextFor(item, { question }).why, "question");
  assert.equal(contextFor(item, { question: { options: [] }, main: false }), null);
});

test("check-refs fails on a bad kind or an option id the question lacks", () => {
  const board = {
    items: [{ id: "A-1", kind: "decision", status: "todo", askedAt: "2026-01-01T00:00:00Z", context: { options: { Z: "x" } } }],
    questions: [{ id: "q", item: "A-1", options: [{ id: "A" }, { id: "B" }], context: { graphic: { kind: "pie" } } }],
  };
  const problems = checkRefs(board);
  assert.ok(problems.some((p) => p.startsWith("item A-1: context: options names")), problems.join("\n"));
  assert.ok(problems.some((p) => p.startsWith("question q: context: graphic.kind")), problems.join("\n"));
});

test("the board schema accepts the contract and rejects a bad kind", () => {
  const ajv = new Ajv2020({ strict: false });
  addFormats(ajv);
  const schema = JSON.parse(readFileSync(new URL("../schema/board.schema.json", import.meta.url), "utf8"));
  const validate = ajv.compile(schema);
  const board = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  board.questions[0].context = { why: "Why", graphic: bars };
  assert.ok(validate(board), JSON.stringify(validate.errors));
  board.questions[0].context = { graphic: { ...bars, kind: "pie" } };
  assert.equal(validate(board), false);
});
