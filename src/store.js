// Storage adapters for the decision board.
//
// The board separates two kinds of data:
//
//   1. The board JSON (data/sample.json or your own file). Agents own it:
//      they write items, packages, questions, links and activity.
//   2. The human overlay: confirmations, decisions, answers, notes, status
//      changes and sprint edits made in the UI.
//
// An adapter loads (1), keeps (2), and merges them into one resolved state.
// Keeping the overlay separate means an agent can rewrite the board JSON at
// any time without erasing what the human decided, and a confirmation can be
// checked against the object as it is *now*.
//
// Adapter interface (all methods return promises):
//
//   load()                              -> state
//   subscribe(fn)                       -> unsubscribe()   fn(state) on every change
//   confirm(itemId, object)             -> state   stores a deep copy of `object`
//   decide(itemId, decision, note)      -> state   e.g. "not_yet", "approve", "decline"
//   answer(questionId, choice, text)    -> state
//   addNote(itemId, text)               -> state
//   setStatus(itemId, status)           -> state
//   saveSprint(sprint)                  -> state
//   revoke(eventId, itemId, label)      -> state   appends a revocation; never deletes history
//   reset()                             -> state   optional: drop the overlay
//
// See docs/adapters.md for an example adapter backed by a shared database.

import { canonical, jsonEqual, STATUSES, validateSprint } from "./model.js";

const OVERLAY_VERSION = 1;

export function emptyOverlay() {
  return {
    v: OVERLAY_VERSION,
    confirmations: [],
    decisions: [],
    answers: [],
    notes: [],
    statuses: [],
    sprints: [],
    revocations: [],
  };
}

function clone(value) {
  // JSON round-trip on purpose: the board only stores JSON, and this drops
  // anything that would not survive storage (functions, undefined, Dates).
  return JSON.parse(JSON.stringify(value));
}

function nowIso() {
  return new Date().toISOString();
}

