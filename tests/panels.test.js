import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { HOME_VIEWS, formatProjectHash, parseLocationHash } from "../src/catalog.js";
import { normalizeBoard } from "../src/lite.js";
import { cleanGoals, cleanItemExtras, cleanPanels, goalProgress, goalTargetText, goalValueText, homeViewFor, inlineParts, panelsFor, rigorValues, textBlocks } from "../src/panels.js";

const demo = () => JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));
const issues = () => [];

test("the demo board keeps every panel and goal", () => {
  const { board, issues: found } = normalizeBoard(demo(), new Date("2026-12-09T10:00:00Z"));
  assert.deepEqual(found, []);
  assert.equal(board.panels.length, 5);
  assert.equal(board.goals.length, 3);
  assert.deepEqual(panelsFor(board, "home").map((p) => p.id), ["rigor-policy", "risks", "plan-48h"]);
  assert.equal(panelsFor(board).length, 5);
  assert.deepEqual(rigorValues(board.items), ["A", "B", "C"]);
});

test("panels: bad ones are dropped with a path, good ones stay", () => {
  const found = issues();
  const board = {
    panels: [
      { id: "ok", title: "Fine", kind: "list", items: ["a", "", 3, "b"] },
      { id: "ok", title: "Dupe", kind: "list", items: ["x"] },
      { id: "bad id", title: "Spaces", kind: "list", items: [] },
      { id: "nokind", title: "No kind" },
      { id: "t1", title: "Table without columns", kind: "table", rows: [] },
      { id: "t2", title: "Table", kind: "table", columns: ["A", "B"], rows: [[1, true, "extra"], "nope", ["x"]], placement: "elsewhere" },
      { id: "c1", title: "Cards", kind: "cards", cards: [{ title: "T", bullets: ["one", 2, " two "] }, { subtitle: "no title" }] },
      { id: "x1", title: "Text", kind: "text", text: "   " },
      null,
    ],
  };
  cleanPanels(board, found);
  assert.deepEqual(board.panels.map((p) => p.id), ["ok", "t2", "c1"]);
  assert.deepEqual(board.panels[0].items, ["a", "b"]);
  assert.deepEqual(board.panels[1].rows, [["1", "Yes"], ["x"]]);
  assert.equal(board.panels[1].placement, "reference");
  assert.deepEqual(board.panels[2].cards, [{ title: "T", bullets: ["one", "two"] }]);
  const paths = found.map((i) => i.path);
  for (const p of ["/panels/1/id", "/panels/2/id", "/panels/3/kind", "/panels/4/columns", "/panels/5/placement", "/panels/6/cards/1", "/panels/7/text", "/panels/8"]) assert.ok(paths.includes(p), p);
});

test("panels that are not a list are dropped", () => {
  const found = issues();
  const board = { panels: "nope" };
  cleanPanels(board, found);
  assert.equal(board.panels, undefined);
  assert.equal(found[0].path, "/panels");
});

test("text panels: paragraphs, bullet lists, and inline marks never become markup", () => {
  assert.deepEqual(textBlocks("One\ntwo\n\n- a\n- b\n\n\nLast"), [
    { type: "p", text: "One two" },
    { type: "ul", items: ["a", "b"] },
    { type: "p", text: "Last" },
  ]);
  assert.deepEqual(inlineParts("a **b** `c` <i>d</i>"), [
    { type: "text", text: "a " },
    { type: "bold", text: "b" },
    { type: "text", text: " " },
    { type: "code", text: "c" },
    { type: "text", text: " <i>d</i>" },
  ]);
  assert.deepEqual(inlineParts("plain"), [{ type: "text", text: "plain" }]);
});

test("goals: values, status and dates are checked", () => {
  const found = issues();
  const board = {
    goals: [
      { id: "g1", label: "Coverage", unit: "%", baseline: 40, milestone: 70, final: 90, current: 58, updatedAt: "2026-12-09", status: "on_track" },
      { id: "g1", label: "Dupe" },
      { id: "g2", label: "Bad", baseline: {}, current: "x", updatedAt: "not a date", status: "great" },
      { id: "g3" },
      { label: "No id" },
    ],
  };
  cleanGoals(board, found);
  assert.deepEqual(board.goals.map((g) => g.id), ["g1", "g2"]);
  assert.equal(board.goals[1].baseline, undefined);
  assert.equal(board.goals[1].current, "x");
  assert.equal(board.goals[1].updatedAt, undefined);
  assert.equal(board.goals[1].status, undefined);
  assert.ok(found.some((i) => i.path === "/goals/2/baseline"));
  assert.ok(found.some((i) => i.path === "/goals/2/status"));
});

