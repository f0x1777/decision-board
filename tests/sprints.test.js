import assert from "node:assert/strict";
import test from "node:test";
import { nextSprintDraft, pendingRequests, rememberedView, requestRefusal, slugId, sprintChoices, sprintRole } from "../src/sprints.js";
import { buildExport, createLocalStore, emptyOverlay, parseOverlay, resolveState } from "../src/store.js";
import { readProjectViews, writeProjectView } from "../src/prefs.js";
import { SYNC_KINDS } from "../src/dbsync.js";

const AT = "2026-12-10T12:00:00.000Z";

function months(...ids) {
  return ids.map(([id, start, name]) => ({ id, name: name || id, start, length: "month" }));
}

function board(extra = {}) {
  return {
    version: 1,
    project: { id: "licitar", name: "Licitar", operator: "you", timezone: "UTC", asOf: AT },
    currentSprint: "s-2026-12",
    sprints: months(["s-2026-12", "2026-12-01", "Diciembre 2026"], ["s-2026-11", "2026-11-01", "Noviembre 2026"], ["s-2027-01", "2027-01-01", "Enero 2027"]),
    lanes: [{ id: "a", name: "A" }],
    items: [{ id: "A-1", title: "One", lane: "a", sprint: "s-2026-12", status: "todo" }],
    ...extra,
  };
}

test("a sprint's role comes from currentSprint, not from today's date", () => {
  const b = board();
  assert.equal(sprintRole(b.sprints[0], b), "current");
  assert.equal(sprintRole(b.sprints[1], b), "past");
  assert.equal(sprintRole(b.sprints[2], b), "planned");
  // A board whose current sprint is missing has no current: everything reads as past.
  assert.equal(sprintRole(b.sprints[0], { ...b, currentSprint: "gone" }), "past");
});

test("the header switcher lists the previous, current and next sprint in date order", () => {
  const b = board();
  const { shown, hidden } = sprintChoices(b, "s-2026-12");
  assert.deepEqual(shown.map((c) => [c.sprint.id, c.role]), [
    ["s-2026-11", "past"],
    ["s-2026-12", "current"],
    ["s-2027-01", "planned"],
  ]);
  assert.equal(hidden, 0);
});

test("older sprints collapse into a count, and the sprint in view always shows", () => {
  const b = board({
    sprints: months(
      ["s-2026-12", "2026-12-01"],
      ["s-2026-11", "2026-11-01"],
      ["s-2026-10", "2026-10-01"],
      ["s-2026-09", "2026-09-01"],
      ["s-2026-08", "2026-08-01"],
    ),
  });
  const plain = sprintChoices(b, "s-2026-12");
  assert.deepEqual(plain.shown.map((c) => c.sprint.id), ["s-2026-10", "s-2026-11", "s-2026-12"]);
  assert.equal(plain.hidden, 2);
  const old = sprintChoices(b, "s-2026-08");
  assert.deepEqual(old.shown.map((c) => c.sprint.id), ["s-2026-08", "s-2026-11", "s-2026-12"]);
  assert.equal(old.shown[0].viewed, true);
  assert.equal(old.hidden, 2);
});

test("the next month's draft starts the day after the last sprint and keeps its length", () => {
  const b = board({ sprints: months(["s-2026-12", "2026-12-01", "Diciembre 2026"]) });
  assert.deepEqual(nextSprintDraft(b, "es"), { id: "s-2027-01", name: "Enero 2027", start: "2027-01-01", length: "month" });
  assert.deepEqual(nextSprintDraft(b, "en"), { id: "s-2027-01", name: "January 2027", start: "2027-01-01", length: "month" });
  // With January already planned, the draft is February.
  assert.equal(nextSprintDraft(board(), "en").start, "2027-02-01");
  const weeks = { ...b, sprints: [{ id: "w1", name: "Week sprint", start: "2026-12-07", length: 2 }], currentSprint: "w1" };
  const draft = nextSprintDraft(weeks, "en");
  assert.equal(draft.start, "2026-12-21");
  assert.equal(draft.length, 2);
  assert.equal(draft.id, "sprint-2026-12-21");
  assert.ok(!weeks.sprints.some((s) => s.id === draft.id));
});

