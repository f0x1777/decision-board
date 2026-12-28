import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  canonical,
  stepsByWho,
  jsonEqual,
  changedKeys,
  confirmation,
  turn,
  actionType,
  actionCounts,
  parseDay,
  isoDay,
  addDays,
  daysBetween,
  sprintRange,
  sprintPhase,
  validateSprint,
  safeUrl,
  attachmentPreviewUrl,
  formatByteCount,
  isPreviewDataImage,
  linkAttachmentName,
  safeColor,
  TITLE_MAX,
  titleWarning,
  excerpt,
  previewDataset,
} from "../src/model.js";

describe("jsonEqual", () => {
  it("returns true for identical primitives", () => {
    assert.equal(jsonEqual(1, 1), true);
    assert.equal(jsonEqual("a", "a"), true);
    assert.equal(jsonEqual(null, null), true);
    assert.equal(jsonEqual(true, true), true);
  });

  it("returns false for different primitives", () => {
    assert.equal(jsonEqual(1, 2), false);
    assert.equal(jsonEqual("a", "b"), false);
    assert.equal(jsonEqual(null, undefined), false);
    assert.equal(jsonEqual(true, false), false);
  });

  it("treats key order as irrelevant", () => {
    const a = { x: 1, y: 2 };
    const b = { y: 2, x: 1 };
    assert.equal(jsonEqual(a, b), true);
  });

  it("handles deeply nested objects with different key order", () => {
    const a = { outer: { z: 3, a: 1, m: 2 }, top: "x" };
    const b = { top: "x", outer: { a: 1, m: 2, z: 3 } };
    assert.equal(jsonEqual(a, b), true);
  });

  it("arrays preserve order", () => {
    assert.equal(jsonEqual([1, 2, 3], [1, 2, 3]), true);
    assert.equal(jsonEqual([1, 2, 3], [3, 2, 1]), false);
  });

  it("arrays with objects respect key order inside objects", () => {
    const a = [{ b: 2, a: 1 }];
    const b = [{ a: 1, b: 2 }];
    assert.equal(jsonEqual(a, b), true);
  });

  it("arrays of different lengths are not equal", () => {
    assert.equal(jsonEqual([1, 2], [1, 2, 3]), false);
    assert.equal(jsonEqual([1, 2, 3], [1, 2]), false);
  });

  it("empty objects and arrays", () => {
    assert.equal(jsonEqual({}, {}), true);
    assert.equal(jsonEqual([], []), true);
    assert.equal(jsonEqual({}, []), false);
  });

  it("nested arrays", () => {
    assert.equal(jsonEqual([[1, 2], [3]], [[1, 2], [3]]), true);
    assert.equal(jsonEqual([[1, 2], [3]], [[1, 2], [4]]), false);
  });

  it("mixed nested structures", () => {
    const a = { items: [{ id: 1, tags: ["a", "b"] }], meta: { count: 1 } };
    const b = { meta: { count: 1 }, items: [{ tags: ["a", "b"], id: 1 }] };
    assert.equal(jsonEqual(a, b), true);
  });

  it("detects differences in nested values", () => {
    const a = { outer: { inner: { value: 1 } } };
    const b = { outer: { inner: { value: 2 } } };
    assert.equal(jsonEqual(a, b), false);
  });

  it("handles null vs object", () => {
    assert.equal(jsonEqual({ a: null }, { a: {} }), false);
    assert.equal(jsonEqual({ a: null }, { a: null }), true);
  });

  it("handles undefined values (dropped by JSON)", () => {
    const a = { x: 1, y: undefined };
    const b = { x: 1 };
    assert.equal(jsonEqual(a, b), true);
  });
});

describe("canonical", () => {
  it("sorts object keys deterministically", () => {
    const a = canonical({ z: 1, a: 2, m: 3 });
    const b = canonical({ a: 2, m: 3, z: 1 });
    assert.equal(a, b);
    assert.equal(a, '{"a":2,"m":3,"z":1}');
  });

  it("sorts keys recursively", () => {
    const result = canonical({ b: { y: 1, x: 2 }, a: 3 });
    assert.equal(result, '{"a":3,"b":{"x":2,"y":1}}');
  });
});

