import assert from "node:assert/strict";
import test, { before } from "node:test";
import { collectRegister, decisionsForItem, filterRegister, groupByDay, rangeFor, registerFacets, normalizeActor } from "../src/register.js";

before(() => {
  if (typeof globalThis.location === "undefined") globalThis.location = { href: "http://localhost:8000/" };
});

function board(extra = {}) {
  return {
    project: { id: "p", timezone: "UTC", operator: "you" },
    items: [],
    register: [
      { id: "D1", at: "2026-12-01T09:00:00Z", actor: "operator", kind: "scope", text: "Freeze the scope.", items: ["A-1"] },
      { id: "D2", at: "2026-12-05T10:00:00Z", actor: "coordinator", kind: "policy", text: "Rollback note on every migration.", items: ["A-1", "B-2"], source: "https://example.org/d2" },
      { id: "D10", at: "2026-12-05T10:00:00Z", actor: "you", kind: "Cut", text: "Drop the dark landing.", items: ["B-2"] },
      { id: "D3", at: "2026-12-08T10:00:00Z", text: "Agent default actor." },
    ],
    activity: [
      { id: "h1", at: "2026-12-08T12:00:00Z", actor: "you", item: "A-1", text: "confirmed the exact object as is", human: true },
      { id: "h2", at: "2026-12-08T13:00:00Z", actor: "you", item: "B-2", text: "decided: option b", human: true },
      { id: "n1", at: "2026-12-08T14:00:00Z", actor: "you", item: "B-2", text: "added a note", human: true },
      { id: "a1", at: "2026-12-08T15:00:00Z", actor: "bot", item: "B-2", text: "confirmed something", human: false },
    ],
    ...extra,
  };
}

test("agent entries and the operator's board decisions form one register, newest first", () => {
  const all = collectRegister(board());
  assert.deepEqual(
    all.map((e) => e.id),
    ["H-h2", "H-h1", "D3", "D10", "D2", "D1"],
  );
  const h2 = all[0];
  assert.deepEqual({ actor: h2.actor, kind: h2.kind, items: h2.items, origin: h2.origin }, { actor: "operator", kind: "decision", items: ["B-2"], origin: "board" });
  assert.equal(all[1].kind, "confirmation");
  assert.equal(all.find((e) => e.id === "D3").actor, "agent");
  assert.equal(all.find((e) => e.id === "D3").kind, "decision");
});

test("a tie in time orders by the number in the id, newest first", () => {
  const ids = collectRegister(board()).map((e) => e.id);
  assert.ok(ids.indexOf("D10") < ids.indexOf("D2"));
});

test("the operator id and the word `operator` are one actor; a note or a bot line is not a decision", () => {
  assert.equal(normalizeActor("you", "you"), "operator");
  assert.equal(normalizeActor("operator", "you"), "operator");
  assert.equal(normalizeActor("coordinator", "you"), "coordinator");
  assert.equal(normalizeActor("", "you"), "agent");
  const all = collectRegister(board());
  assert.equal(all.find((e) => e.id === "D10").actor, "operator");
  assert.equal(all.some((e) => e.id === "H-n1" || e.id === "H-a1"), false);
});

test("bad rows are skipped: duplicate id, no text, bad date, not an object", () => {
  const all = collectRegister(
    board({
      register: [
        { id: "D1", at: "2026-12-01T09:00:00Z", text: "first" },
        { id: "D1", at: "2026-12-02T09:00:00Z", text: "dup" },
        { id: "D2", at: "nope", text: "bad date" },
        { id: "D3", at: "2026-12-02T09:00:00Z", text: "  " },
        null,
        "x",
      ],
      activity: [],
    }),
  );
  assert.deepEqual(all.map((e) => [e.id, e.text]), [["D1", "first"]]);
});

test("text is cleaned, and only an http(s) source becomes a link", () => {
  const all = collectRegister(
    board({
      register: [
        { id: "D1", at: "2026-12-01T09:00:00Z", text: "a\u0000b\n\nc", source: "javascript:alert(1)" },
        { id: "D2", at: "2026-12-01T10:00:00Z", text: "ok", source: "https://example.org/x" },
      ],
      activity: [],
    }),
  );
  const d1 = all.find((e) => e.id === "D1");
  assert.equal(d1.text, "a b c");
  assert.equal(d1.sourceUrl, null);
  assert.equal(all.find((e) => e.id === "D2").sourceUrl, "https://example.org/x");
});