test("a sprint request must be a valid, new sprint; a project request needs a new id and a name", () => {
  const b = board();
  assert.equal(requestRefusal({ type: "sprint", sprint: { id: "s-2027-02", name: "Febrero 2027", start: "2027-02-01", length: "month" } }, b), null);
  assert.match(requestRefusal({ type: "sprint", sprint: { id: "s-2027-01", name: "Enero", start: "2027-01-01", length: "month" } }, b), /already/);
  assert.match(requestRefusal({ type: "sprint", sprint: { id: "x", name: "", start: "2027-01-01", length: "month" } }, b), /Name/);
  assert.match(requestRefusal({ type: "sprint", sprint: { id: "bad id", name: "N", start: "2027-03-01", length: "month" } }, b), /id/i);
  assert.equal(requestRefusal({ type: "project", project: { id: "salud", name: "Salud" } }, b, ["licitar"]), null);
  assert.match(requestRefusal({ type: "project", project: { id: "licitar", name: "Again" } }, b, ["licitar"]), /already/);
  assert.match(requestRefusal({ type: "project", project: { id: "ok", name: " " } }, b, []), /Name/);
  assert.match(requestRefusal({ type: "teleport" }, b), /Unknown/);
});

test("slug ids are lowercase, ascii and short", () => {
  assert.equal(slugId("Salud Pública 2027"), "salud-publica-2027");
  assert.equal(slugId("  "), "");
  assert.equal(slugId("x".repeat(100)).length, 64);
});

test("requests are exported and synced as their own kind, never applied to the board", async () => {
  assert.ok(SYNC_KINDS.includes("requests"));
  assert.deepEqual(parseOverlay(JSON.stringify({ v: 1 })).requests, []);
  const entry = { id: "q1", at: AT, type: "sprint", sprint: { id: "s-2027-02", name: "Febrero 2027", start: "2027-02-01", length: "month" } };
  const exp = buildExport({ ...emptyOverlay(), requests: [entry] }, { projectId: "licitar", exportedAt: AT });
  assert.deepEqual(exp.requests, [entry]);
  assert.notEqual(exp.requests[0], entry);

  const state = resolveState(board(), { ...emptyOverlay(), requests: [entry] });
  assert.equal(state.sprints.some((s) => s.id === "s-2027-02"), false);
  assert.equal(state.requests.length, 1);
  assert.match(state.activity[0].text, /requested the sprint Febrero 2027/);

  const revoked = resolveState(board(), { ...emptyOverlay(), requests: [entry], revocations: [{ id: "r1", target: "q1", at: AT }] });
  assert.equal(revoked.requests.length, 0);
});

test("a sprint request reads as added once the board carries that sprint", () => {
  const requests = [
    { id: "q1", at: AT, type: "sprint", sprint: { id: "s-2027-01", name: "Enero 2027" } },
    { id: "q2", at: AT, type: "sprint", sprint: { id: "s-2027-02", name: "Febrero 2027" } },
    { id: "q3", at: AT, type: "project", project: { id: "salud", name: "Salud" } },
  ];
  const out = pendingRequests({ ...board(), requests }, ["licitar", "salud"]);
  assert.deepEqual(out.map((r) => [r.id, r.done]), [["q1", true], ["q2", false], ["q3", true]]);
});

test("store.request records, exports and refuses through the same rules", async () => {
  const data = {};
  const local = { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), removeItem: (k) => delete data[k] };
  const store = createLocalStore({ board: board(), env: { storage: undefined, localStorage: local } });
  await store.load();
  await store.request({ type: "sprint", sprint: { id: "s-2027-02", name: "Febrero 2027", start: "2027-02-01", length: "month" }, text: "after January" });
  const exp = store.exportAnswers(AT);
  assert.equal(exp.requests.length, 1);
  assert.equal(exp.requests[0].type, "sprint");
  assert.equal(exp.requests[0].sprint.id, "s-2027-02");
  assert.equal(exp.requests[0].text, "after January");
  await assert.rejects(store.request({ type: "sprint", sprint: { id: "s-2026-11", name: "Again", start: "2026-11-01", length: "month" } }), /already/);
});

test("filters and the sprint in view are remembered per project and dropped when stale", () => {
  writeProjectView("licitar", { sprint: "s-2026-11", lane: "a", agent: null, rigor: null });
  writeProjectView("salud", { sprint: "s-x", lane: null, agent: "coord", rigor: null });
  const views = readProjectViews();
  assert.deepEqual(views.licitar, { sprint: "s-2026-11", lane: "a" });
  assert.deepEqual(views.salud, { sprint: "s-x", agent: "coord" });
  assert.deepEqual(rememberedView(views.licitar, board()), { sprint: "s-2026-11", lane: "a", agent: null, rigor: null });
  // A sprint or lane the board no longer has is dropped; the current sprint is never stored.
  assert.deepEqual(rememberedView({ sprint: "gone", lane: "zz" }, board()), { sprint: null, lane: null, agent: null, rigor: null });
  assert.deepEqual(rememberedView({ sprint: "s-2026-12" }, board()), { sprint: null, lane: null, agent: null, rigor: null });
  assert.deepEqual(rememberedView(undefined, board()), { sprint: null, lane: null, agent: null, rigor: null });
});