describe("changedKeys", () => {
  it("returns empty array for identical objects", () => {
    const a = { x: 1, y: 2 };
    const b = { y: 2, x: 1 };
    assert.deepEqual(changedKeys(a, b), []);
  });

  it("detects added keys", () => {
    const a = { x: 1 };
    const b = { x: 1, y: 2 };
    assert.deepEqual(changedKeys(a, b), ["y"]);
  });

  it("detects removed keys", () => {
    const a = { x: 1, y: 2 };
    const b = { x: 1 };
    assert.deepEqual(changedKeys(a, b), ["y"]);
  });

  it("detects changed values", () => {
    const a = { x: 1, y: 2 };
    const b = { x: 1, y: 3 };
    assert.deepEqual(changedKeys(a, b), ["y"]);
  });

  it("detects multiple changes", () => {
    const a = { a: 1, b: 2, c: 3 };
    const b = { a: 1, b: 99, d: 4 };
    assert.deepEqual(changedKeys(a, b), ["b", "c", "d"]);
  });

  it("compares nested objects by canonical form", () => {
    const a = { nested: { x: 1, y: 2 } };
    const b = { nested: { y: 2, x: 1 } };
    assert.deepEqual(changedKeys(a, b), []);
  });

  it("detects nested object changes", () => {
    const a = { nested: { x: 1 } };
    const b = { nested: { x: 2 } };
    assert.deepEqual(changedKeys(a, b), ["nested"]);
  });

  it("handles null and undefined inputs", () => {
    assert.deepEqual(changedKeys(null, { a: 1 }), ["a"]);
    assert.deepEqual(changedKeys({ a: 1 }, null), ["a"]);
    assert.deepEqual(changedKeys(undefined, undefined), []);
  });

  it("returns sorted keys", () => {
    const a = {};
    const b = { z: 1, a: 2, m: 3 };
    assert.deepEqual(changedKeys(a, b), ["a", "m", "z"]);
  });
});

describe("confirmation", () => {
  const makeState = (packages = [], confirmations = []) => ({
    packages,
    confirmations,
    decisions: [],
  });

  it("returns none when item has no package", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const state = makeState([], []);
    const result = confirmation(item, state);
    assert.equal(result.state, "none");
  });

  it("returns pending when package exists but no confirmation", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { key: "value" } };
    const state = makeState([pkg], []);
    const result = confirmation(item, state);
    assert.equal(result.state, "pending");
    assert.equal(result.pkg, pkg);
  });

  it("returns valid when confirmed object equals current object", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { key: "value" } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { key: "value" } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "valid");
    assert.equal(result.pkg, pkg);
    assert.equal(result.c, conf);
  });

  it("returns valid regardless of key order", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { a: 1, b: 2 } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { b: 2, a: 1 } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "valid");
  });

  it("returns expired when confirmed object differs from current object", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { key: "new-value" } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { key: "old-value" } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "expired");
    assert.deepEqual(result.changed, ["key"]);
  });

  it("expired includes all changed keys", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { a: 1, b: 2, c: 3 } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { a: 1, b: 99, d: 4 } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "expired");
    assert.deepEqual(result.changed, ["b", "c", "d"]);
  });

  it("uses the latest confirmation by timestamp", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { version: 3 } };
    const oldConf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { version: 1 } };
    const newConf = { item: "it-1", at: "2026-01-02T00:00:00Z", object: { version: 3 } };
    const state = makeState([pkg], [oldConf, newConf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "valid");
  });

  it("stores a deep copy - nested changes are detected", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { nested: { value: 2 } } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { nested: { value: 1 } } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "expired");
    assert.deepEqual(result.changed, ["nested"]);
  });

  it("array changes are detected", () => {
    const item = { id: "it-1", package: "pkg-1" };
    const pkg = { id: "pkg-1", object: { items: [1, 2, 3] } };
    const conf = { item: "it-1", at: "2026-01-01T00:00:00Z", object: { items: [1, 2] } };
    const state = makeState([pkg], [conf]);
    const result = confirmation(item, state);
    assert.equal(result.state, "expired");
    assert.deepEqual(result.changed, ["items"]);
  });
});

