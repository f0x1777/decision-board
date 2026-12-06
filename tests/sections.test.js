import assert from "node:assert/strict";
import test from "node:test";
import {
  isSectionCollapsed,
  readCollapsedSections,
  writeSectionCollapsed,
  writeSectionsCollapsed,
} from "../src/prefs.js";

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const KEY = "decision-board:collapsed-sections";

test("collapsed sections are stored per project and only true keys remain", () => {
  globalThis.localStorage = memoryStorage();
  writeSectionCollapsed("quarry", "decision", true);
  writeSectionCollapsed("quarry", "task", true);
  writeSectionCollapsed("lumen", "confirm", true);
  assert.equal(isSectionCollapsed("quarry", "decision"), true);
  assert.equal(isSectionCollapsed("quarry", "confirm"), false);
  assert.equal(isSectionCollapsed("lumen", "confirm"), true);
  assert.equal(isSectionCollapsed("lumen", "decision"), false);
  const stored = JSON.parse(localStorage.getItem(KEY));
  assert.deepEqual(stored, { quarry: { decision: true, task: true }, lumen: { confirm: true } });
  writeSectionCollapsed("quarry", "decision", false);
  assert.equal(isSectionCollapsed("quarry", "decision"), false);
  assert.equal(isSectionCollapsed("quarry", "task"), true);
  writeSectionsCollapsed("quarry", ["task", "waiting"], false);
  assert.deepEqual(readCollapsedSections(), { lumen: { confirm: true } });
});

test("an empty map removes the storage key", () => {
  globalThis.localStorage = memoryStorage();
  writeSectionCollapsed("quarry", "decision", true);
  writeSectionCollapsed("quarry", "decision", false);
  assert.equal(localStorage.getItem(KEY), null);
  assert.deepEqual(readCollapsedSections(), {});
});

test("bad JSON, odd ids, and a thrown storage stay quiet", () => {
  globalThis.localStorage = memoryStorage();
  localStorage.setItem(KEY, "{");
  assert.deepEqual(readCollapsedSections(), {});
  localStorage.setItem(KEY, JSON.stringify({ "bad id": { decision: true }, quarry: { "has space": true, decision: false, task: true } }));
  assert.deepEqual(readCollapsedSections(), { quarry: { task: true } });
  assert.equal(writeSectionCollapsed("nope id", "decision", true).quarry.task, true);
  assert.equal(localStorage.getItem(KEY).includes("nope"), false);

  globalThis.localStorage = {
    getItem() {
      throw new Error("disabled");
    },
    setItem() {
      throw new Error("disabled");
    },
    removeItem() {
      throw new Error("disabled");
    },
  };
  writeSectionCollapsed("notes", "task", true);
  assert.equal(isSectionCollapsed("notes", "task"), true);
  writeSectionsCollapsed("notes", ["task", "confirm"], false);
  assert.equal(isSectionCollapsed("notes", "task"), false);
  assert.equal(isSectionCollapsed("notes", "confirm"), false);
});
