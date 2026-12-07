import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const schema = read("schema/board.schema.json");
const validate = ajv.compile(schema);
const sample = read("data/sample.json");

/** Validate one fragment of a board, by wrapping it in the sample. */
function ok(patch) {
  const board = structuredClone(sample);
  Object.assign(board, patch);
  const good = validate(board);
  return { good, errors: (validate.errors || []).map((e) => `${e.instancePath} ${e.message}`) };
}

test("the sample board, with register and snapshots, is valid", () => {
  assert.equal(validate(sample), true, JSON.stringify(validate.errors));
  assert.ok(sample.register.length >= 5);
  assert.ok(sample.snapshots.length >= 3);
});

test("register entries: id, at and text are required; extras are free", () => {
  assert.equal(ok({ register: [{ id: "D1", at: "2026-12-01T09:00:00Z", text: "x" }] }).good, true);
  assert.equal(ok({ register: [{ id: "D1", at: "2026-12-01T09:00:00Z", actor: "operator", kind: "scope", text: "x", items: ["A-1"], source: "https://example.org" }] }).good, true);
  assert.equal(ok({ register: [{ id: "D1", at: "2026-12-01T09:00:00Z" }] }).good, false);
  assert.equal(ok({ register: [{ id: "D1", text: "x" }] }).good, false);
  assert.equal(ok({ register: [{ id: "", at: "2026-12-01T09:00:00Z", text: "x" }] }).good, false);
  assert.equal(ok({ register: [{ id: "D1", at: "2026-12-01T09:00:00Z", text: "x", items: [1] }] }).good, false);
});

test("snapshots: a day and integer counts", () => {
  assert.equal(ok({ snapshots: [{ date: "2026-12-01", counts: { todo: 3, done: 2 }, total: 5 }] }).good, true);
  assert.equal(ok({ snapshots: [{ date: "Dec 1", counts: { todo: 3 } }] }).good, false);
  assert.equal(ok({ snapshots: [{ date: "2026-12-01", counts: { todo: -1 } }] }).good, false);
  assert.equal(ok({ snapshots: [{ date: "2026-12-01" }] }).good, false);
});

test("project.stages: id pattern, label, color, no unknown keys", () => {
  const project = (stages) => ({ project: { ...sample.project, stages } });
  assert.equal(ok(project([{ id: "draft", label: "Draft", color: "mute" }, { id: "shipped" }])).good, true);
  assert.equal(ok(project([])).good, false);
  assert.equal(ok(project([{ id: "has space" }])).good, false);
  assert.equal(ok(project([{ id: "a", icon: "x" }])).good, false);
});

test("repoActivity: lifecycle types, lane alias, timing fields; group is no longer required", () => {
  const events = [
    { type: "pr_opened", number: 1, at: "2026-12-01T10:00:00Z", lane: "platform" },
    { type: "pr_merged", number: 1, at: "2026-12-01T16:00:00Z", group: "platform", openedAt: "2026-12-01T10:00:00Z", queueEnteredAt: "2026-12-01T15:00:00Z", ciMinutes: 12.5, stage: "released" },
    { type: "pr_closed", number: 2, at: "2026-12-02T10:00:00Z" },
    { type: "review", number: 3, at: "2026-12-02T11:00:00Z" },
  ];
  assert.equal(ok({ repoActivity: events }).good, true);
  assert.equal(ok({ repoActivity: [{ type: "deploy", at: "2026-12-01T10:00:00Z" }] }).good, false);
  assert.equal(ok({ repoActivity: [{ type: "pr_merged", at: "2026-12-01T10:00:00Z", ciMinutes: -1 }] }).good, false);
  assert.equal(ok({ repoActivity: [{ type: "pr_merged", at: "yesterday" }] }).good, false);
});

test("links and lanes carry stage and timing fields; a lane may hold links", () => {
  const link = { type: "pr", number: 9, title: "x", state: "open", stage: "review", openedAt: "2026-12-01T10:00:00Z", mergedAt: "2026-12-02T10:00:00Z", queueEnteredAt: "2026-12-02T09:00:00Z", ciMinutes: 8 };
  assert.equal(ok({ lanes: [{ id: "a", name: "A", color: "#112233", links: [link] }] }).good, true);
  assert.equal(ok({ lanes: [{ id: "a", name: "A", color: "#112233", links: [{ type: "pr" }] }] }).good, false);
  const items = structuredClone(sample.items);
  items[0].links = [link];
  assert.equal(ok({ items }).good, true);
  items[0].links = [{ ...link, ciMinutes: "8" }];
  assert.equal(ok({ items }).good, false);
});
