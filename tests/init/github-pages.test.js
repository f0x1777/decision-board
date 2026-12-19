import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { ackComment, ackedIds, issueDone, parseEntryIssue, pendingEntries, withAcks, ID_RE } from "../../templates/github-pages/scripts/gh-lib.mjs";
import { entryComment } from "../../src/github.js";
import { parseEntryIssue as pageParse } from "../../src/ghlink.js";

const doc = (id, at, extra = {}) => ({ id, at, kind: "answers", projectId: "p", question: "q", choice: "a", ...extra });
const issue = (number, login, docs, extra = {}) => ({ number, user: { login }, body: docs.map(entryComment).join("\n"), ...extra });

test("parseEntryIssue matches the page's parser, including long fences", () => {
  const tricky = doc("e1", "2026-12-19T10:00:00Z", { note: "```json\n{}\n```" });
  const body = [entryComment(tricky), entryComment(doc("e2", "2026-12-19T10:01:00Z"))].join("\n");
  assert.deepEqual(parseEntryIssue(body), pageParse(body));
  assert.equal(parseEntryIssue(body).length, 2);
  assert.deepEqual(parseEntryIssue("no marker"), []);
});

test("pendingEntries keeps the operator's issues only, oldest first, skipping acked and PRs", () => {
  const issues = [
    issue(3, "operator", [doc("late", "2026-12-19T12:00:00Z")]),
    issue(4, "stranger", [doc("evil", "2026-12-19T09:00:00Z")]),
    issue(5, "Operator", [doc("early", "2026-12-19T08:00:00Z"), doc("done", "2026-12-19T08:30:00Z")]),
    issue(6, "operator", [doc("pr", "2026-12-19T07:00:00Z")], { pull_request: {} }),
    issue(7, "operator", [doc("early", "2026-12-19T08:00:00Z")]),
  ];
  const rows = pendingEntries(issues, { operator: "operator", acked: new Set(["done"]) });
  assert.deepEqual(rows.map((r) => r.entry.id), ["early", "late"]);
  assert.equal(rows[0].issue, 5);
  assert.deepEqual(pendingEntries(issues, { operator: "" }), []);
});

test("withAcks adds rows once, sets updatedAt and does not mutate", () => {
  const board = { project: { id: "p", github: { owner: "o", repo: "r", acks: [{ entry: "a", at: "2026-12-01T00:00:00Z" }] } } };
  const next = withAcks(board, ["a", "b"], { by: "run-1", at: "2026-12-19T10:00:00Z" });
  assert.deepEqual(next.project.github.acks.map((r) => r.entry), ["a", "b"]);
  assert.equal(next.project.github.acks[1].by, "run-1");
  assert.equal(next.project.updatedAt, "2026-12-19T10:00:00Z");
  assert.equal(board.project.github.acks.length, 1);
  assert.deepEqual([...ackedIds(next)], ["a", "b"]);
  assert.equal(withAcks({}, ["x"], { at: "2026-12-19T10:00:00Z" }).project.github.acks[0].entry, "x");
});

test("ackComment uses the line the board and the token channel read", () => {
  assert.equal(ackComment(["a", "b"], "run-1"), "decision-board-ack a by run-1\ndecision-board-ack b by run-1");
  assert.equal(ackComment(["a"]), "decision-board-ack a");
});

test("issueDone is true only when every entry is acked", () => {
  const i = issue(1, "operator", [doc("a", "2026-12-19T10:00:00Z"), doc("b", "2026-12-19T10:01:00Z")]);
  assert.equal(issueDone(i, new Set(["a"])), false);
  assert.equal(issueDone(i, new Set(["a", "b"])), true);
  assert.equal(issueDone({ body: "nothing" }, new Set()), false);
});

test("ids the scripts accept match the entry id grammar", () => {
  assert.ok(ID_RE.test("c-1.x:y@z+1"));
  assert.ok(!ID_RE.test("a b"));
  assert.ok(!ID_RE.test("a;rm"));
});

test("the workflow pins every action to a commit SHA", async () => {
  const text = await readFile(new URL("../../templates/github-pages/.github/workflows/decision-board-pages.yml", import.meta.url), "utf8");
  const uses = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.ok(uses.length >= 4);
  for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, u);
});