describe("turn", () => {
  const makeState = (overrides = {}) => ({
    packages: [],
    confirmations: [],
    decisions: [],
    questions: [],
    ...overrides,
  });

  it("returns resolved for done items", () => {
    const item = { id: "it-1", kind: "task", status: "done" };
    assert.equal(turn(item, makeState()), "resolved");
  });

  it("returns you for tasks needing you", () => {
    const item = { id: "it-1", kind: "task", status: "todo", needs: "you" };
    assert.equal(turn(item, makeState()), "you");
  });

  it("returns waiting for tasks needing agent", () => {
    const item = { id: "it-1", kind: "task", status: "todo", needs: "agent" };
    assert.equal(turn(item, makeState()), "waiting");
  });

  describe("confirm items", () => {
    it("returns waiting when no package", () => {
      const item = { id: "it-1", kind: "confirm", status: "todo", package: "pkg-1" };
      const state = makeState({ packages: [] });
      assert.equal(turn(item, state), "waiting");
    });

    it("returns you when pending confirmation", () => {
      const item = { id: "it-1", kind: "confirm", status: "todo", package: "pkg-1" };
      const state = makeState({ packages: [{ id: "pkg-1", object: {} }] });
      assert.equal(turn(item, state), "you");
    });

    it("returns resolved when valid confirmation", () => {
      const item = { id: "it-1", kind: "confirm", status: "todo", package: "pkg-1" };
      const state = makeState({
        packages: [{ id: "pkg-1", object: { key: "value" } }],
        confirmations: [{ item: "it-1", at: "2026-01-01T00:00:00Z", object: { key: "value" } }],
      });
      assert.equal(turn(item, state), "resolved");
    });

    it("returns you when confirmation expired", () => {
      const item = { id: "it-1", kind: "confirm", status: "todo", package: "pkg-1" };
      const state = makeState({
        packages: [{ id: "pkg-1", object: { key: "new" } }],
        confirmations: [{ item: "it-1", at: "2026-01-01T00:00:00Z", object: { key: "old" } }],
      });
      assert.equal(turn(item, state), "you");
    });

    it("returns waiting when user said not_yet after package was prepared", () => {
      const item = { id: "it-1", kind: "confirm", status: "todo", package: "pkg-1" };
      const state = makeState({
        packages: [{ id: "pkg-1", object: {}, preparedAt: "2026-01-01T00:00:00Z" }],
        decisions: [{ item: "it-1", at: "2026-01-02T00:00:00Z", decision: "not_yet" }],
      });
      assert.equal(turn(item, state), "waiting");
    });
  });

  describe("decision items", () => {
    it("returns you for decision needing you without answer", () => {
      const item = { id: "it-1", kind: "decision", status: "todo", needs: "you", question: "q-1" };
      const state = makeState({ questions: [{ id: "q-1" }] });
      assert.equal(turn(item, state), "you");
    });

    it("returns resolved when question has answer", () => {
      const item = { id: "it-1", kind: "decision", status: "todo", needs: "you", question: "q-1" };
      const state = makeState({ questions: [{ id: "q-1", answer: { choice: "A" } }] });
      assert.equal(turn(item, state), "resolved");
    });

    it("returns waiting for decision needing agent", () => {
      const item = { id: "it-1", kind: "decision", status: "todo", needs: "agent", question: "q-1" };
      const state = makeState({ questions: [{ id: "q-1" }] });
      assert.equal(turn(item, state), "waiting");
    });
  });
});

describe("date helpers", () => {
  it("parseDay parses YYYY-MM-DD", () => {
    const d = parseDay("2026-12-09");
    assert.equal(d.getUTCFullYear(), 2026);
    assert.equal(d.getUTCMonth(), 11);
    assert.equal(d.getUTCDate(), 9);
  });

  it("isoDay formats to YYYY-MM-DD", () => {
    const d = new Date(Date.UTC(2026, 11, 9));
    assert.equal(isoDay(d), "2026-12-09");
  });

  it("addDays adds days correctly", () => {
    const d = parseDay("2026-12-09");
    const result = addDays(d, 5);
    assert.equal(isoDay(result), "2026-12-14");
  });

  it("daysBetween calculates difference", () => {
    const a = parseDay("2026-12-01");
    const b = parseDay("2026-12-09");
    assert.equal(daysBetween(a, b), 8);
    assert.equal(daysBetween(b, a), -8);
  });
});