test("goal progress runs from the baseline to the final target and handles targets below the baseline", () => {
  assert.deepEqual(goalProgress({ baseline: 40, milestone: 70, final: 90, current: 58 }), { pct: 36, mark: 60 });
  assert.deepEqual(goalProgress({ baseline: 900, target: 300, current: 450 }), { pct: 75, mark: null });
  assert.deepEqual(goalProgress({ baseline: 0, target: 10, current: 25 }), { pct: 100, mark: null });
  assert.deepEqual(goalProgress({ baseline: 5, target: 10, current: 1 }), { pct: 0, mark: null });
  assert.equal(goalProgress({ baseline: "low", target: "high", current: "medium" }), null);
  assert.equal(goalProgress({ baseline: 5, target: 5, current: 5 }), null);
  assert.equal(goalProgress({ baseline: 5, current: 6 }), null);
});

test("goal values read with their unit", () => {
  assert.equal(goalValueText(42, "%"), "42%");
  assert.equal(goalValueText(450, "ms"), "450 ms");
  assert.equal(goalValueText("medium", "ms"), "medium");
  assert.equal(goalValueText(undefined), "—");
  assert.equal(goalTargetText({ milestone: 70, final: 90, unit: "%" }), "70% → 90%");
  assert.equal(goalTargetText({ target: 300, unit: "ms" }), "300 ms");
});

test("item fields: rigor, tier alias, deps and doneWhen", () => {
  const found = issues();
  const a = { id: "A-1", tier: "B", rigorNote: " one review ", doneWhen: " shipped ", deps: ["A-2", "A-2", "A-1", "A-3"] };
  cleanItemExtras(a, "/items/0", found);
  assert.deepEqual({ rigor: a.rigor, tier: a.tier, note: a.rigorNote, done: a.doneWhen, deps: a.deps }, { rigor: "B", tier: undefined, note: "one review", done: "shipped", deps: ["A-2", "A-3"] });
  const b = { id: "B-1", rigor: "x".repeat(41), rigorNote: "orphan note", deps: "A-1", doneWhen: "   " };
  cleanItemExtras(b, "/items/1", found);
  assert.equal(b.rigor, undefined);
  assert.equal(b.rigorNote, undefined);
  assert.equal(b.deps, undefined);
  assert.equal(b.doneWhen, undefined);
  assert.deepEqual(found.map((i) => i.path), ["/items/1/rigor", "/items/1/deps"]);
});

test("home view: project.home wins, otherwise the Overview when there is content", () => {
  assert.equal(homeViewFor(null), "inbox");
  assert.equal(homeViewFor({ items: [] }), "inbox");
  assert.equal(homeViewFor({ items: [{ id: "a" }] }), "overview");
  assert.equal(homeViewFor({ items: [], goals: [{ id: "g" }] }), "overview");
  assert.equal(homeViewFor({ project: { home: "inbox" }, items: [{ id: "a" }] }), "inbox");
  assert.equal(homeViewFor({ project: { home: "roadmap" }, items: [] }), "roadmap");
  assert.equal(homeViewFor({ project: { home: "bogus" }, items: [{ id: "a" }] }), "overview");
  assert.equal(homeViewFor({ project: { home: "reference" }, items: [{ id: "a" }] }), "overview");
  assert.equal(homeViewFor({ project: { home: "reference" }, panels: [{ id: "p" }], items: [] }), "reference");
  assert.equal(homeViewFor({ project: { home: "goals" }, items: [{ id: "a" }] }), "overview");
  assert.equal(homeViewFor({ project: { home: "stack" }, items: [{ id: "a" }] }), "overview");
  assert.equal(homeViewFor({ project: { home: "stack" }, roster: [{ id: "m" }], items: [] }), "models");
  assert.equal(homeViewFor({ project: { home: "models" }, providers: [{ id: "p" }], items: [] }), "models");
  assert.equal(homeViewFor({ project: { home: "models" }, items: [{ id: "a" }] }), "overview");
  assert.ok(!HOME_VIEWS.includes("needs") && !HOME_VIEWS.includes("settings"));
});

test("an unknown project.home is reported and dropped", () => {
  const { board, issues: found } = normalizeBoard({ project: { id: "p", name: "P", home: "nowhere" }, items: [{ id: "a", title: "A" }] });
  assert.equal(board.project.home, undefined);
  assert.equal(found[0].path, "/project/home");
  const ok = normalizeBoard({ project: { id: "p", name: "P", home: "log" }, items: [] });
  assert.equal(ok.board.project.home, "log");
});

test("a bare address opens the board's home, a named view always wins", () => {
  const homeOf = (id) => (id === "b" ? "overview" : "inbox");
  const one = { multi: false, ids: ["a"], mainId: "a", homeOf: () => "overview" };
  assert.equal(parseLocationHash("", one).view, "overview");
  assert.equal(parseLocationHash("", one).redirect, null);
  assert.equal(parseLocationHash("#inbox", one).view, "inbox");
  assert.equal(parseLocationHash("#roadmap", one).view, "roadmap");
  assert.equal(parseLocationHash("#inbox/X-1", one).itemId, "X-1");
  const many = { multi: true, ids: ["a", "b"], mainId: "a", homeOf };
  assert.equal(parseLocationHash("", many).redirect, "#/p/a/inbox");
  assert.equal(parseLocationHash("#/p/b", many).redirect, "#/p/b/overview");
  assert.equal(parseLocationHash("#/p/b/inbox", many).redirect, null);
  assert.equal(parseLocationHash("", { multi: true, ids: ["a", "b"], mainId: "b", homeOf }).redirect, "#/p/b/overview");
  assert.equal(parseLocationHash("", { multi: false, ids: ["a"], mainId: "a" }).view, "inbox");
  assert.equal(parseLocationHash("", { ...one, homeOf: () => "needs" }).view, "inbox");
});

