import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { normalizeBoard, staleHint } from "../src/lite.js";

const NOW = new Date("2026-12-06T12:00:00Z");

function contrast(fg, bg) {
  const L = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = (c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };
  const a = L(fg);
  const b = L(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function decl(block, name) {
  const m = block.match(new RegExp(`${name}\\s*:\\s*([^;]+)`));
  assert.ok(m, name);
  return m[1].trim();
}

test("a title and an id are enough", () => {
  const { board, issues } = normalizeBoard(
    { project: { id: "field-notes", name: "Field notes" }, items: [{ id: "N-1", title: "Write down what the lamp did", status: "open" }] },
    NOW,
  );
  assert.deepEqual(issues, []);
  assert.equal(board.version, 1);
  assert.equal(board.project.operator, "you");
  assert.equal(board.currentSprint, "s-2026-12-06");
  assert.equal(board.sprints[0].start, "2026-12-06");
  assert.equal(board.sprints[0].length, 2);
  assert.deepEqual(board.lanes, []);
  assert.equal(board.people[0].id, "you");
  assert.equal(board.people[0].kind, "human");
  assert.equal(board.items[0].kind, "task");
  assert.equal(board.items[0].status, "todo");
  assert.equal(board.items[0].needs, "you");
  assert.equal(board.items[0].sprint, "s-2026-12-06");
});

test("a full sample is left as it was", () => {
  const sample = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  const lumen = JSON.parse(readFileSync(new URL("../data/lumen.json", import.meta.url), "utf8"));
  for (const doc of [sample, lumen]) {
    const { board, issues } = normalizeBoard(doc, NOW);
    assert.deepEqual(issues, []);
    assert.deepEqual(board, doc);
  }
});

test("bad items are listed and the valid one stays", () => {
  const { board, issues } = normalizeBoard(
    {
      project: { id: "notes", name: "Notes" },
      items: [
        { id: "OK-1", title: "Keep this one" },
        { title: "Missing an id" },
        { id: "BAD", title: "Bad status", status: "nope" },
        { id: "x y", title: "Bad id" },
      ],
    },
    NOW,
  );
  assert.equal(board.items.length, 2);
  assert.equal(board.items[0].id, "OK-1");
  assert.equal(board.items[1].status, "todo");
  assert.deepEqual(
    issues.map((item) => item.path),
    ["/items/1/id", "/items/2/status", "/items/3/id"],
  );
  assert.match(issues[1].message, /nope/);
});

test("a project color is kept when it is safe and named when it is not", () => {
  const kept = normalizeBoard(
    { project: { id: "notes", name: "Notes", color: "#2231DD" }, items: [{ id: "N-1", title: "Keep" }] },
    NOW,
  );
  assert.equal(kept.board.project.color, "#2231dd");
  assert.deepEqual(kept.issues, []);
  const dropped = normalizeBoard(
    { project: { id: "notes", name: "Notes", color: "url(https://evil.example)" }, items: [{ id: "N-1", title: "Keep" }] },
    NOW,
  );
  assert.equal(dropped.board.project.color, undefined);
  assert.ok(dropped.issues.some((item) => item.path === "/project/color"));
});

test("freshness stays quiet without updatedAt and speaks once the board is old", () => {
  assert.equal(staleHint({ name: "Notes" }, NOW), null);
  assert.equal(staleHint({ updatedAt: "2026-12-06T10:00:00Z" }, NOW), null);
  assert.equal(staleHint({ updatedAt: "2026-12-04T12:00:00Z" }, NOW), "Board last updated 2 days ago");
  assert.equal(staleHint({ updatedAt: "2026-12-05T10:00:00Z" }, NOW), "Board last updated 26 hours ago");
  assert.equal(staleHint({ updatedAt: "2026-12-04T12:00:00Z", staleAfterHours: 100 }, NOW), null);
  assert.equal(staleHint({ updatedAt: "not-a-time" }, NOW), null);
});

test("--faint clears 4.5:1 on panel and ground in both themes", () => {
  const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");
  const root = css.match(/:root\{([^}]+)\}/)[1];
  const dark = css.match(/:root\[data-theme="dark"\]\{([^}]+)\}/)[1];
  const lightFaint = decl(root, "--faint");
  const lightPanel = decl(root, "--panel");
  const lightGround = decl(root, "--ground");
  const darkFaint = decl(dark, "--faint");
  const darkPanel = decl(dark, "--panel");
  const darkGround = decl(dark, "--ground");
  for (const [fg, bg] of [
    [lightFaint, lightPanel],
    [lightFaint, lightGround],
    [darkFaint, darkPanel],
    [darkFaint, darkGround],
  ]) {
    assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg} is ${contrast(fg, bg)}`);
  }
});
