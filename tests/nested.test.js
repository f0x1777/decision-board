import assert from "node:assert/strict";
import test from "node:test";
import { checkRefs } from "../scripts/check-refs.mjs";
import { childProgress, nestRows, nestedOrder, parentProblems, readyToContinue } from "../src/nested.js";

const it = (id, extra = {}) => ({ id, kind: "task", title: id, status: "todo", sprint: "s1", ...extra });
const answered = { needs: "agent", askedAt: "2026-12-20T10:00:00Z", lastAnswer: { at: "2026-12-20T11:00:00Z", text: "A" } };

test("a missing parent is reported", () => {
  assert.deepEqual(parentProblems([it("A", { parent: "NOPE" })]), ['item A: parent "NOPE" does not exist']);
});

test("self parent and a cycle are reported", () => {
  assert.match(parentProblems([it("A", { parent: "A" })])[0], /itself/);
  const p = parentProblems([it("A", { parent: "B" }), it("B", { parent: "A" })]);
  assert.equal(p.length, 2);
  assert.match(p[0], /cycle/);
});

test("depth is capped at 2 levels", () => {
  const ok = [it("R"), it("C", { parent: "R" }), it("G", { parent: "C" })];
  assert.deepEqual(parentProblems(ok), []);
  const deep = [...ok, it("X", { parent: "G" })];
  const p = parentProblems(deep);
  assert.equal(p.length, 1);
  assert.match(p[0], /^item X: nested 3 levels/);
});

test("check-refs surfaces parent problems", () => {
  const problems = checkRefs({ items: [it("A", { parent: "NOPE" })], questions: [], packages: [] });
  assert.ok(problems.some((m) => m.includes('parent "NOPE" does not exist')));
});

test("children group under their parent, in list order", () => {
  const list = [it("P"), it("X"), it("C1", { parent: "P" }), it("C2", { parent: "P" })];
  const rows = nestRows(list);
  assert.deepEqual(rows.map((r) => r.item.id), ["P", "X"]);
  assert.deepEqual(rows[0].children.map((r) => r.item.id), ["C1", "C2"]);
  assert.deepEqual(nestedOrder(list).map((x) => x.id), ["P", "C1", "C2", "X"]);
});

test("a child whose parent is filtered out stays on its own", () => {
  const rows = nestRows([it("C1", { parent: "P" }), it("X")]);
  assert.deepEqual(rows.map((r) => r.item.id), ["C1", "X"]);
  assert.equal(rows[0].children.length, 0);
});

test("a cycle never loses a row", () => {
  const ids = nestedOrder([it("A", { parent: "B" }), it("B", { parent: "A" })]).map((x) => x.id).sort();
  assert.deepEqual(ids, ["A", "B"]);
});

test("progress counts done or answered children, not cancelled ones", () => {
  const items = [it("P"), it("C1", { parent: "P", status: "done" }), it("C2", { parent: "P", ...answered }), it("C3", { parent: "P", needs: "you", askedAt: "2026-12-20T10:00:00Z" }), it("C4", { parent: "P", status: "cancelled" })];
  assert.deepEqual(childProgress(items, "P"), { done: 2, total: 3 });
  assert.equal(readyToContinue(items, items[0]), false);
});

test("all children settled makes the parent ready, without touching its status", () => {
  const items = [it("P", { needs: "you" }), it("C1", { parent: "P", status: "done" }), it("C2", { parent: "P", ...answered })];
  assert.equal(readyToContinue(items, items[0]), true);
  assert.equal(items[0].status, "todo");
  assert.equal(readyToContinue([it("L")], it("L")), false);
});

test("the full board schema accepts item.parent and still rejects a non-string", async () => {
  const { readFile } = await import("node:fs/promises");
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const { default: addFormats } = await import("ajv-formats");
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(await readFile(new URL("../schema/board.schema.json", import.meta.url), "utf-8")));
  const board = JSON.parse(await readFile(new URL("../data/sample.json", import.meta.url), "utf-8"));
  const withParent = (parent) => ({ ...board, items: board.items.map((x, i) => (i === 1 ? { ...x, parent } : x)) });
  assert.equal(validate(withParent(board.items[0].id)), true, JSON.stringify(validate.errors));
  assert.equal(validate(withParent(5)), false);
});
