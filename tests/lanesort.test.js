import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LANE_SORT, LANE_SORTS, nextLaneSort, parseLaneSort, sortLanes } from "../src/lanesort.js";

const row = (name, done, total, blocked = 0) => ({ name, done, total, blocked, left: total - done, pct: total ? Math.floor((done / total) * 100) : 0 });
// Board order: Bravo, Alpha, Delta, Charlie, then an empty lane. Alpha and Charlie tie on every number.
const rows = [row("Bravo", 8, 10, 1), row("Alpha", 1, 5), row("Empty", 0, 0), row("Delta", 2, 20, 3), row("Charlie", 1, 5)];
const names = (key, dir) => sortLanes(rows, { key, dir }).map((r) => r.name);

test("each column sorts both ways, equal values keep board order, empty lanes stay last", () => {
  assert.deepEqual(names("name", "asc"), ["Alpha", "Bravo", "Charlie", "Delta", "Empty"]);
  assert.deepEqual(names("name", "desc"), ["Delta", "Charlie", "Bravo", "Alpha", "Empty"]);
  assert.deepEqual(names("done", "desc"), ["Bravo", "Delta", "Alpha", "Charlie", "Empty"]);
  assert.deepEqual(names("done", "asc"), ["Alpha", "Charlie", "Delta", "Bravo", "Empty"]);
  assert.deepEqual(names("left", "desc"), ["Delta", "Alpha", "Charlie", "Bravo", "Empty"]);
  assert.deepEqual(names("left", "asc"), ["Bravo", "Alpha", "Charlie", "Delta", "Empty"]);
  assert.deepEqual(names("blocked", "desc"), ["Delta", "Bravo", "Alpha", "Charlie", "Empty"]);
  assert.deepEqual(names("blocked", "asc"), ["Alpha", "Charlie", "Bravo", "Delta", "Empty"]);
  assert.deepEqual(names("pct", "desc"), ["Bravo", "Alpha", "Charlie", "Delta", "Empty"]);
  assert.deepEqual(names("pct", "asc"), ["Delta", "Alpha", "Charlie", "Bravo", "Empty"]);
});

test("a first click descends for numbers and ascends for names, a second reverses", () => {
  for (const [key, dir] of Object.entries(LANE_SORTS)) {
    const first = nextLaneSort({ key: "other", dir: "asc" }, key);
    assert.equal(first.dir, dir);
    assert.notEqual(nextLaneSort(first, key).dir, dir);
  }
});

test("a stored sort that makes no sense is the default: most left first", () => {
  assert.deepEqual(parseLaneSort("pct:asc"), { key: "pct", dir: "asc" });
  for (const bad of [null, "", "nope:asc", "left:up", "toString:asc"]) assert.deepEqual(parseLaneSort(bad), DEFAULT_LANE_SORT);
});