test("an unknown or unavailable view falls back to the board's home, not the Inbox", () => {
  const one = { multi: false, ids: ["a"], mainId: "a", homeOf: () => "overview" };
  assert.equal(parseLocationHash("#nonsense", one).view, "overview");
  assert.equal(parseLocationHash("#nonsense", one).redirect, "#overview");
  assert.equal(parseLocationHash("#needs", one).view, "overview");
  const many = { multi: true, ids: ["a", "b"], mainId: "a", homeOf: () => "overview" };
  assert.equal(parseLocationHash("#/p/b/nonsense", many).redirect, "#/p/b/overview");
  assert.equal(parseLocationHash("#/p/b/inbox", many).redirect, null);
  assert.equal(parseLocationHash("#nonsense", { multi: false, ids: ["a"], mainId: "a" }).view, "inbox");
});

test("reference and goals are routable views and the rigor filter survives the hash", () => {
  const opts = { multi: false, ids: ["a"], mainId: "a" };
  assert.equal(parseLocationHash("#reference", opts).view, "reference");
  assert.equal(parseLocationHash("#goals", opts).redirect, null);
  const hash = formatProjectHash({ multi: false, projectId: "a", view: "inbox", rigor: "strict review" });
  assert.equal(hash, "#inbox?rigor=strict+review");
  assert.equal(parseLocationHash(hash, opts).rigor, "strict review");
  assert.equal(formatProjectHash({ multi: false, projectId: "a", view: "inbox", rigor: "x".repeat(41) }), "#inbox");
  assert.equal(formatProjectHash({ multi: true, projectId: "a", view: "goals" }), "#/p/a/goals");
});

test("textBlocks accepts CRLF and whitespace-only blank lines", () => {
  const expected = [{ type: "p", text: "Intro" }, { type: "ul", items: ["one", "two"] }];
  assert.deepEqual(textBlocks("Intro\r\n\r\n- one\r\n- two"), expected);
  assert.deepEqual(textBlocks("Intro\n  \n- one\n- two"), expected);
  assert.deepEqual(textBlocks("Intro\n\t\n \n- one\n- two"), expected);
});

test("validStamp rejects impossible calendar days", async () => {
  const { validStamp } = await import("../src/panels.js");
  assert.equal(validStamp("2026-12-09"), true);
  assert.equal(validStamp("2028-02-29"), true);
  assert.equal(validStamp("2026-13-01"), false);
  assert.equal(validStamp("2026-02-30"), false);
  assert.equal(validStamp("2026-12-09T10:00:00Z"), true);
  const board = { goals: [{ id: "g", label: "G", updatedAt: "2026-13-01" }] };
  const issues = [];
  cleanGoals(board, issues);
  assert.equal(board.goals[0].updatedAt, undefined);
  assert.ok(issues.some((i) => i.path === "/goals/0/updatedAt"));
});

test("goalTrend compares current with the previous measurement and knows which way is better", async () => {
  const { goalTrend, cleanGoals } = await import("../src/panels.js");
  // Higher is better when the target is above the baseline.
  assert.deepEqual(goalTrend({ baseline: 10, target: 100, current: 40, previous: { value: 30, at: "2026-12-01" } }), { delta: 10, at: "2026-12-01", better: true });
  // Lower is better when the target is below the baseline (a cost to cut).
  assert.deepEqual(goalTrend({ baseline: 14, target: 10, current: 12, previous: { value: 13 } }), { delta: -1, at: null, better: true });
  assert.equal(goalTrend({ baseline: 14, target: 10, current: 13, previous: { value: 12 } }).better, false);
  assert.equal(goalTrend({ current: 5, previous: { value: 5 } }).delta, 0);
  // No previous, or values that are not numbers: no trend.
  assert.equal(goalTrend({ current: 5 }), null);
  assert.equal(goalTrend({ current: "ok", previous: { value: "meh" } }), null);
  // cleanGoals keeps a valid previous and lane, drops a bad one with an issue.
  const board = { goals: [{ id: "a", label: "A", lane: "core", previous: { value: 3, at: "2026-12-01" } }, { id: "b", label: "B", previous: "x" }] };
  const issues = [];
  cleanGoals(board, issues);
  assert.deepEqual(board.goals[0].previous, { value: 3, at: "2026-12-01" });
  assert.equal(board.goals[0].lane, "core");
  assert.equal(board.goals[1].previous, undefined);
  assert.equal(issues.length, 1);
});

test("goalTrend has no better or worse when baseline and target are the same", async () => {
  const { goalTrend } = await import("../src/panels.js");
  assert.equal(goalTrend({ baseline: 100, target: 100, current: 110, previous: { value: 100 } }).better, null);
});
