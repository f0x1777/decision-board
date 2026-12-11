import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptTarget,
  ageMs,
  blockImpact,
  blockLabel,
  comparePending,
  confirmDiff,
  detectWorkUrl,
  diffRows,
  isStuck,
  linkLabel,
  linkKind,
  pendingItems,
  recommendationName,
  recommendationOf,
} from "../src/decide.js";
import { normalizeBoard } from "../src/lite.js";
import { needsRows } from "../src/views/needs.js";

const NOW = new Date("2026-12-09T10:20:00Z");

function board(items, extra = {}) {
  return {
    project: { id: "p", name: "P", operator: "you", ...extra.project },
    currentSprint: "s",
    sprints: [{ id: "s", name: "Now", start: "2026-12-01", length: 2 }],
    lanes: [],
    people: [{ id: "data-agent", name: "data-agent", kind: "agent" }],
    items,
    packages: extra.packages || [],
    questions: extra.questions || [],
    confirmations: extra.confirmations || [],
    decisions: extra.decisions || [],
    activity: [],
  };
}

test("blocks are quiet when the field is absent", () => {
  const item = { id: "A", title: "Ask" };
  assert.equal(blockImpact(item), 0);
  assert.equal(blockLabel(item, { items: [], people: [] }, NOW), null);
  assert.equal(isStuck(item, {}, NOW), false);
  assert.equal(ageMs(item, NOW), 0);
});

test("blocking label counts entries, age, and names", () => {
  const item = {
    id: "DAT-7",
    blocks: ["DAT-11", "search", "data-agent"],
    blockedSince: "2026-12-09T08:20:00Z",
  };
  const state = {
    project: {},
    items: [{ id: "DAT-11" }, item],
    people: [{ id: "data-agent", name: "data-agent" }],
  };
  const label = blockLabel(item, state, NOW);
  assert.equal(label.text, "Blocking 3 · 2h");
  assert.deepEqual(label.names, ["DAT-11", "search", "data-agent"]);
  assert.equal(label.stuck, false);
});

test("a block older than the threshold is stuck, and the threshold is configurable", () => {
  const over = { id: "A", blocks: ["web"], blockedSince: "2026-12-09T05:20:00Z" };
  assert.equal(isStuck(over, {}, NOW), true);
  assert.equal(isStuck(over, { blockedAfterHours: 5 }, NOW), false);
  const exact = { id: "B", blocks: ["web"], blockedSince: "2026-12-09T06:20:00Z" };
  assert.equal(isStuck(exact, {}, NOW), false);
});

test("pending items sort by impact, then age, then id", () => {
  const items = [
    { id: "M", kind: "task", title: "Middle", status: "todo", sprint: "s", needs: "you" },
    { id: "A", kind: "task", title: "Old", status: "todo", sprint: "s", needs: "you", blocks: ["x"], blockedSince: "2026-12-09T01:20:00Z" },
    { id: "Z", kind: "decision", title: "Heavy", status: "todo", sprint: "s", needs: "you", blocks: ["x", "y"], blockedSince: "2026-12-09T09:20:00Z" },
    { id: "B", kind: "task", title: "Waiting", status: "todo", sprint: "s", needs: "agent", blocks: ["x", "y", "z"] },
  ];
  const state = board(items, { questions: [{ id: "qz", item: "Z", prompt: "Pick", options: [{ id: "a", label: "A" }] }] });
  assert.deepEqual(pendingItems(state, NOW).map((it) => it.id), ["Z", "A", "M"]);
  assert.equal(comparePending(items[2], items[1], state, NOW) < 0, true);
});

test("needs you keeps project order when impact ties", () => {
  const quarry = {
    id: "quarry",
    name: "Quarry",
    state: board([{ id: "A", kind: "task", title: "Ask", status: "todo", sprint: "s", needs: "you" }]),
  };
  const lumen = {
    id: "lumen",
    name: "Lumen",
    state: board(
      [{ id: "LUM-2", kind: "confirm", title: "Publish", status: "todo", sprint: "s", needs: "you", package: "p" }],
      { packages: [{ id: "p", item: "LUM-2", object: { n: 1 }, what: "", changes: "", irreversible: "Nothing", undo: "" }] },
    ),
  };
  const rows = needsRows([lumen, quarry]);
  assert.deepEqual(rows.map((row) => row.item.id), ["LUM-2", "A"]);
});

