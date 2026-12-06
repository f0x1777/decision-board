import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { layoutDiagram, validateVisual, visualText } from "../src/visuals.js";

const diagram = {
  type: "diagram",
  title: "Language tag on import",
  direction: "LR",
  nodes: [
    { id: "web", label: "Web", kind: "service" },
    { id: "api", label: "API", kind: "service" },
    { id: "queue", label: "Import queue", kind: "queue" },
    { id: "worker", label: "Worker", kind: "service" },
    { id: "db", label: "Documents DB", kind: "db" },
    { id: "lang", label: "Language API", kind: "external" },
  ],
  edges: [
    { from: "web", to: "api", label: "upload" },
    { from: "api", to: "queue", label: "job" },
    { from: "queue", to: "worker" },
    { from: "worker", to: "db", label: "tag" },
    { from: "worker", to: "lang", label: "detect" },
  ],
  groups: [{ id: "quarry", label: "Quarry", nodes: ["web", "api", "queue", "worker", "db"] }],
};

test("renderer source builds SVG with createElementNS and never innerHTML", () => {
  const src = readFileSync(new URL("../src/visuals.js", import.meta.url), "utf8");
  assert.match(src, /createElementNS/);
  assert.equal(/\binnerHTML\b/.test(src), false);
  assert.equal(/\binsertAdjacentHTML\b/.test(src), false);
  assert.equal(/\bDOMParser\b/.test(src), false);
  const mermaid = readFileSync(new URL("../src/mermaid.js", import.meta.url), "utf8");
  assert.match(mermaid, /mermaid@12\.4\.1\/dist\/mermaid\.min\.js/);
  assert.match(mermaid, /securityLevel:\s*"strict"/);
  assert.equal(/\binnerHTML\b/.test(mermaid), false);
});

test("bar, line, diagram and compare specs validate", () => {
  const bar = validateVisual({
    type: "bar",
    title: "Median time to the right document",
    unit: "s",
    series: [
      { label: "A", value: 18.4 },
      { label: "B", value: 9.1 },
    ],
  });
  assert.equal(bar.ok, true);
  assert.match(visualText(bar.value), /A: 18\.4 s/);

  const line = validateVisual({
    type: "line",
    title: "CI time on main",
    unit: "min",
    x: ["Nov 10", "Dec 8"],
    series: [
      { name: "p50", values: [14.2, 9] },
      { name: "p95", values: [18.6, 12.1] },
      { name: "p99", values: [21, 14] },
      { name: "max", values: [24, 16] },
    ],
  });
  assert.equal(line.ok, true);
  assert.equal(line.value.series.length, 4);

  const drawn = validateVisual(diagram);
  assert.equal(drawn.ok, true);
  assert.match(visualText(drawn.value), /Web → API \(upload\)/);
  assert.match(visualText(drawn.value), /Language API/);

  const grid = validateVisual({
    type: "compare",
    title: "What each choice costs",
    columns: ["Keep", "Drop"],
    rows: [{ label: "Effort", values: ["Notice", ""] }],
  });
  assert.equal(grid.ok, true);
  assert.match(visualText(grid.value), /Effort: Notice, —/);
});

