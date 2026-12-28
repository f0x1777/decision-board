import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { resolveState, emptyOverlay } from "../src/store.js";

describe("emptyOverlay", () => {
  it("returns an overlay with version and empty arrays", () => {
    const overlay = emptyOverlay();
    assert.equal(overlay.v, 1);
    assert.deepEqual(overlay.confirmations, []);
    assert.deepEqual(overlay.decisions, []);
    assert.deepEqual(overlay.answers, []);
    assert.deepEqual(overlay.notes, []);
    assert.deepEqual(overlay.attachments, []);
    assert.deepEqual(overlay.statuses, []);
    assert.deepEqual(overlay.sprints, []);
  });
});

describe("resolveState", () => {
  const minimalBoard = {
    version: 1,
    project: { id: "test", name: "Test", operator: "you" },
    currentSprint: "s-1",
    sprints: [{ id: "s-1", name: "Sprint 1", start: "2026-01-01", length: 2 }],
    lanes: [],
    people: [],
    items: [],
  };

  it("returns a clone of the board with defaults for missing arrays", () => {
    const board = { ...minimalBoard };
    const state = resolveState(board, null);

    assert.ok(Array.isArray(state.items));
    assert.ok(Array.isArray(state.packages));
    assert.ok(Array.isArray(state.questions));
    assert.ok(Array.isArray(state.confirmations));
    assert.ok(Array.isArray(state.decisions));
    assert.ok(Array.isArray(state.activity));
    assert.ok(Array.isArray(state.sprints));
  });

  it("does not mutate the original board", () => {
    const board = { ...minimalBoard, items: [{ id: "it-1", status: "todo" }] };
    const overlay = {
      ...emptyOverlay(),
      statuses: [{ id: "s-1", item: "it-1", at: "2026-01-01T00:00:00Z", status: "done" }],
    };
    const originalStatus = board.items[0].status;
    resolveState(board, overlay);
    assert.equal(board.items[0].status, originalStatus);
  });

  describe("status changes", () => {
    it("applies status changes from overlay", () => {
      const board = {
        ...minimalBoard,
        items: [{ id: "it-1", status: "todo" }],
      };
      const overlay = {
        ...emptyOverlay(),
        statuses: [{ id: "s-1", item: "it-1", at: "2026-01-01T00:00:00Z", status: "done" }],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.items[0].status, "done");
    });

    it("adds activity entry for status change", () => {
      const board = {
        ...minimalBoard,
        items: [{ id: "it-1", status: "todo" }],
      };
      const overlay = {
        ...emptyOverlay(),
        statuses: [{ id: "s-1", item: "it-1", at: "2026-01-01T00:00:00Z", status: "in_progress" }],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "s-1");
      assert.ok(entry);
      assert.equal(entry.item, "it-1");
      assert.ok(entry.text.includes("In progress"));
      assert.equal(entry.human, true);
    });

    it("ignores status changes for unknown items", () => {
      const board = { ...minimalBoard, items: [] };
      const overlay = {
        ...emptyOverlay(),
        statuses: [{ id: "s-1", item: "unknown", at: "2026-01-01T00:00:00Z", status: "done" }],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.activity.length, 0);
    });
  });

  describe("confirmations", () => {
    it("adds confirmations from overlay to state", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        confirmations: [
          { id: "c-1", item: "it-1", at: "2026-01-01T00:00:00Z", object: { key: "value" } },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.confirmations.length, 1);
      assert.deepEqual(state.confirmations[0].object, { key: "value" });
      assert.equal(state.confirmations[0].by, "you");
    });

    it("stores a deep copy of the object", () => {
      const originalObject = { nested: { value: 1 } };
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        confirmations: [
          { id: "c-1", item: "it-1", at: "2026-01-01T00:00:00Z", object: originalObject },
        ],
      };
      const state = resolveState(board, overlay);
      assert.notEqual(state.confirmations[0].object, originalObject);
      assert.deepEqual(state.confirmations[0].object, originalObject);
      originalObject.nested.value = 2;
      assert.equal(state.confirmations[0].object.nested.value, 1);
    });

    it("adds activity entry for confirmation", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        confirmations: [
          { id: "c-1", item: "it-1", at: "2026-01-01T00:00:00Z", object: {} },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "c-1");
      assert.ok(entry);
      assert.ok(entry.text.includes("confirmed"));
      assert.equal(entry.human, true);
    });
  });

  describe("decisions", () => {
    it("adds decisions from overlay to state", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        decisions: [
          { id: "d-1", item: "it-1", at: "2026-01-01T00:00:00Z", decision: "not_yet", note: "Wait" },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.decisions.length, 1);
      assert.equal(state.decisions[0].decision, "not_yet");
      assert.equal(state.decisions[0].note, "Wait");
    });

    it("adds activity entry for decision", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        decisions: [
          { id: "d-1", item: "it-1", at: "2026-01-01T00:00:00Z", decision: "approve", note: "" },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "d-1");
      assert.ok(entry);
      assert.ok(entry.text.includes("decided"));
    });

    it("includes note in activity when present", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        decisions: [
          { id: "d-1", item: "it-1", at: "2026-01-01T00:00:00Z", decision: "approve", note: "Looks good" },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "d-1");
      assert.ok(entry.text.includes("Looks good"));
    });
  });

  describe("answers", () => {
    it("adds answers to questions", () => {
      const board = {
        ...minimalBoard,
        questions: [{ id: "q-1", item: "it-1", options: [{ id: "A" }, { id: "B" }] }],
      };
      const overlay = {
        ...emptyOverlay(),
        answers: [
          { id: "a-1", question: "q-1", at: "2026-01-01T00:00:00Z", choice: "A", text: "My reason" },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.questions[0].answer.choice, "A");
      assert.equal(state.questions[0].answer.text, "My reason");
      assert.equal(state.questions[0].answer.by, "you");
    });

    it("ignores answers for unknown questions", () => {
      const board = { ...minimalBoard, questions: [] };
      const overlay = {
        ...emptyOverlay(),
        answers: [
          { id: "a-1", question: "unknown", at: "2026-01-01T00:00:00Z", choice: "A", text: "" },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.activity.length, 0);
    });

    it("adds activity entry for answer", () => {
      const board = {
        ...minimalBoard,
        questions: [{ id: "q-1", item: "it-1", options: [{ id: "A", label: "Option A" }] }],
      };
      const overlay = {
        ...emptyOverlay(),
        answers: [
          { id: "a-1", question: "q-1", at: "2026-01-01T00:00:00Z", choice: "A", text: "" },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "a-1");
      assert.ok(entry);
      assert.ok(entry.text.includes("answered"));
      assert.ok(entry.text.includes("Option A"));
    });
  });

  describe("notes", () => {
    it("adds notes to activity", () => {
      const board = { ...minimalBoard };
      const overlay = {
        ...emptyOverlay(),
        notes: [
          { id: "n-1", item: "it-1", at: "2026-01-01T00:00:00Z", text: "My note" },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "n-1");
      assert.ok(entry);
      assert.equal(entry.text, "My note");
      assert.equal(entry.kind, "note");
      assert.equal(entry.human, true);
    });
  });

  describe("sprint edits", () => {
    it("updates sprint settings from overlay", () => {
      const board = {
        ...minimalBoard,
        sprints: [{ id: "s-1", name: "Original", start: "2026-01-01", length: 2 }],
      };
      const overlay = {
        ...emptyOverlay(),
        sprints: [
          { id: "sp-1", at: "2026-01-01T00:00:00Z", sprint: { id: "s-1", name: "Updated", start: "2026-01-01", length: 3 } },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.sprints[0].name, "Updated");
      assert.equal(state.sprints[0].length, 3);
    });

    it("adds activity entry for sprint update", () => {
      const board = {
        ...minimalBoard,
        sprints: [{ id: "s-1", name: "Sprint", start: "2026-01-01", length: 2 }],
      };
      const overlay = {
        ...emptyOverlay(),
        sprints: [
          { id: "sp-1", at: "2026-01-01T00:00:00Z", sprint: { id: "s-1", name: "Sprint", start: "2026-01-01", length: 2 } },
        ],
      };
      const state = resolveState(board, overlay);
      const entry = state.activity.find((a) => a.id === "sp-1");
      assert.ok(entry);
      assert.ok(entry.text.includes("updated settings"));
      assert.equal(entry.human, true);
    });
  });

  describe("activity sorting", () => {
    it("sorts activity by timestamp descending (newest first)", () => {
      const board = {
        ...minimalBoard,
        activity: [
          { id: "orig-1", at: "2026-01-02T00:00:00Z", actor: "agent", text: "Agent action" },
        ],
      };
      const overlay = {
        ...emptyOverlay(),
        notes: [
          { id: "n-1", item: "it-1", at: "2026-01-01T00:00:00Z", text: "Earlier note" },
          { id: "n-2", item: "it-1", at: "2026-01-03T00:00:00Z", text: "Later note" },
        ],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.activity[0].id, "n-2");
      assert.equal(state.activity[1].id, "orig-1");
      assert.equal(state.activity[2].id, "n-1");
    });
  });

  describe("operator handling", () => {
    it("uses project operator for human actions", () => {
      const board = {
        ...minimalBoard,
        project: { id: "test", name: "Test", operator: "alice" },
      };
      const overlay = {
        ...emptyOverlay(),
        notes: [{ id: "n-1", item: "it-1", at: "2026-01-01T00:00:00Z", text: "Note" }],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.activity[0].actor, "alice");
    });

    it("defaults operator to you when not specified", () => {
      const board = {
        ...minimalBoard,
        project: { id: "test", name: "Test" },
      };
      const overlay = {
        ...emptyOverlay(),
        notes: [{ id: "n-1", item: "it-1", at: "2026-01-01T00:00:00Z", text: "Note" }],
      };
      const state = resolveState(board, overlay);
      assert.equal(state.activity[0].actor, "you");
    });
  });

  it("keeps human attachments off the board item and skips a revoked one", () => {
    const board = {
      ...minimalBoard,
      items: [{ id: "it-1", status: "todo", attachments: [{ name: "plan.pdf", url: "https://example.org/plan.pdf" }] }],
    };
    const overlay = {
      ...emptyOverlay(),
      attachments: [
        { id: "f-1", item: "it-1", at: "2026-01-02T00:00:00Z", name: "shot.png", type: "image/png", size: 10, url: "data:image/png;base64,abc" },
        { id: "f-2", item: "it-1", at: "2026-01-03T00:00:00Z", name: "gone.txt", url: "https://example.org/gone.txt" },
      ],
      revocations: [{ id: "r-1", target: "f-2", item: "it-1", at: "2026-01-04T00:00:00Z", label: "attachment" }],
    };
    const state = resolveState(board, overlay);
    assert.equal(state.overlayAttachments.length, 1);
    assert.equal(state.overlayAttachments[0].id, "f-1");
    assert.equal(state.items[0].attachments.length, 1);
    assert.equal(state.items[0].attachments[0].name, "plan.pdf");
    assert.equal(board.items[0].attachments.length, 1);
    assert.equal(state.activity.some((entry) => entry.text === "attached shot.png"), true);
    assert.equal(state.activity.some((entry) => entry.text === "attached gone.txt"), false);
  });
});

describe("operator questions on legacy task cards", () => {
  it("renders the linked decision without mutating the source or replacing protected tasks", () => {
    const task = { id: "one", status: "blocked", kind: "task", needs: "you", question: "q1" };
    const board = {
      items: [task, { ...task, id: "two", question: "q2", confirm: { pkg: "x", object: "Review" } },
        { ...task, id: "three", question: "q4" }, { ...task, id: "four", question: "q4", needs: "agent" }],
      questions: ["one", "two", "three", "four"].map((item, i) => ({ item, id: "q" + (i + 1), options: [{ id: "A" }, { id: "B" }] })),
    };
    assert.deepEqual(resolveState(board).items.map((i) => i.kind), ["decision", "task", "task", "task"]);
    assert.equal(task.kind, "task");
  });
});