// ---------- review round 1 (#55) ----------

function localStore(b = board()) {
  const data = {};
  const local = { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), removeItem: (k) => delete data[k] };
  return createLocalStore({ board: b, env: { storage: undefined, localStorage: local } });
}

test("withdrawing a request emits a revocation the inbox schema accepts (no item: null)", async () => {
  const { default: Ajv2020 } = await import("ajv/dist/2020.js");
  const { default: addFormats } = await import("ajv-formats");
  const { entryDocument } = await import("../src/dbsync.js");
  const fs = await import("node:fs");
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(JSON.parse(fs.readFileSync(new URL("../schema/inbox-entry.schema.json", import.meta.url), "utf8")));
  const store = localStore();
  await store.load();
  await store.request({ type: "project", project: { id: "salud", name: "Salud" } });
  const target = store.lastCommitted();
  await store.revoke(target, null, "request Salud");
  const exp = store.exportAnswers(AT);
  assert.equal("item" in exp.revocations[0], false);
  const doc = entryDocument("revocations", exp.revocations[0], { projectId: "licitar", by: null, writtenAt: AT });
  assert.equal(validate(doc), true, JSON.stringify(validate.errors));
  assert.equal(validate(entryDocument("requests", exp.requests[0], { projectId: "licitar", by: null, writtenAt: AT })), true, JSON.stringify(validate.errors));
});

test("items outside the current sprint refuse status changes, confirmations and decisions", async () => {
  const b = board({
    items: [
      { id: "A-1", title: "One", lane: "a", sprint: "s-2026-12", status: "todo" },
      { id: "N-1", title: "Old", lane: "a", sprint: "s-2026-11", status: "todo", kind: "decision" },
      { id: "J-1", title: "Next", lane: "a", sprint: "s-2027-01", status: "todo", kind: "confirm" },
    ],
    packages: [{ id: "p1", item: "J-1", object: { a: 1 } }],
  });
  const store = localStore(b);
  await store.load();
  await store.setStatus("A-1", "done");
  await assert.rejects(store.setStatus("N-1", "done"), /read-only/);
  await assert.rejects(store.setStatus("J-1", "done"), /read-only/);
  await assert.rejects(store.decide("N-1", "not_yet"), /read-only/);
  await assert.rejects(store.confirm("J-1", { a: 1 }), /read-only/);
});

test("a next-sprint request must start after the current sprint and not repeat a pending one", () => {
  const b = board();
  const before = { type: "sprint", sprint: { id: "s-2026-10", name: "Octubre", start: "2026-10-01", length: "month" } };
  assert.match(requestRefusal(before, b), /after/);
  const feb = { type: "sprint", sprint: { id: "s-2027-02", name: "Febrero 2027", start: "2027-02-01", length: "month" } };
  const pending = { ...b, requests: [{ id: "q1", at: AT, ...feb }] };
  assert.match(requestRefusal(feb, pending), /already requested/);
  const proj = { type: "project", project: { id: "salud", name: "Salud" } };
  assert.match(requestRefusal(proj, { ...b, requests: [{ id: "q2", at: AT, ...proj }] }, ["licitar"]), /already requested/);
});

test("a sprint starting the same day as the current one is not planned", () => {
  const b = board({ sprints: months(["s-2026-12", "2026-12-01"], ["z-same", "2026-12-01"]) });
  assert.equal(sprintRole(b.sprints[1], b), "past");
});

test("saved views keep any route value the address accepts", () => {
  writeProjectView("quarry", { sprint: "sprint 2026 11", lane: "data", agent: "group-a", rigor: "A+B" });
  assert.deepEqual(readProjectViews().quarry, { sprint: "sprint 2026 11", lane: "data", agent: "group-a", rigor: "A+B" });
});

test("request refusals follow the board language", async () => {
  const { setLocale } = await import("../src/i18n.js");
  setLocale("es");
  try {
    assert.match(requestRefusal({ type: "project", project: { id: "licitar", name: "Otra" } }, board(), ["licitar"]), /ya tiene/);
    assert.match(requestRefusal({ type: "sprint", sprint: { id: "x", name: "", start: "2027-03-01", length: "month" } }, board()), /nombre/i);
  } finally {
    setLocale("en");
  }
});