test("needs you puts the heavier block first", () => {
  const quarry = {
    id: "quarry",
    name: "Quarry",
    state: board([{ id: "A", kind: "task", title: "Ask", status: "todo", sprint: "s", needs: "you", blocks: ["x", "y"] }]),
  };
  const lumen = {
    id: "lumen",
    name: "Lumen",
    state: board([{ id: "LUM-2", kind: "task", title: "Publish", status: "todo", sprint: "s", needs: "you" }]),
  };
  const rows = needsRows([lumen, quarry]);
  assert.deepEqual(rows.map((row) => row.item.id), ["A", "LUM-2"]);
});

test("recommendation is optional and rejects an unknown risk at normalize time", () => {
  assert.equal(recommendationOf({ id: "A" }), null);
  assert.equal(recommendationOf({ recommendation: {} }), null);
  const rec = recommendationOf({
    recommendation: { option: "B", reason: "Shorter", risk: "low", reversible: true },
  });
  assert.equal(rec.option, "B");
  assert.equal(rec.risk, "low");
  assert.equal(rec.reversible, true);

  const { board: next, issues } = normalizeBoard(
    {
      project: { id: "p", name: "P" },
      items: [{ id: "A", title: "Ask", recommendation: { option: "B", risk: "huge", reversible: "yes" }, blocks: [1] }],
    },
    NOW,
  );
  assert.equal(next.items[0].recommendation.option, "B");
  assert.equal(next.items[0].recommendation.risk, undefined);
  assert.equal(next.items[0].blocks, undefined);
  assert.ok(issues.some((issue) => issue.path === "/items/0/recommendation/risk"));
  assert.ok(issues.some((issue) => issue.path === "/items/0/blocks"));
});

test("accepting a decision picks that option, and a confirmation stays a confirmation", () => {
  const decision = { id: "WEB-9", kind: "decision", question: "q", recommendation: { option: "B" } };
  const state = board([decision], {
    questions: [{ id: "q", item: "WEB-9", prompt: "Which?", options: [{ id: "A", label: "A" }, { id: "B", label: "B" }] }],
  });
  assert.deepEqual(acceptTarget(decision, state), { kind: "answer", questionId: "q", choice: "B" });
  assert.equal(recommendationName(decision, state), "B");

  const confirm = { id: "DAT-7", kind: "confirm", package: "pkg", recommendation: { option: "confirm", risk: "medium" } };
  const confirmState = board([confirm], {
    packages: [{ id: "pkg", item: "DAT-7", object: { batch_size: 5000 }, what: "", changes: "", irreversible: "Writes", undo: "" }],
  });
  assert.deepEqual(acceptTarget(confirm, confirmState), { kind: "confirm" });
  assert.equal(acceptTarget({ id: "T", kind: "task" }, state), null);
});

test("diff comes from the package before field and only when present", () => {
  assert.equal(confirmDiff({ id: "A" }, { object: { n: 1 } }), null);
  const fromBefore = confirmDiff({ id: "A" }, { before: { n: 1 }, object: { n: 2 } });
  assert.deepEqual(fromBefore, { before: { n: 1 }, after: { n: 2 } });
  const fromItem = confirmDiff({ diff: { before: ["a"], after: ["b"] } }, { object: { n: 1 } });
  assert.deepEqual(fromItem, { before: ["a"], after: ["b"] });
  const rows = diffRows({ batch_size: 2000, pause: ["indexer"] }, { batch_size: 5000, pause: ["indexer"] });
  const changed = rows.filter((row) => row.kind === "changed");
  assert.deepEqual(changed.map((row) => row.key), ["batch_size"]);
  assert.equal(changed[0].before, "2000");
  assert.equal(changed[0].after, "5000");
});

test("work links are labeled from the URL and never fetched", () => {
  assert.equal(linkLabel({ type: "pr", url: "https://github.com/acme/docs/pull/58", state: "merged" }), "docs#58");
  assert.equal(linkKind({ type: "url", url: "https://github.com/acme/docs/issues/12" }), "issue");
  assert.equal(linkLabel({ type: "linear", url: "https://linear.app/quarry/issue/LIN-119/search-layout" }), "LIN-119");
  assert.deepEqual(detectWorkUrl("https://www.github.com/acme/app/pull/3"), { type: "pr", label: "app#3" });
  assert.equal(detectWorkUrl("https://github.com.evil.com/acme/app/pull/3"), null);
  assert.equal(linkLabel({ type: "issue", number: 137, title: "Backfill", state: "open", url: "https://git.example.org/quarry/quarry/issues/137" }), "#137");
  assert.equal(linkLabel({ type: "url", url: "https://example.com/notes" }), "Link");
});