test("days follow the project time zone", () => {
  const all = collectRegister(board({ project: { id: "p", timezone: "America/Argentina/Buenos_Aires", operator: "you" }, register: [{ id: "D1", at: "2026-12-02T01:30:00Z", text: "late" }], activity: [] }));
  assert.equal(all[0].day, "2026-12-01");
});

test("filters: search, who, kind, item, and date range combine", () => {
  const all = collectRegister(board());
  const ids = (f) => filterRegister(all, f).map((e) => e.id);
  assert.deepEqual(ids({ q: "rollback" }), ["D2"]);
  assert.deepEqual(ids({ q: "d10" }), ["D10"], "search covers the id");
  assert.deepEqual(ids({ q: "example.org" }), ["D2"], "and the source");
  assert.deepEqual(ids({ q: "b-2", who: "operator" }), ["H-h2", "D10"]);
  assert.deepEqual(ids({ who: "coordinator" }), ["D2"]);
  assert.deepEqual(ids({ kind: "cut" }), ["D10"]);
  assert.deepEqual(ids({ item: "A-1" }), ["H-h1", "D2", "D1"]);
  assert.deepEqual(ids({ item: "A-1", kind: "policy" }), ["D2"]);
  assert.deepEqual(ids({ range: { from: "2026-12-05", to: "2026-12-05" } }), ["D10", "D2"]);
  assert.deepEqual(ids({ range: { from: "2026-12-06", to: null } }), ["H-h2", "H-h1", "D3"]);
  assert.deepEqual(ids({ q: "nothing like this" }), []);
  assert.equal(ids({}).length, all.length);
});

test("range presets and a custom range", () => {
  assert.deepEqual(rangeFor("all", "2026-12-09"), { from: null, to: null });
  assert.deepEqual(rangeFor("today", "2026-12-09"), { from: "2026-12-09", to: "2026-12-09" });
  assert.deepEqual(rangeFor("7d", "2026-12-09"), { from: "2026-12-03", to: "2026-12-09" });
  assert.deepEqual(rangeFor("30d", "2026-12-09"), { from: "2026-11-10", to: "2026-12-09" });
  assert.deepEqual(rangeFor("custom", "2026-12-09", { from: "2026-12-05", to: "2026-12-01" }), { from: "2026-12-01", to: "2026-12-05" });
  assert.deepEqual(rangeFor("custom", "2026-12-09", { from: "junk", to: "2026-12-01" }), { from: null, to: "2026-12-01" });
  const all = collectRegister(board());
  assert.deepEqual(filterRegister(all, { range: rangeFor("7d", "2026-12-09") }).map((e) => e.id), ["H-h2", "H-h1", "D3", "D10", "D2"]);
  assert.deepEqual(filterRegister(all, { range: rangeFor("today", "2026-12-08") }).map((e) => e.id), ["H-h2", "H-h1", "D3"]);
});

test("grouping by day, facets, and an item's own decisions", () => {
  const all = collectRegister(board());
  assert.deepEqual(groupByDay(all).map((g) => [g.day, g.entries.length]), [["2026-12-08", 3], ["2026-12-05", 2], ["2026-12-01", 1]]);
  assert.deepEqual(registerFacets(all), { who: ["operator", "agent", "coordinator"], kinds: ["confirmation", "cut", "decision", "policy", "scope"] });
  assert.deepEqual(decisionsForItem(all, "B-2").map((e) => e.id), ["H-h2", "D10", "D2"]);
  assert.deepEqual(decisionsForItem(all, "none"), []);
});

test("an empty or missing register is an empty list", () => {
  assert.deepEqual(collectRegister({ project: { operator: "you" } }), []);
  assert.deepEqual(collectRegister({ register: "x", activity: [] }), []);
});

test("a source that is not an http(s) URL stays plain text", () => {
  const all = collectRegister(
    board({
      register: [
        { id: "S1", at: "2026-12-01T09:00:00Z", text: "a", source: "Standup, 8 Dec" },
        { id: "S2", at: "2026-12-01T09:01:00Z", text: "b" },
        { id: "S3", at: "2026-12-01T09:02:00Z", text: "c", source: "https://example.org/x" },
      ],
      activity: [],
    }),
  );
  const by = Object.fromEntries(all.map((e) => [e.id, e]));
  assert.equal(by.S1.sourceUrl, null);
  assert.equal(by.S1.source, "Standup, 8 Dec");
  assert.equal(by.S2.sourceUrl, null);
  assert.equal(by.S3.sourceUrl, "https://example.org/x");
});

