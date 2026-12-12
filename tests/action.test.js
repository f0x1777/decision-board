import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

globalThis.location ??= { href: "http://localhost/" };
const { actionOf, askedAtOf, askedInfo, needsOperator, noteAddressee, replyOnly } = await import("../src/action.js");
const { normalizeBoard } = await import("../src/lite.js");

const NOW = new Date("2026-12-09T18:32:00Z");

test("askedInfo gives the exact local time, a day word and the relative age", () => {
  assert.deepEqual(askedInfo("2026-12-09T16:32:00Z", NOW, "UTC"), { stamp: "today 16:32", rel: "2 h ago" });
  assert.deepEqual(askedInfo("2026-12-09T16:32:00Z", NOW, "America/Argentina/Buenos_Aires"), { stamp: "today 13:32", rel: "2 h ago" });
  assert.equal(askedInfo("2026-12-08T23:10:00Z", NOW, "UTC").stamp, "yesterday 23:10");
  assert.equal(askedInfo("2026-12-01T09:00:00Z", NOW, "UTC").stamp, "Dec 1 09:00");
  assert.equal(askedInfo("2026-12-09T18:10:00Z", NOW, "UTC").rel, "22 min ago");
  assert.equal(askedInfo("2026-12-09T18:31:50Z", NOW, "UTC").rel, "just now");
  assert.equal(askedInfo("2026-12-05T18:32:00Z", NOW, "UTC").rel, "4 d ago");
  assert.equal(askedInfo("nope", NOW, "UTC"), null);
  assert.equal(askedInfo(undefined, NOW, "UTC"), null);
});

test("actionOf keeps only what is safe to render", () => {
  assert.equal(actionOf({}), null);
  assert.equal(actionOf({ action: { text: "  ", how: "do" } }), null);
  const a = actionOf({ action: { text: "Paste this in the chat", how: "reply", where: "in the chat session", copy: "approve 42", url: "javascript:alert(1)", minutes: 3 } });
  assert.equal(a.how, "reply");
  assert.equal(a.url, null);
  assert.equal(a.copy, "approve 42");
  assert.equal(a.minutes, 3);
  assert.equal(actionOf({ action: { text: "Open it", how: "open", url: "https://example.org/x" } }).url, "https://example.org/x");
  assert.equal(actionOf({ action: { text: "x", how: "teleport" } }), null);
  assert.equal(actionOf({ action: { text: "x".repeat(300), how: "do" } }).text.length, 200);
});

test("replyOnly: a reply somewhere else cannot be completed on the board", () => {
  assert.equal(replyOnly(actionOf({ action: { text: "t", how: "reply", where: "in the chat" } })), true);
  assert.equal(replyOnly(actionOf({ action: { text: "t", how: "reply" } })), false);
  assert.equal(replyOnly(actionOf({ action: { text: "t", how: "run", where: "terminal" } })), false);
  assert.equal(replyOnly(null), false);
});

test("the note box addresses the item's agent, never the operator", () => {
  const state = { project: { operator: "you" }, people: [{ id: "you", name: "Operator" }, { id: "bot", name: "build-agent" }] };
  assert.equal(noteAddressee({ owner: "you", agent: "bot" }, state), "build-agent");
  assert.equal(noteAddressee({ owner: "you" }, state), "the agent");
  assert.equal(noteAddressee({ owner: "bot" }, state), "build-agent");
  assert.equal(noteAddressee({ owner: "you", agent: "unknown-agent" }, state), "unknown-agent");
});

const state = () => ({ project: { operator: "you" }, items: [], questions: [], packages: [], confirmations: [], decisions: [] });

test("needsOperator follows the model's turn function", () => {
  const s = state();
  assert.equal(needsOperator({ id: "T", kind: "task", status: "todo", needs: "you" }, s), true);
  assert.equal(needsOperator({ id: "T", kind: "task", status: "todo", needs: "agent" }, s), false);
  assert.equal(needsOperator({ id: "T", kind: "task", status: "done", needs: "you" }, s), false);
  assert.equal(needsOperator({ id: "D", kind: "decision", status: "todo", needs: "you" }, s), true);
});