describe("sprintRange", () => {
  it("calculates range for week-based sprint", () => {
    const sprint = { start: "2026-12-01", length: 2 };
    const r = sprintRange(sprint);
    assert.equal(isoDay(r.start), "2026-12-01");
    assert.equal(isoDay(r.end), "2026-12-14");
    assert.equal(r.days, 14);
    assert.equal(r.weeks.length, 2);
  });

  it("calculates range for month sprint", () => {
    const sprint = { start: "2026-12-01", length: "month" };
    const r = sprintRange(sprint);
    assert.equal(isoDay(r.start), "2026-12-01");
    assert.equal(isoDay(r.end), "2026-12-31");
    assert.equal(r.days, 31);
  });
});

describe("sprintPhase", () => {
  const sprint = { start: "2026-12-01", length: 2 };

  it("returns upcoming before start", () => {
    const today = parseDay("2026-11-30");
    assert.equal(sprintPhase(sprint, today), "upcoming");
  });

  it("returns current during sprint", () => {
    const today = parseDay("2026-12-07");
    assert.equal(sprintPhase(sprint, today), "current");
  });

  it("returns closed after end", () => {
    const today = parseDay("2026-12-20");
    assert.equal(sprintPhase(sprint, today), "closed");
  });
});

describe("validateSprint", () => {
  it("returns errors for missing sprint", () => {
    assert.deepEqual(validateSprint(null), ["Sprint is missing."]);
    assert.deepEqual(validateSprint(undefined), ["Sprint is missing."]);
  });

  it("validates required name", () => {
    const errors = validateSprint({ name: "", start: "2026-12-01", length: 2 });
    assert.ok(errors.some((e) => e.includes("Name")));
  });

  it("validates name length", () => {
    const errors = validateSprint({ name: "x".repeat(61), start: "2026-12-01", length: 2 });
    assert.ok(errors.some((e) => e.includes("60 characters")));
  });

  it("validates length range", () => {
    const errors = validateSprint({ name: "Sprint", start: "2026-12-01", length: 10 });
    assert.ok(errors.some((e) => e.includes("1–8 weeks")));
  });

  it("accepts month as length", () => {
    const errors = validateSprint({ name: "Sprint", start: "2026-12-01", length: "month" });
    assert.equal(errors.length, 0);
  });

  it("validates start date format", () => {
    const errors = validateSprint({ name: "Sprint", start: "12/01/2026", length: 2 });
    assert.ok(errors.some((e) => e.includes("YYYY-MM-DD")));
  });

  it("returns no errors for valid sprint", () => {
    const errors = validateSprint({ name: "Sprint", start: "2026-12-01", length: 2 });
    assert.equal(errors.length, 0);
  });
});

describe("safeUrl", () => {
  const hasLocation = typeof globalThis.location !== "undefined";

  if (!hasLocation) {
    globalThis.location = { href: "http://localhost:8000/" };
  }

  it("accepts https URLs", () => {
    assert.equal(safeUrl("https://example.com/page"), "https://example.com/page");
  });

  it("accepts http URLs", () => {
    assert.equal(safeUrl("http://example.com/page"), "http://example.com/page");
  });

  it("rejects javascript URLs", () => {
    assert.equal(safeUrl("javascript:alert(1)"), null);
  });

  it("rejects data URLs", () => {
    assert.equal(safeUrl("data:text/html,<script>alert(1)</script>"), null);
  });

  it("handles relative URLs (resolved against base)", () => {
    const result = safeUrl("not a url");
    assert.ok(result?.startsWith("http://localhost:8000/"));
  });

  it("resolves relative URLs against base", () => {
    const result = safeUrl("/page");
    assert.equal(result, "http://localhost:8000/page");
  });

  it("rejects data and svg urls unless a raster image is opted in", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const svg = "data:image/svg+xml;base64,PHN2Zy8+";
    assert.equal(safeUrl(png), null);
    assert.equal(safeUrl("data:text/html,<script>alert(1)</script>", { allowDataImage: true }), null);
    assert.equal(safeUrl(svg, { allowDataImage: true }), null);
    assert.equal(safeUrl(png, { allowDataImage: true }), png);
    assert.equal(safeUrl("data:image/jpeg;base64,abc", { allowDataImage: true }), "data:image/jpeg;base64,abc");
    assert.equal(safeUrl("data:image/jpg;base64,abc", { allowDataImage: true }), "data:image/jpg;base64,abc");
    assert.equal(safeUrl("data:image/gif;base64,abc", { allowDataImage: true }), "data:image/gif;base64,abc");
    assert.equal(safeUrl("data:image/webp;base64,abc", { allowDataImage: true }), "data:image/webp;base64,abc");
    assert.equal(isPreviewDataImage("data:image/svg+xml,<svg>"), false);
    assert.equal(safeUrl("javascript:alert(1)", { allowDataImage: true }), null);
  });
});