let seq = 0;
function eventId(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

/**
 * Merge the agent-owned board JSON with the human overlay.
 * Pure: never mutates its inputs.
 */
export function resolveState(board, overlay) {
  const state = clone(board);
  const ov = overlay || emptyOverlay();
  const operator = state.project?.operator || "you";

  state.items ||= [];
  state.packages ||= [];
  state.questions ||= [];
  state.confirmations ||= [];
  state.decisions ||= [];
  state.activity ||= [];
  state.sprints ||= [];

  const items = new Map(state.items.map((it) => [it.id, it]));
  const questions = new Map(state.questions.map((q) => [q.id, q]));
  const derived = [];

  const revokedIds = new Set((ov.revocations || []).map((r) => r.target));

  for (const s of ov.sprints) {
    const i = state.sprints.findIndex((x) => x.id === s.sprint.id);
    if (i >= 0) state.sprints[i] = { ...state.sprints[i], ...clone(s.sprint) };
    derived.push({ id: s.id, at: s.at, actor: operator, item: null, text: `updated settings for ${s.sprint.name}`, human: true });
  }

  for (const st of ov.statuses) {
    if (revokedIds.has(st.id)) continue;
    const it = items.get(st.item);
    if (!it) continue;
    it.status = st.status;
    derived.push({ id: st.id, at: st.at, actor: operator, item: st.item, text: `moved to ${STATUSES[st.status] || st.status}`, human: true });
  }

  for (const c of ov.confirmations) {
    if (revokedIds.has(c.id)) continue;
    state.confirmations.push({ item: c.item, by: operator, at: c.at, object: clone(c.object) });
    derived.push({ id: c.id, at: c.at, actor: operator, item: c.item, text: "confirmed the exact object as is", human: true });
  }

  for (const d of ov.decisions) {
    if (revokedIds.has(d.id)) continue;
    state.decisions.push({ item: d.item, by: operator, at: d.at, decision: d.decision, note: d.note || "" });
    const label = d.decision === "not_yet" ? "said not yet" : `decided: ${d.decision}`;
    derived.push({ id: d.id, at: d.at, actor: operator, item: d.item, text: d.note ? `${label} — ${d.note}` : label, human: true });
  }

  for (const a of ov.answers) {
    if (revokedIds.has(a.id)) continue;
    const q = questions.get(a.question);
    if (!q) continue;
    q.answer = { choice: a.choice, text: a.text || "", at: a.at, by: operator };
    const opt = (q.options || []).find((o) => o.id === a.choice);
    const label = opt ? `${a.choice} · ${opt.label}` : a.choice;
    derived.push({ id: a.id, at: a.at, actor: operator, item: q.item, text: `answered ${label}`, human: true });
  }

  for (const n of ov.notes) {
    if (revokedIds.has(n.id)) continue;
    derived.push({ id: n.id, at: n.at, actor: operator, item: n.item, text: n.text, kind: "note", human: true });
  }

  for (const r of ov.revocations || []) {
    derived.push({ id: r.id, at: r.at, actor: operator, item: r.item, text: `undid: ${r.label || r.target}`, human: true });
  }

  state.activity = [...state.activity, ...derived].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return state;
}

/**
 * Default adapter: fetches the board JSON and keeps the overlay in
 * localStorage. Works offline after the first load; nothing leaves the
 * browser.
 */
export function createLocalStore({ url = "data/sample.json", storageKey } = {}) {
  let board = null;
  let overlay = emptyOverlay();
  let state = null;
  let key = storageKey;
  let lastCommittedId = null;
  const listeners = new Set();

  function readOverlay() {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return emptyOverlay();
      const parsed = JSON.parse(raw);
      if (parsed?.v !== OVERLAY_VERSION) return emptyOverlay();
      return { ...emptyOverlay(), ...parsed };
    } catch {
      return emptyOverlay();
    }
  }

  function writeOverlay() {
    try {
      localStorage.setItem(key, JSON.stringify(overlay));
    } catch {
      // Private mode or storage full: the change still applies for this session.
    }
  }

  function emit() {
    state = resolveState(board, overlay);
    for (const fn of listeners) fn(state);
    return state;
  }

  function commit() {
    writeOverlay();
    return emit();
  }

  function requireItem(itemId) {
    const it = state.items.find((x) => x.id === itemId);
    if (!it) throw new Error(`Unknown item ${itemId}`);
    return it;
  }

  window.addEventListener("storage", (e) => {
    if (e.key === key && board) {
      overlay = readOverlay();
      emit();
    }
  });

  return {
    async load() {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
      board = await res.json();
      key ||= `decision-board:overlay:${board.project?.id || "default"}`;
      overlay = readOverlay();
      return emit();
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async confirm(itemId, object) {
      const it = requireItem(itemId);
      const pkg = state.packages.find((p) => p.id === it.package);
      if (!pkg) throw new Error(`${itemId} has no package to confirm`);
      if (!jsonEqual(object, pkg.object)) {
        throw new Error("The object changed since it was shown. Review it again.");
      }
      const id = eventId("c");
      overlay.confirmations.push({ id, item: itemId, at: nowIso(), object: JSON.parse(canonical(object)) });
      lastCommittedId = id;
      return commit();
    },

    async decide(itemId, decision, note = "") {
      requireItem(itemId);
      const id = eventId("d");
      overlay.decisions.push({ id, item: itemId, at: nowIso(), decision: String(decision), note: String(note).slice(0, 2000) });
      lastCommittedId = id;
      return commit();
    },

    async answer(questionId, choice, text = "") {
      const q = state.questions.find((x) => x.id === questionId);
      if (!q) throw new Error(`Unknown question ${questionId}`);
      if (!(q.options || []).some((o) => o.id === choice)) throw new Error(`Unknown option ${choice}`);
      const id = eventId("a");
      overlay.answers.push({ id, question: questionId, at: nowIso(), choice, text: String(text).slice(0, 2000) });
      lastCommittedId = id;
      return commit();
    },

    async addNote(itemId, text) {
      requireItem(itemId);
      const clean = String(text).trim().slice(0, 2000);
      if (!clean) return state;
      const id = eventId("n");
      overlay.notes.push({ id, item: itemId, at: nowIso(), text: clean });
      lastCommittedId = id;
      return commit();
    },

    async setStatus(itemId, status) {
      requireItem(itemId);
      if (!(status in STATUSES)) throw new Error(`Unknown status ${status}`);
      const id = eventId("s");
      overlay.statuses.push({ id, item: itemId, at: nowIso(), status });
      lastCommittedId = id;
      return commit();
    },

    async saveSprint(sprint) {
      const errors = validateSprint(sprint);
      if (errors.length) throw new Error(errors.join(" "));
      if (sprint.id !== state.currentSprint) throw new Error("Past sprints are read-only.");
      overlay.sprints.push({ id: eventId("p"), at: nowIso(), sprint: clone(sprint) });
      return commit();
    },

    async revoke(targetId, itemId, label) {
      overlay.revocations ||= [];
      overlay.revocations.push({ id: eventId("r"), target: targetId, item: itemId, label, at: nowIso() });
      return commit();
    },

    lastCommitted() {
      return lastCommittedId;
    },

    async reset() {
      overlay = emptyOverlay();
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
      return emit();
    },
  };
}
