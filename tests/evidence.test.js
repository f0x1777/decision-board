import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { duplicateIds, evidenceStatus, isStaleItem, itemStaleAfterHours, staleItems } from "../src/evidence.js";
import { checkRefs, staleWarnings } from "../scripts/check-refs.mjs";

const pr = (n, state, stage) => ({ type: "pr", number: n, title: `PR ${n}`, state, ...(stage ? { stage } : {}) });
const task = (extra) => ({ id: "T-1", kind: "task", title: "t", status: "in_progress", needs: "agent", ...extra });

test("evidenceStatus: every PR merged or closed, one merged, is done", () => {
  const r = evidenceStatus(task({ links: [pr(1, "merged"), pr(2, "closed"), { type: "issue", number: 3, state: "open", title: "i" }] }));
  assert.equal(r.status, "done");
  assert.match(r.reason, /2 linked PRs/);
});

test("evidenceStatus leaves items alone without proof", () => {
  assert.equal(evidenceStatus(task({})), null, "no links");
  assert.equal(evidenceStatus(task({ links: [{ type: "issue", number: 3, state: "closed", title: "i" }] })), null, "issues only");
  assert.equal(evidenceStatus(task({ links: [pr(1, "merged"), pr(2, "open")] })), null, "one PR open");
  assert.equal(evidenceStatus(task({ links: [pr(1, "merged"), { type: "pr", url: "https://example.org/pull/2" }] })), null, "a PR without state");
  assert.equal(evidenceStatus(task({ links: [pr(1, "closed")] })), null, "closed, never merged");
  assert.equal(evidenceStatus(task({ status: "done", links: [pr(1, "open")] })), null, "done stays done");
  assert.equal(evidenceStatus(task({ until: "manual", links: [pr(1, "merged")] })), null, "manual");
  assert.equal(evidenceStatus(task({ kind: "decision", links: [pr(1, "merged")] })), null, "a decision closes with its answer");
  assert.equal(evidenceStatus(task({ kind: undefined, links: [pr(1, "merged")] })).status, "done", "kind absent is a task");
});

test("evidenceStatus with until prod waits for every merged PR to be released", () => {
  const waiting = evidenceStatus(task({ until: "prod", links: [pr(1, "merged", "released"), pr(2, "merged", "integrated"), pr(3, "closed")] }));
  assert.equal(waiting.status, "blocked");
  assert.match(waiting.reason, /1\/2/);
  const out = evidenceStatus(task({ until: "prod", links: [pr(1, "merged", "released"), pr(3, "closed")] }));
  assert.equal(out.status, "done");
});

test("staleness: open items older than itemStaleAfterHours, oldest first", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const items = [
    task({ id: "A", updatedAt: "2026-12-11T13:00:00Z" }),
    task({ id: "B", updatedAt: "2026-12-11T11:00:00Z" }),
    task({ id: "C", updatedAt: "2026-12-09T11:00:00Z" }),
    task({ id: "D", status: "done", updatedAt: "2026-12-01T00:00:00Z" }),
    task({ id: "E" }),
    task({ id: "F", updatedAt: "not a date" }),
  ];
  assert.equal(itemStaleAfterHours({}), 24);
  assert.equal(itemStaleAfterHours({ itemStaleAfterHours: 48 }), 48);
  assert.deepEqual(staleItems(items, {}, now).map((i) => i.id), ["C", "B"]);
  assert.deepEqual(staleItems(items, { itemStaleAfterHours: 48 }, now).map((i) => i.id), ["C"]);
  assert.equal(isStaleItem(items[1], {}, "not a date"), false);
});

test("duplicateIds lists each repeated id once", () => {
  assert.deepEqual(duplicateIds([{ id: "A" }, { id: "B" }, { id: "A" }, { id: "A" }, {}]), ["A"]);
});

test("checkRefs fails repeated ids and a status its PR links contradict", () => {
  const board = {
    items: [
      task({ id: "A", links: [pr(1, "merged")] }),
      task({ id: "B", status: "blocked", until: "prod", links: [pr(2, "merged", "integrated")] }),
      task({ id: "C", status: "in_progress", until: "prod", links: [pr(3, "merged", "integrated")] }),
      task({ id: "D", status: "done" }),
      task({ id: "D", status: "done" }),
    ],
  };
  const problems = checkRefs(board).join("\n");
  assert.match(problems, /item A: status "in_progress" but its PR links say "done"/);
  assert.doesNotMatch(problems, /item B:/);
  assert.match(problems, /item C: status "in_progress" but its PR links say "blocked"/);
  assert.match(problems, /item id "D" is used more than once/);
});

