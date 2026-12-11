import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { actionType, confirmation, packageFor, questionFor, turn } from "../src/model.js";

const q = (id, item) => ({ id, item, prompt: "Pick one", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });
const pkg = (id, item, object = { target: "demo" }) => ({ id, item, what: "w", changes: "c", irreversible: "Nothing", undo: "u", object });
const state = (extra) => ({ items: [], questions: [], packages: [], confirmations: [], decisions: [], ...extra });

test("questionFor follows item.question first", () => {
  const s = state({ questions: [q("q1", "I-1"), q("q2", "I-1")] });
  assert.equal(questionFor({ id: "I-1", question: "q2" }, s).id, "q2");
});

test("questionFor falls back to question.item when exactly one matches", () => {
  const s = state({ questions: [q("q1", "I-1"), q("q2", "I-2")] });
  assert.equal(questionFor({ id: "I-1", kind: "decision" }, s).id, "q1");
});

test("questionFor resolves to none when two questions name the item", () => {
  const s = state({ questions: [q("q1", "I-1"), q("q2", "I-1")] });
  assert.equal(questionFor({ id: "I-1", kind: "decision" }, s), null);
});

test("questionFor never takes a question another item points at", () => {
  const s = state({ questions: [q("q1", "I-1")], items: [{ id: "I-2", question: "q1" }] });
  assert.equal(questionFor({ id: "I-1", kind: "decision" }, s), null);
});

test("questionFor does not guess when item.question is set but dangling", () => {
  const s = state({ questions: [q("q1", "I-1")] });
  assert.equal(questionFor({ id: "I-1", question: "typo" }, s), null);
});

test("packageFor mirrors questionFor", () => {
  const s = state({ packages: [pkg("p1", "C-1"), pkg("p2", "C-2")] });
  assert.equal(packageFor({ id: "C-1", kind: "confirm" }, s).id, "p1");
  assert.equal(packageFor({ id: "C-1", package: "p2" }, s).id, "p2");
  assert.equal(packageFor({ id: "C-1", package: "nope" }, s), null);
  const two = state({ packages: [pkg("p1", "C-1"), pkg("p3", "C-1")] });
  assert.equal(packageFor({ id: "C-1", kind: "confirm" }, two), null);
});

test("an item with no resolvable package has no confirmation state", () => {
  const s = state({});
  assert.equal(confirmation({ id: "C-1", kind: "confirm" }, s).state, "none");
});

test("a confirmation stays bound to the exact object that was displayed", () => {
  const item = { id: "C-1", kind: "confirm" };
  const s = state({ packages: [pkg("p1", "C-1", { target: "demo", v: 1 })], confirmations: [{ id: "c", item: "C-1", at: "2026-12-01T00:00:00Z", object: { target: "demo", v: 1 } }] });
  assert.equal(confirmation(item, s).state, "valid");
  s.packages[0].object = { target: "demo", v: 2 };
  assert.equal(confirmation(item, s).state, "expired");
});

const run = (board) => {
  const dir = mkdtempSync(join(tmpdir(), "refs-"));
  const file = join(dir, "board.json");
  writeFileSync(file, JSON.stringify(board));
  return spawnSync(process.execPath, [new URL("../scripts/check-refs.mjs", import.meta.url).pathname, file], { encoding: "utf8" });
};

test("check-refs passes the sample board", () => {
  const r = spawnSync(process.execPath, [new URL("../scripts/check-refs.mjs", import.meta.url).pathname, new URL("../data/sample.json", import.meta.url).pathname], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("check-refs lists every kind of broken reference and exits non-zero", () => {
  const r = run({
    items: [
      { id: "D-1", kind: "decision", title: "t" },
      { id: "D-2", kind: "decision", title: "t", question: "gone" },
      { id: "C-1", kind: "confirm", title: "t" },
      { id: "C-2", kind: "confirm", title: "t", package: "gone" },
      { id: "T-1", kind: "task", title: "t" },
    ],
    questions: [q("q-orphan", "NOPE")],
    packages: [pkg("p-orphan", "NOPE")],
  });
  assert.equal(r.status, 1);
  for (const needle of ["D-1", "D-2", "C-1", "C-2", "q-orphan", "p-orphan"]) assert.match(r.stdout, new RegExp(needle));
  assert.doesNotMatch(r.stdout, /T-1/);
});

test("check-refs accepts a back reference that resolves", () => {
  const r = run({ items: [{ id: "D-1", kind: "decision", title: "t", askedAt: "2026-12-09T10:00:00Z" }], questions: [q("q1", "D-1")], packages: [] });
  assert.equal(r.status, 0, r.stdout);
});

test("check-refs flags an ambiguous back reference", () => {
  const r = run({ items: [{ id: "D-1", kind: "decision", title: "t" }], questions: [q("q1", "D-1"), q("q2", "D-1")], packages: [] });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /D-1/);
});

test("check-refs rejects unreadable input", () => {
  const r = spawnSync(process.execPath, [new URL("../scripts/check-refs.mjs", import.meta.url).pathname, "/nonexistent.json"], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("a decision with no resolvable question waits on the agent and is not counted as the operator's to answer", () => {
  const item = { id: "D-1", kind: "decision", needs: "you", status: "todo" };
  assert.equal(turn(item, state({})), "waiting");
  assert.equal(actionType(item, state({})), null);
  const two = state({ questions: [q("q1", "D-1"), q("q2", "D-1")] });
  assert.equal(turn(item, two), "waiting");
  assert.equal(turn(item, state({ questions: [q("q1", "D-1")] })), "you");
});