test("a decision's status comes from its items: executed when every linked item is done, else answered", async () => {
  const { decisionStatus } = await import("../src/register.js");
  const state = { items: [{ id: "A", status: "done" }, { id: "B", status: "in_progress" }, { id: "C", status: "cancelled" }] };
  assert.equal(decisionStatus({ items: ["A"] }, state), "executed");
  assert.equal(decisionStatus({ items: ["A", "C"] }, state), "executed");
  assert.equal(decisionStatus({ items: ["A", "B"] }, state), "answered");
  // A name that is not on the board keeps it answered: nothing proves that part ran.
  assert.equal(decisionStatus({ items: ["ZZ"] }, state), "answered");
  assert.equal(decisionStatus({ items: ["A", "ZZ"] }, state), "answered");
  assert.equal(decisionStatus({ items: [] }, state), "answered");
});

test("parseChoice reads an option letter with a quoted label and fails closed otherwise", async () => {
  const { parseChoice } = await import("../src/register.js");
  assert.deepEqual(parseChoice("OPERATOR (board) q-1: C «Keep them» — then remove"), { id: "C", label: "Keep them" });
  assert.deepEqual(parseChoice('q-7: B "Ship behind a flag" after review'), { id: "B", label: "Ship behind a flag" });
  assert.deepEqual(parseChoice("decided: A"), { id: "A", label: "" });
  assert.equal(parseChoice("Freeze the scope for the release."), null);
  assert.equal(parseChoice("A plan with «quotes» but no option"), null);
});

test("pendingDecisions lists the decisions and confirmations that wait on the operator", async () => {
  const { pendingDecisions } = await import("../src/register.js");
  const state = {
    project: { operator: "you" },
    items: [
      { id: "Q1", kind: "decision", title: "Keep the importer?", status: "todo", askedAt: "2026-12-08T10:00:00Z", question: "q1", owner: "you" },
      { id: "T1", kind: "task", title: "A task", status: "todo", owner: "you" },
      { id: "Q2", kind: "decision", title: "Old one", status: "done" },
    ],
    questions: [{ id: "q1", item: "Q1", options: [{ id: "A", label: "Keep" }, { id: "B", label: "Drop" }], recommended: "B" }],
  };
  const rows = pendingDecisions(state, (it) => (it.status === "done" ? "resolved" : it.owner === "you" ? "you" : "waiting"));
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].id, rows[0].status, rows[0].options, rows[0].recommended], ["Q1", "pending", 2, "Drop"]);
});

test("review fixes: a deferral stays answered; pending is the current sprint; choices come from answers or an anchored option", async () => {
  const { decisionStatus, pendingDecisions, parseChoice } = await import("../src/register.js");
  const state = { items: [{ id: "C", status: "done" }] };
  // "said not yet" deferred the approval: closing the item later does not execute it.
  assert.equal(decisionStatus({ origin: "board", text: "said not yet: wait for the backup", items: ["C"] }, state), "answered");
  assert.equal(decisionStatus({ origin: "board", text: "confirmed the package", items: ["C"] }, state), "executed");
  // A prebuilt index gives the same answer.
  assert.equal(decisionStatus({ items: ["C"] }, state, new Map([["C", state.items[0]]])), "executed");
  const board = {
    currentSprint: "s2",
    items: [
      { id: "OLD", kind: "decision", title: "Old ask", status: "todo", sprint: "s1" },
      { id: "NEW", kind: "decision", title: "New ask", status: "todo", sprint: "s2" },
    ],
  };
  assert.deepEqual(pendingDecisions(board, () => "you").map((p) => p.id), ["NEW"]);
  // The board records answers as "answered B · Drop".
  assert.deepEqual(parseChoice("answered B · Drop the importer"), { id: "B", label: "Drop the importer" });
  // A published entry names its option right after an optional "q-id:" prefix; a quoted option later in a sentence is not the choice.
  assert.deepEqual(parseChoice("OPERATOR (board) q-1: C «Keep them» — then remove"), { id: "C", label: "Keep them" });
  assert.equal(parseChoice("We discussed the plan and option B «Later» was rejected by the agent long ago in the thread"), null);
});