test("lite normalisation drops a malformed askedAt or action with a reported issue", () => {
  const board = normalizeBoard(
    { project: { id: "p", name: "P" }, items: [{ id: "A", title: "t", kind: "task", askedAt: "yesterday", action: { text: "", how: "do" } }] },
    NOW,
  );
  const item = board.board.items[0];
  assert.equal(item.askedAt, undefined);
  assert.equal(item.action, undefined);
  assert.ok(board.issues.some((i) => /askedAt/.test(i.path)));
  assert.ok(board.issues.some((i) => /action/.test(i.path)));
});

const run = (board) => {
  const dir = mkdtempSync(join(tmpdir(), "act-"));
  const file = join(dir, "board.json");
  writeFileSync(file, JSON.stringify(board));
  return spawnSync(process.execPath, [new URL("../scripts/check-refs.mjs", import.meta.url).pathname, file], { encoding: "utf8" });
};
const okAction = { text: "Reply approve in the chat", how: "reply", where: "in the chat session", copy: "approve" };

test("check-refs fails an open operator item without askedAt, and a task without action", () => {
  const r = run({
    project: { operator: "you" },
    items: [
      { id: "T-1", kind: "task", title: "t", status: "todo", needs: "you" },
      { id: "T-2", kind: "task", title: "t", status: "todo", needs: "you", askedAt: "2026-12-09T10:00:00Z" },
      { id: "T-3", kind: "task", title: "t", status: "todo", needs: "you", action: okAction },
      { id: "T-4", kind: "task", title: "t", status: "todo", needs: "agent" },
      { id: "T-5", kind: "task", title: "t", status: "done", needs: "you" },
      { id: "T-6", kind: "task", title: "t", status: "todo", needs: "you", askedAt: "2026-12-09T10:00:00Z", action: okAction },
      { id: "D-1", kind: "decision", title: "t", status: "todo", question: "q" },
    ],
    questions: [{ id: "q", item: "D-1", prompt: "p", options: [{ id: "a", label: "A" }] }],
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /T-1: .*askedAt/);
  assert.match(r.stdout, /T-1: .*action/);
  assert.match(r.stdout, /T-2: .*action/);
  assert.match(r.stdout, /T-3: .*askedAt/);
  assert.match(r.stdout, /D-1: .*askedAt/);
  assert.doesNotMatch(r.stdout, /T-2: .*askedAt/);
  for (const id of ["T-4", "T-5", "T-6"]) assert.doesNotMatch(r.stdout, new RegExp(`${id}:`));
});

test("check-refs rejects an action with a bad how or an over-long text", () => {
  const r = run({
    project: { operator: "you" },
    items: [{ id: "T-1", kind: "task", title: "t", status: "todo", needs: "you", askedAt: "2026-12-09T10:00:00Z", action: { text: "x".repeat(201), how: "teleport" } }],
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /T-1: .*how/);
  assert.match(r.stdout, /T-1: .*200/);
});

test("askedAtOf uses the item's askedAt, else a decision's question askedAt", () => {
  const s = { items: [], questions: [{ id: "q", item: "D-1", askedAt: "2026-12-08T17:30:00Z", options: [] }] };
  assert.equal(askedAtOf({ id: "D-1", kind: "decision", question: "q" }, s), "2026-12-08T17:30:00Z");
  assert.equal(askedAtOf({ id: "D-1", kind: "decision", question: "q", askedAt: "2026-12-09T07:00:00Z" }, s), "2026-12-09T07:00:00Z");
  assert.equal(askedAtOf({ id: "D-1", kind: "decision", question: "q", askedAt: "soon" }, s), "2026-12-08T17:30:00Z");
  assert.equal(askedAtOf({ id: "T-1", kind: "task" }, s), null);
});

test("check-refs accepts a decision whose question carries askedAt", () => {
  const r = run({
    project: { operator: "you" },
    items: [{ id: "D-1", kind: "decision", title: "t", status: "todo", question: "q" }],
    questions: [{ id: "q", item: "D-1", prompt: "p", askedAt: "2026-12-09T10:00:00Z", options: [{ id: "a", label: "A" }] }],
  });
  assert.equal(r.status, 0, r.stdout);
});

test("needsOperator is false for a cancelled decision that was never asked", () => {
  assert.equal(needsOperator({ id: "D", kind: "decision", status: "cancelled", needs: "you" }, { decisions: [], questions: [], items: [] }), false);
});
