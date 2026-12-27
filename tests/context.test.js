import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CONTEXT_PARTS, contextParts, contextProblems } from "../src/context.js";
import { cardContextProblems, checkRefs } from "../scripts/check-refs.mjs";

const context = Object.fromEntries(CONTEXT_PARTS.map(([key]) => [key, `${key}: ${"plain words ".repeat(8)}`]));
const decision = (extra = {}) => ({ id: "D-1", kind: "decision", status: "todo", needs: "you", due: "2026-12-10", askedAt: "2026-12-09T08:00:00Z", question: "q1", context, ...extra });
const confirm = (extra = {}) => ({ id: "C-1", kind: "confirm", status: "todo", needs: "you", due: "2026-12-10", askedAt: "2026-12-09T08:00:00Z", package: "p1", context, ...extra });
const q1 = { id: "q1", item: "D-1", prompt: "Pick one", recommended: "a", options: [{ id: "a", label: "A", detail: "Two days." }, { id: "b", label: "B", detail: "Nothing changes." }] };
const p1 = { id: "p1", item: "C-1", what: "w", changes: "c", irreversible: "Nothing", undo: "u", object: { target: "demo" } };
const board = (items, extra = {}) => ({ project: {}, items, questions: items.some((i) => i.id === "D-1") ? [q1] : [], packages: items.some((i) => i.id === "C-1") ? [p1] : [], confirmations: [], decisions: [], ...extra });
const without = (key) => Object.fromEntries(Object.entries(context).filter(([k]) => k !== key));

test("complete cards have no problems", () => {
  assert.deepEqual(cardContextProblems(board([decision(), confirm()])), []);
});

test("each required part is reported when missing or too short", () => {
  for (const [key, min] of CONTEXT_PARTS) {
    if (min === null) continue;
    assert.deepEqual(cardContextProblems(board([decision({ context: without(key) })])), [`decision D-1: context.${key} is missing`]);
    assert.match(cardContextProblems(board([confirm({ context: { ...context, [key]: "x" } })]))[0], new RegExp(`context\\.${key} is too short`));
  }
});

test("others is required for a decision and optional for a confirmation", () => {
  assert.match(cardContextProblems(board([decision({ context: without("others") })]))[0], /context\.others/);
  assert.deepEqual(cardContextProblems(board([confirm({ context: without("others") })])), []);
});

test("deadline, option detail, recommendation and package are part of the minimum", () => {
  assert.match(cardContextProblems(board([decision({ due: undefined })]))[0], /due is missing/);
  const bare = { ...q1, recommended: undefined, options: [{ id: "a", label: "A" }, q1.options[1]] };
  assert.deepEqual(cardContextProblems(board([decision()], { questions: [bare] })), ["decision D-1: option a: detail is missing (its consequence in one line)", "decision D-1: the question recommends no option"]);
  const out = cardContextProblems(board([confirm()], { packages: [{ ...p1, undo: " ", object: {} }] }));
  assert.equal(out.length, 2);
  assert.match(out.join(), /package\.undo.*package\.object is empty/);
});

test("answered, closed and agent cards are not checked", () => {
  const answered = board([decision({ context: undefined })], { questions: [{ ...q1, answer: { choice: "a" } }] });
  assert.deepEqual(cardContextProblems(answered), []);
  assert.deepEqual(cardContextProblems(board([decision({ context: undefined, status: "done" })])), []);
  assert.deepEqual(contextProblems({ id: "T-1", kind: "task", needs: "agent", status: "todo" }, board([])), []);
});

test("contextParts keeps reading order and ignores anything that is not text", () => {
  assert.deepEqual(contextParts({ context: { why: "because", what: " it ", risk: 3 } }), [{ key: "what", text: "it" }, { key: "why", text: "because" }]);
  assert.deepEqual(contextParts({ context: ["what"] }), []);
  assert.deepEqual(contextParts({}), []);
});

test("a thin card warns by default and fails when the board requires context", () => {
  const thin = board([decision({ context: undefined })]);
  assert.deepEqual(checkRefs(thin), []);
  const run = (b) => {
    const file = join(mkdtempSync(join(tmpdir(), "ctx-")), "board.json");
    writeFileSync(file, JSON.stringify(b));
    return spawnSync(process.execPath, ["scripts/check-refs.mjs", file], { encoding: "utf8" });
  };
  const warned = run(thin);
  assert.equal(warned.status, 0);
  assert.match(warned.stdout, /context\.what is missing/);
  const failed = run({ ...thin, project: { cardContext: "required" } });
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /context\.what is missing/);
});

test("the sample board requires context and meets it", () => {
  const sample = JSON.parse(readFileSync("data/sample.json", "utf8"));
  assert.equal(sample.project.cardContext, "required");
  assert.deepEqual(cardContextProblems(sample), []);
});