test("check-refs prints stale items as warnings and still exits 0", () => {
  const board = { project: { asOf: "2026-12-12T12:00:00Z" }, items: [task({ id: "S", updatedAt: "2026-12-10T00:00:00Z" })] };
  assert.equal(staleWarnings(board).length, 1);
  const dir = mkdtempSync(join(tmpdir(), "evidence-"));
  const file = join(dir, "board.json");
  writeFileSync(file, JSON.stringify(board));
  const r = spawnSync(process.execPath, [new URL("../scripts/check-refs.mjs", import.meta.url).pathname, file], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 stale open item \(warning\)/);
  assert.match(r.stdout, /stale: S/);
});

test("check-refs still checks when run through a symlinked directory", () => {
  const dir = mkdtempSync(join(tmpdir(), "evidence-link-"));
  const link = join(dir, "repo");
  symlinkSync(new URL("..", import.meta.url).pathname, link);
  const file = join(dir, "board.json");
  writeFileSync(file, JSON.stringify({ items: [{ id: "A" }, { id: "A" }] }));
  const r = spawnSync(process.execPath, [join(link, "scripts", "check-refs.mjs"), file], { encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /used more than once/);
});

test("review fixes: a done until-prod item with an unreleased merged PR is not done", () => {
  const r = evidenceStatus(task({ status: "done", until: "prod", links: [pr(1, "merged", "integrated"), pr(2, "open")] }));
  assert.equal(r?.status, "blocked");
  assert.equal(evidenceStatus(task({ status: "done", until: "prod", links: [pr(1, "merged", "released")] })), null);
  const problems = checkRefs({ items: [task({ id: "P", status: "done", until: "prod", links: [pr(1, "merged", "integrated")] })] }).join("\n");
  assert.match(problems, /item P: status "done" but its PR links say "blocked"/);
});

test("review fixes: an operator task is never completed by its PRs", () => {
  assert.equal(evidenceStatus(task({ needs: "you", links: [pr(1, "merged")] })), null);
  assert.equal(evidenceStatus(task({ needs: undefined, links: [pr(1, "merged")] })), null, "no needs: the page shows it under Needs you");
  const problems = checkRefs({ items: [{ id: "O", kind: "task", title: "Sign the release", status: "todo", askedAt: "2026-12-09T10:00:00Z",
    action: { text: "Sign", how: "do" }, links: [pr(1, "merged")] }] });
  assert.deepEqual(problems, []);
});

test("review fixes: odd itemStaleAfterHours or updatedAt values never throw", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  const bad = { valueOf() { throw new Error("coerced"); }, toString() { throw new Error("coerced"); } };
  assert.equal(itemStaleAfterHours({ itemStaleAfterHours: bad }), 24);
  assert.equal(itemStaleAfterHours({ itemStaleAfterHours: "48" }), 24);
  assert.equal(isStaleItem(task({ updatedAt: bad }), {}, now), false);
  assert.equal(isStaleItem(task({ updatedAt: 0 }), {}, now), false);
  assert.doesNotThrow(() => staleWarnings({ project: { itemStaleAfterHours: {} }, items: [task({ updatedAt: {} })] }));
});

test("review fixes: ids are compared trimmed, as the page does", () => {
  assert.deepEqual(duplicateIds([{ id: "T-1" }, { id: " T-1 " }]), ["T-1"]);
});

test("cancelled items are never derived and never stale", () => {
  assert.equal(evidenceStatus(task({ status: "cancelled", links: [pr(1, "merged")] })), null);
  assert.equal(evidenceStatus(task({ status: "cancelled", until: "prod", links: [pr(1, "merged", "integrated")] })), null);
  const now = new Date("2026-12-12T12:00:00Z");
  assert.equal(isStaleItem(task({ status: "cancelled", updatedAt: "2026-12-01T00:00:00Z" }), {}, now), false);
  assert.deepEqual(checkRefs({ items: [task({ id: "X", status: "cancelled", links: [pr(1, "merged")] })] }), []);
});