test("invalid specs name the reason and do not throw", () => {
  const cases = [
    [null, /object/i],
    [{ title: "No type" }, /Missing type/],
    [{ type: "pie", title: "Nope" }, /Unknown type/],
    [{ type: "bar", title: " ", series: [{ label: "A", value: 1 }] }, /Title/],
    [{ type: "bar", title: "Cost", series: [] }, /non-empty/],
    [{ type: "bar", title: "Cost", series: [{ label: "A", value: "4" }] }, /finite number/],
    [{ type: "line", title: "CI", x: ["a"], series: [{ name: "p50", values: [1] }, { name: "p95", values: [1] }, { name: "p99", values: [1] }, { name: "max", values: [1] }, { name: "extra", values: [1] }] }, /limited to 4/],
    [{ type: "line", title: "CI", x: ["Mon", "Tue"], series: [{ name: "p50", values: [1] }] }, /x has 2/],
    [{ type: "diagram", title: "Flow", direction: "UP", nodes: [{ id: "a", label: "A" }], edges: [] }, /LR or TB/],
    [{ type: "diagram", title: "Flow", direction: "LR", nodes: [], edges: [] }, /at least one node/],
    [{ type: "diagram", title: "Flow", direction: "LR", nodes: [{ id: "a", label: "A" }, { id: "a", label: "B" }], edges: [] }, /Duplicate/],
    [{ type: "diagram", title: "Flow", direction: "LR", nodes: [{ id: "a", label: "A", kind: "cache" }], edges: [] }, /kind/],
    [{ type: "diagram", title: "Flow", direction: "LR", nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "a" }] }, /two different/],
    [{ type: "diagram", title: "Flow", direction: "LR", nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "missing" }] }, /unknown node/],
    [{ type: "compare", title: "Tradeoff", columns: ["A", "B"], rows: [{ label: "Cost", values: ["low"] }] }, /2 columns/],
    [{ type: "compare", title: "Tradeoff", columns: [], rows: [{ label: "Cost", values: [] }] }, /columns/],
  ];
  for (const [spec, pattern] of cases) {
    const result = validateVisual(spec);
    assert.equal(result.ok, false, JSON.stringify(spec));
    assert.match(result.reason, pattern);
  }
});

test("a diagram over 20 nodes is refused", () => {
  const nodes = Array.from({ length: 21 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
  const result = validateVisual({ type: "diagram", title: "Too big", direction: "LR", nodes, edges: [] });
  assert.equal(result.ok, false);
  assert.match(result.reason, /20/);
});

test("layered layout follows the longest path", () => {
  const laid = layoutDiagram(validateVisual(diagram).value);
  const byId = Object.fromEntries(laid.nodes.map((node) => [node.id, node]));
  assert.equal(byId.web.rank, 0);
  assert.equal(byId.api.rank, 1);
  assert.equal(byId.queue.rank, 2);
  assert.equal(byId.worker.rank, 3);
  assert.equal(byId.db.rank, 4);
  assert.equal(byId.lang.rank, 4);
  assert.ok(byId.api.x > byId.web.x);
  assert.ok(byId.worker.x > byId.queue.x);
  assert.ok(byId.lang.y > byId.db.y);
  assert.equal(laid.groups.length, 1);
  assert.ok(laid.width > NODE_MIN);
  assert.ok(laid.height > 40);
});

const NODE_MIN = 100;

test("top-to-bottom layout ranks downward and a cycle still places every node", () => {
  const tb = layoutDiagram({
    ...diagram,
    direction: "TB",
    groups: [],
  });
  const byId = Object.fromEntries(tb.nodes.map((node) => [node.id, node]));
  assert.ok(byId.api.y > byId.web.y);
  assert.ok(byId.worker.y > byId.queue.y);

  const loop = validateVisual({
    type: "diagram",
    title: "Loop",
    direction: "LR",
    nodes: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    edges: [
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ],
  });
  assert.equal(loop.ok, true);
  const placed = layoutDiagram(loop.value);
  assert.equal(placed.nodes.length, 2);
  assert.ok(placed.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
});

test("the sample board includes a diagram, a bar, a line and a compare", () => {
  const board = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  const visuals = [];
  for (const item of board.items) for (const visual of item.visuals || []) visuals.push(visual);
  for (const question of board.questions) {
    for (const option of question.options || []) for (const visual of option.visuals || []) visuals.push(visual);
  }
  for (const decision of board.decisions || []) for (const visual of decision.visuals || []) visuals.push(visual);
  const types = new Set(visuals.map((visual) => visual.type));
  for (const type of ["bar", "line", "diagram", "compare"]) assert.ok(types.has(type), type);
  for (const visual of visuals) {
    const result = validateVisual(visual);
    assert.equal(result.ok, true, result.reason || visual.title);
  }
  assert.ok(board.items.some((item) => typeof item.mermaid === "string" && item.mermaid.includes("flowchart")));
  assert.ok(board.questions.some((question) => question.options.some((option) => option.visuals?.length)));
  assert.ok(board.decisions.some((decision) => decision.visuals?.length));
});
