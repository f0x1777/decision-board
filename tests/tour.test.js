import assert from "node:assert/strict";
import test from "node:test";
import { checklistItems, clearOnboarded, formatTitle, isOnboarded, readChecklist, setOnboarded, setSoundEnabled, soundEnabled, writeChecklist } from "../src/prefs.js";
import { playSound } from "../src/sound.js";
import { TOUR_STEPS, nextIndex } from "../src/tour.js";

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

test("a thrown storage still remembers the tour for this session", () => {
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
  clearOnboarded();
  assert.equal(isOnboarded(), false);
  setOnboarded();
  assert.equal(isOnboarded(), true);
  assert.equal(isOnboarded(), true);
});

test("onboarded flag round-trips when storage works", () => {
  globalThis.localStorage = memoryStorage();
  clearOnboarded();
  assert.equal(isOnboarded(), false);
  setOnboarded();
  assert.equal(localStorage.getItem("decision-board:onboarded"), "1");
  clearOnboarded();
  assert.equal(localStorage.getItem("decision-board:onboarded"), null);
  assert.equal(isOnboarded(), false);
});

test("title prefix counts only a positive needs-you total", () => {
  assert.equal(formatTitle(0, "Inbox", "Quarry"), "Inbox · Quarry");
  assert.equal(formatTitle(3, "Inbox", "Quarry"), "(3) Inbox · Quarry");
});

test("checklist counts overlay decisions and notes, not board history", () => {
  const state = {
    activity: [
      { text: "confirmed PLT-12", human: true },
      { kind: "note", text: "noted", human: true },
      { text: "confirmed PLT-1" },
    ],
  };
  const items = checklistItems(state, { inbox: true, sent: false });
  assert.deepEqual(
    items.map((item) => [item.id, item.done]),
    [
      ["inbox", true],
      ["decide", true],
      ["note", true],
      ["send", false],
    ],
  );
  const fresh = checklistItems({ activity: [] }, { inbox: false, sent: false });
  assert.equal(fresh.every((item) => item.done === false), true);
});

test("checklist dismissal stays in storage", () => {
  globalThis.localStorage = memoryStorage();
  writeChecklist({ dismissed: false, inbox: false, sent: false });
  writeChecklist({ dismissed: true, inbox: true });
  assert.deepEqual(readChecklist(), { dismissed: true, inbox: true, sent: false });
});

test("feedback sounds stay off until turned on", () => {
  globalThis.localStorage = memoryStorage();
  setSoundEnabled(false);
  assert.equal(soundEnabled(), false);
  assert.doesNotThrow(() => playSound("confirm"));
  setSoundEnabled(true);
  assert.equal(localStorage.getItem("decision-board:sound"), "on");
  assert.equal(soundEnabled(), true);
});

test("tour steps and nextIndex", () => {
  assert.deepEqual(TOUR_STEPS.map((step) => step.id), [
    "welcome",
    "views",
    "search",
    "list",
    "detail",
    "confirm",
    "attachments",
    "send",
    "analytics",
    "settings",
    "done",
  ]);
  assert.equal(nextIndex(TOUR_STEPS, 0, -1), 0);
  assert.equal(nextIndex(TOUR_STEPS, 0, 1), 1);
  assert.equal(nextIndex(TOUR_STEPS, TOUR_STEPS.length - 1, 1), TOUR_STEPS.length);
});
