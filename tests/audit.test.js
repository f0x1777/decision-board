import assert from "node:assert/strict";
import test from "node:test";
globalThis.location ??= { href: "https://board.test/" }; // safeUrl resolves against the page
import { AUDIT_KINDS, auditEntries, auditSummary, filterAudit } from "../src/audit.js";

const state = {
  project: { operator: "op", timezone: "UTC" },
  people: [{ id: "op", name: "Ana" }, { id: "bot", name: "Builder", kind: "agent" }],
  items: [{ id: "A-1", title: "Ship it" }],
  activity: [
    { id: "a1", at: "2026-12-10T10:00:00Z", actor: "op", item: "A-1", text: "confirmed the package", human: true },
    { id: "a2", at: "2026-12-10T11:00:00Z", actor: "op", item: "A-1", text: "decided: B", human: true },
    { id: "a3", at: "2026-12-10T12:00:00Z", actor: "op", item: "A-1", text: "check the logs", kind: "note", human: true },
    { id: "a4", at: "2026-12-09T09:00:00Z", actor: "bot", item: "A-1", text: "opened the PR" },
    { id: "bad", at: "not a date", actor: "bot", text: "skipped" },
  ],
  register: [{ id: "D1", at: "2026-12-08T08:00:00Z", actor: "op", kind: "Confirmación exacta", text: "Release batch 3", items: ["A-1"] }],
  repoActivity: [
    { type: "pr_merged", number: 7, title: "Fix the importer", url: "https://example.org/pr/7", at: "2026-12-10T13:00:00Z", stage: "integrated" },
    { type: "pr_merged", number: 8, title: "Promote to main", url: "https://example.org/pr/8", at: "2026-12-10T14:00:00Z", stage: "released" },
    { type: "pr_opened", number: 9, title: "New source", url: "javascript:alert(1)", at: "2026-12-10T15:00:00Z" },
    { type: "pr_closed", number: 10, title: "Dropped", at: "2026-12-01T15:00:00Z" },
  ],
};

test("auditEntries puts every source on one timeline with a kind, who, what and object", () => {
  const rows = auditEntries(state);
  assert.deepEqual(rows.map((r) => r.kind), ["opened", "release", "merge", "note", "decision", "confirm", "update", "confirm", "closed"]);
  const merge = rows.find((r) => r.kind === "merge");
  assert.deepEqual([merge.pr.number, merge.pr.url, merge.text, merge.who], [7, "https://example.org/pr/7", "Fix the importer", "repo"]);
  // An unsafe URL is dropped; the PR number stays.
  assert.equal(rows.find((r) => r.kind === "opened").pr.url, null);
  assert.equal(rows.find((r) => r.id === "a1").who, "operator");
  assert.equal(rows.find((r) => r.id === "a4").who, "bot");
  assert.deepEqual(rows.find((r) => r.id === "D1").items, ["A-1"]);
  assert.equal(rows[0].day, "2026-12-10");
  for (const r of rows) assert.ok(AUDIT_KINDS.includes(r.kind), r.kind);
});

test("auditSummary counts kinds in the last seven days; filterAudit narrows by kind, who and text", () => {
  const rows = auditEntries(state);
  const sum = auditSummary(rows, new Date("2026-12-10T20:00:00Z"));
  assert.equal(sum.merge, 1);
  assert.equal(sum.closed, undefined); // Dec 1 is outside the week
  assert.equal(filterAudit(rows, { kinds: new Set(["merge", "release"]) }).length, 2);
  assert.equal(filterAudit(rows, { who: "operator" }).length, 4);
  assert.equal(filterAudit(rows, { q: "importer" }).length, 1);
  assert.equal(filterAudit(rows, { q: "a-1" }).length, 5);
});

test("only a human action is a confirmation; reviews are on the timeline; merges use mergedAt", () => {
  const rows = auditEntries({
    project: { operator: "op", timezone: "UTC" },
    activity: [{ id: "g", at: "2026-12-10T10:00:00Z", actor: "bot", text: "confirmed the rebuild is green" }],
    repoActivity: [
      { type: "review", number: 3, title: "Review", at: "2026-12-10T11:00:00Z" },
      { type: "pr_merged", number: 4, title: "Merged", at: "2026-12-10T12:00:00Z", mergedAt: "2026-12-09T12:00:00Z" },
    ],
  });
  assert.equal(rows.find((r) => r.id === "g").kind, "update");
  assert.equal(rows.find((r) => r.kind === "review").pr.number, 3);
  assert.equal(rows.find((r) => r.kind === "merge").day, "2026-12-09");
});