describe("attachment previews", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";

  it("previews raster images only", () => {
    assert.equal(attachmentPreviewUrl(png, "image/png"), png);
    assert.equal(attachmentPreviewUrl("https://example.org/shot.png", "image/png"), "https://example.org/shot.png");
    assert.equal(attachmentPreviewUrl("https://example.org/shot.webp", ""), "https://example.org/shot.webp");
    assert.equal(attachmentPreviewUrl("https://example.org/files/plan.pdf", "application/pdf"), null);
    assert.equal(attachmentPreviewUrl("https://example.org/icon.svg", "image/svg+xml"), null);
    assert.equal(attachmentPreviewUrl("data:image/svg+xml;base64,PHN2Zy8+", "image/svg+xml"), null);
    assert.equal(attachmentPreviewUrl("javascript:alert(1)", "image/png"), null);
  });

  it("names a link from its path", () => {
    assert.equal(linkAttachmentName("https://example.org/files/my%20plan.pdf"), "my plan.pdf");
    assert.equal(linkAttachmentName("https://example.org/"), "link");
    assert.equal(formatByteCount(400 * 1024), "400 KB");
    assert.equal(formatByteCount(400 * 1024 + 1), "401 KB");
  });
});

describe("safeColor", () => {
  it("keeps #rgb, #rrggbb, and #rrggbbaa", () => {
    assert.equal(safeColor("#abc"), "#abc");
    assert.equal(safeColor("#AbC"), "#AbC");
    assert.equal(safeColor("  #2231dd  "), "#2231dd");
    assert.equal(safeColor("#2231dd80"), "#2231dd80");
  });

  it("maps known token names and rejects everything else", () => {
    assert.equal(safeColor("ink"), "var(--ink)");
    assert.equal(safeColor("INK"), "var(--ink)");
    assert.equal(safeColor("red"), "var(--red)");
    assert.equal(safeColor("url(https://evil.example/pixel)"), "var(--faint)");
    assert.equal(safeColor("expression(alert(1))"), "var(--faint)");
    assert.equal(safeColor("#gg0000"), "var(--faint)");
    assert.equal(safeColor("#abcd"), "var(--faint)");
    assert.equal(safeColor("rgb(1,2,3)"), "var(--faint)");
    assert.equal(safeColor(""), "var(--faint)");
    assert.equal(safeColor(null), "var(--faint)");
  });
});

describe("title cap", () => {
  it("warns past 140 characters and still returns the full title for render", () => {
    const title = "A".repeat(TITLE_MAX + 1);
    assert.equal(titleWarning("Short title"), "");
    assert.match(titleWarning(title), /still renders/);
    const data = previewDataset({ title, summary: "One line" });
    assert.equal(data.previewTitle, title);
    assert.equal(data.previewBody, "One line");
    assert.match(data.previewWarn, /141/);
  });

  it("excerpts the summary or the lede and leaves a short one whole", () => {
    assert.equal(excerpt("  hello   world  "), "hello world");
    const long = "word ".repeat(80);
    assert.equal(excerpt(long).endsWith("…"), true);
    assert.ok(excerpt(long).length <= 280);
    const fromLede = previewDataset({ title: "Ask", lede: "The body of the ask." });
    assert.equal(fromLede.previewBody, "The body of the ask.");
    assert.equal(fromLede.previewWarn, undefined);
  });
});

describe("explicitUrl", () => {
  it("keeps only written-out http(s) URLs", async () => {
    const { explicitUrl } = await import("../src/model.js");
    assert.equal(explicitUrl("https://example.com/a"), "https://example.com/a");
    assert.equal(explicitUrl(undefined), null);
    assert.equal(explicitUrl(""), null);
    assert.equal(explicitUrl("Standup, 8 Dec"), null);
    assert.equal(explicitUrl("/relative"), null);
    assert.equal(explicitUrl("javascript:alert(1)"), null);
  });
});

describe("stepsByWho", () => {
  it("keeps steps without who as the person's and splits agent steps out", () => {
    const item = { steps: [{ label: "a", state: "now" }, { label: "b", state: "todo", who: "you" }, { label: "c", state: "todo", who: "agent" }] };
    const { yours, agent } = stepsByWho(item);
    assert.deepEqual(yours.map((s) => s.label), ["a", "b"]);
    assert.deepEqual(agent.map((s) => s.label), ["c"]);
  });
  it("handles no steps and an unknown who", () => {
    assert.deepEqual(stepsByWho({}), { yours: [], agent: [] });
    assert.equal(stepsByWho({ steps: [{ label: "x", state: "todo", who: "other" }] }).yours.length, 1);
  });
});

describe("actionType", () => {
  const base = { project: { operator: "me" }, people: [], questions: [], packages: [], confirmations: [], decisions: [], items: [] };
  const state = {
    ...base,
    questions: [{ id: "q1", options: [{ id: "a" }, { id: "b" }] }, { id: "q2", answer: "a", options: [] }],
    packages: [{ id: "p1", object: { v: 1 }, preparedAt: "2026-01-01T00:00:00Z" }],
  };
  const decision = (extra = {}) => ({ id: "D1", kind: "decision", question: "q1", status: "todo", ...extra });
  const confirm = (extra = {}) => ({ id: "C1", kind: "confirm", package: "p1", status: "todo", ...extra });

  it("is answer for an unanswered decision", () => {
    assert.equal(actionType(decision(), state), "answer");
  });
  it("is null for an answered decision, a done item, and a decision waiting on the agent", () => {
    assert.equal(actionType(decision({ question: "q2" }), state), null);
    assert.equal(actionType(decision({ status: "done" }), state), null);
    assert.equal(actionType(decision({ needs: "agent" }), state), null);
  });
  it("is confirm for a pending package and null once confirmed or without a package", () => {
    assert.equal(actionType(confirm(), state), "confirm");
    assert.equal(actionType(confirm({ package: "missing" }), state), null);
    const confirmed = { ...state, confirmations: [{ item: "C1", at: "2026-01-02T00:00:00Z", object: { v: 1 } }] };
    assert.equal(actionType(confirm(), confirmed), null);
  });
  it("is confirm again when the confirmed object changed", () => {
    const stale = { ...state, confirmations: [{ item: "C1", at: "2026-01-02T00:00:00Z", object: { v: 0 } }] };
    assert.equal(actionType(confirm(), stale), "confirm");
  });
  it("is do for a task that needs the operator, null otherwise", () => {
    assert.equal(actionType({ id: "T1", kind: "task", needs: "you", status: "todo" }, state), "do");
    assert.equal(actionType({ id: "T2", kind: "task", status: "todo" }, state), null);
    assert.equal(actionType(null, state), null);
  });
  it("counts each type", () => {
    const items = [decision(), confirm(), { id: "T1", kind: "task", needs: "you", status: "todo" }, decision({ id: "D2", question: "q2" })];
    assert.deepEqual(actionCounts(items, state), { answer: 1, confirm: 1, do: 1, total: 3 });
  });
});

it("densityOf: compact unless the project or the viewer asks for full", async () => {
  const { densityOf } = await import("../src/model.js");
  assert.equal(densityOf({}), "compact");
  assert.equal(densityOf(undefined), "compact");
  assert.equal(densityOf({ density: "full" }), "full");
  assert.equal(densityOf({ density: "bogus" }), "compact");
  assert.equal(densityOf({ density: "full" }, "compact"), "compact");
  assert.equal(densityOf({ density: "compact" }, "full"), "full");
  assert.equal(densityOf({ density: "full" }, "nope"), "full");
});

it("a hold applies only to this exact task and ask, and never completes it", () => {
  const task = { id: "one", kind: "task", needs: "you", status: "blocked", confirm: { pkg: "pkg", object: "Text" }, askedAt: "2026-12-27T14:00:00Z" };
  for (const decision of ["not_yet", "request_changes"]) {
    const state = { decisions: [{ item: "one", decision, at: "2026-12-27T15:00:00Z" }] };
    assert.equal(turn(task, state), "waiting");
    assert.equal(actionType(task, state), null);
    assert.equal(actionType({ ...task, id: "two" }, state), "confirm");
    assert.equal(actionType({ ...task, askedAt: "2026-12-27T16:00:00Z" }, state), "confirm");
  }
});
