import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { SYNC_KINDS, ackOf, connectArtifactDb, createDbSync, entryDocument, inboxDocPath, pathSegment } from "../src/dbsync.js";
import { createLocalStore, emptyOverlay, memoryBackend, resolveState } from "../src/store.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(JSON.parse(readFileSync(new URL("../schema/inbox-entry.schema.json", import.meta.url), "utf8")));

/** In-memory stand-in for the artifact db: doc().set/update, collection().onSnapshot. */
function fakeDb() {
  const docs = new Map();
  const listeners = new Map();
  const log = [];
  function notify(path) {
    const coll = path.split("/").slice(0, -1).join("/");
    for (const fn of listeners.get(coll) || []) fn(snapshot(coll));
  }
  function snapshot(coll) {
    const list = [...docs.entries()]
      .filter(([p]) => p.split("/").slice(0, -1).join("/") === coll)
      .map(([p, body]) => ({ id: p.split("/").at(-1), exists: true, data: () => Object.freeze({ ...body }) }));
    return { docs: list, size: list.length, empty: !list.length };
  }
  return {
    docs,
    log,
    doc(path) {
      if (path.split("/").length % 2) throw new TypeError("odd segments");
      return {
        async set(body) {
          log.push(["set", path]);
          docs.set(path, structuredClone(body));
          notify(path);
        },
        async update(body) {
          log.push(["update", path]);
          if (!docs.has(path)) throw Object.assign(new Error("missing"), { code: "invalid_argument" });
          docs.set(path, { ...docs.get(path), ...structuredClone(body) });
          notify(path);
        },
      };
    },
    collection(path) {
      if (path.split("/").length % 2 === 0) throw new TypeError("even segments");
      return {
        onSnapshot(next) {
          if (!listeners.has(path)) listeners.set(path, new Set());
          listeners.get(path).add(next);
          next(snapshot(path));
          return () => listeners.get(path).delete(next);
        },
      };
    },
  };
}

const BOARD = {
  version: 1,
  project: { id: "demo board", name: "Demo", operator: "you", timezone: "UTC", asOf: "2026-12-06T12:00:00Z" },
  currentSprint: "s1",
  sprints: [{ id: "s1", name: "S1", start: "2026-12-01", length: 2 }],
  lanes: [{ id: "l", name: "Lane" }],
  items: [
    { id: "C-1", kind: "confirm", title: "Ship", status: "todo", sprint: "s1", lane: "l", agent: "a", package: "pkg" },
    { id: "D-1", kind: "decision", title: "Pick", status: "todo", sprint: "s1", lane: "l", agent: "a", question: "q1" },
  ],
  packages: [{ id: "pkg", object: { pr: 1, sha: "abc" } }],
  questions: [{ id: "q1", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }],
};

function store() {
  return createLocalStore({ board: structuredClone(BOARD), env: { backends: () => [memoryBackend()] } });
}

test("paths follow the db grammar and mirror the export keys", () => {
  assert.equal(inboxDocPath("demo board", "confirmations", "c-1"), "inbox/demo_board/confirmations/c-1");
  assert.equal(pathSegment(".."), "_..");
  assert.equal(pathSegment("a/b"), "a_b");
  assert.equal(inboxDocPath("p", "answers", "x").split("/").length % 2, 0, "a document path has an even segment count");
  assert.throws(() => inboxDocPath("p", "bogus", "x"));
  assert.deepEqual(SYNC_KINDS, ["confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"]);
});

test("entry documents validate against schema/inbox-entry.schema.json", () => {
  const meta = { projectId: "p", by: "u1", writtenAt: "2026-12-06T12:00:00.000Z" };
  const docs = [
    entryDocument("confirmations", { id: "c-1", item: "C-1", at: "2026-12-06T12:00:00Z", object: { pr: 1 } }, meta),
    entryDocument("answers", { id: "a-1", question: "q1", choice: "a", text: "", at: "2026-12-06T12:00:00Z" }, meta),
    entryDocument("decisions", { id: "d-1", item: "D-1", decision: "yes", note: "", at: "2026-12-06T12:00:00Z" }, meta),
    entryDocument("notes", { id: "n-1", item: "D-1", text: "hi", at: "2026-12-06T12:00:00Z" }, meta),
    entryDocument("attachments", { id: "f-1", item: "D-1", name: "a.png", url: "data:image/png;base64,AAAA", at: "2026-12-06T12:00:00Z" }, meta),
    entryDocument("revocations", { id: "r-1", target: "c-1", item: "C-1", label: "x", at: "2026-12-06T12:00:00Z" }, meta),
    { ...entryDocument("routingOverrides", { id: "o-1", at: "2026-12-06T12:00:00Z", model: "auto" }, meta), ackAt: "2026-12-06T13:00:00Z", ackBy: "agent" },
  ];
  for (const doc of docs) assert.ok(validate(doc), `${doc.kind}: ${JSON.stringify(validate.errors)}`);
  assert.equal(docs[4].url, undefined, "inline files stay out of the database");
  assert.equal(docs[4].inline, true);
  assert.equal(validate({ id: "x", at: "2026-12-06T12:00:00Z", kind: "confirmations", projectId: "p", writtenAt: "2026-12-06T12:00:00Z" }), false, "a confirmation needs item and object");
  assert.equal(validate({ ...docs[1], ackBy: "agent" }), false, "ackBy without ackAt");
});

test("ackOf only accepts a dated ack and bounds ackBy", () => {
  assert.equal(ackOf({}), null);
  assert.equal(ackOf({ ackAt: "nope" }), null);
  assert.deepEqual(ackOf({ ackAt: "2026-12-06T13:00:00Z", ackBy: "x".repeat(300) }).ackBy.length, 120);
});

test("connect returns null without a host, when use() resolves null, and after the timeout", async () => {
  assert.equal(await connectArtifactDb(undefined), null);
  assert.equal(await connectArtifactDb({}), null);
  assert.equal(await connectArtifactDb({ use: async () => null }), null);
  const hang = { use: () => new Promise(() => {}) };
  const started = Date.now();
  assert.equal(await connectArtifactDb(hang, { timeoutMs: 30 }), null);
  assert.ok(Date.now() - started < 1000);
  const db = fakeDb();
  const user = { id: async () => "u1", can: async () => true };
  const conn = await connectArtifactDb({ use: async (name) => (name === "db" ? db : name === "user" ? user : null) });
  assert.equal(conn.uid, "u1");
  assert.equal(conn.canWrite, true);
});

test("each viewer action writes one document; load writes nothing", async () => {
  const s = store();
  const db = fakeDb();
  await s.load();
  s.setSync(createDbSync({ db, uid: "u1", projectId: "demo board", now: () => "2026-12-06T12:00:00.000Z" }));
  assert.equal(db.log.length, 0, "connecting writes nothing");
  await s.confirm("C-1", { pr: 1, sha: "abc" });
  await s.answer("q1", "b", "because");
  await s.decide("D-1", "yes", "ok");
  await s.addNote("D-1", "a note");
  await new Promise((r) => setTimeout(r, 0));
  const exp = s.exportAnswers();
  assert.equal(db.log.length, 4);
  for (const kind of ["confirmations", "answers", "decisions", "notes"]) {
    const entry = exp[kind][0];
    const doc = db.docs.get(inboxDocPath("demo board", kind, entry.id));
    assert.ok(doc, kind);
    assert.equal(doc.by, "u1");
    assert.equal(doc.kind, kind);
    assert.ok(validate(doc), JSON.stringify(validate.errors));
    for (const [k, v] of Object.entries(entry)) if (k !== "agent") assert.deepEqual(doc[k], v, `${kind}.${k} matches the export`);
  }
  await s.revoke(exp.confirmations[0].id, "C-1", "confirmed");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(db.log.length, 5);
  assert.equal([...db.docs.keys()].filter((p) => p.includes("/revocations/")).length, 1);
});

test("acks from the agent reach the page; writes to one document stay serialized", async () => {
  const db = fakeDb();
  const sync = createDbSync({ db, uid: null, projectId: "p", now: () => "2026-12-06T12:00:00.000Z" });
  let seen = new Map();
  const stop = sync.onAcks((map) => {
    seen = map;
  });
  await sync.write("decisions", { id: "d-1", item: "D-1", decision: "yes", at: "2026-12-06T12:00:00Z" });
  assert.equal(seen.size, 0);
  // The agent merges ackAt/ackBy (the ArtifactData "update" action).
  await db.doc("inbox/p/decisions/d-1").update({ ackAt: "2026-12-06T13:00:00Z", ackBy: "agent-1" });
  assert.deepEqual(seen.get("d-1"), { ackAt: "2026-12-06T13:00:00Z", ackBy: "agent-1", kind: "decisions" });
  stop();
  const order = [];
  const slow = {
    doc: () => ({
      set: (body) => new Promise((r) => setTimeout(() => (order.push(body.note), r()), body.note === "first" ? 20 : 0)),
    }),
    collection: () => ({ onSnapshot: () => () => {} }),
  };
  const s2 = createDbSync({ db: slow, projectId: "p" });
  await Promise.all([s2.write("notes", { id: "n", item: "I", note: "first", at: "x" }), s2.write("notes", { id: "n", item: "I", note: "second", at: "x" })]);
  assert.deepEqual(order, ["first", "second"]);
});

test("a refused write stops further writes for the visit and never throws", async () => {
  let calls = 0;
  const refusing = { doc: () => ({ set: async () => { calls += 1; throw Object.assign(new Error("no"), { code: "invalid_argument" }); } }), collection: () => ({ onSnapshot: () => () => {} }) };
  const sync = createDbSync({ db: refusing, projectId: "p" });
  assert.equal(await sync.write("notes", { id: "n1", item: "I", text: "t", at: "x" }), false);
  assert.equal(await sync.write("notes", { id: "n2", item: "I", text: "t", at: "x" }), false);
  assert.equal(calls, 1);
  assert.equal(sync.status().readOnly, true);
});

test("without a sync the store and export behave as before", async () => {
  const s = store();
  await s.load();
  assert.equal(s.syncing(), false);
  await s.decide("D-1", "yes");
  assert.equal(s.exportAnswers().decisions.length, 1);
});

test("a status mark is written once, exported, and validates", async () => {
  const s = store();
  const db = fakeDb();
  await s.load();
  s.setSync(createDbSync({ db, uid: "u1", projectId: "demo board", now: () => "2026-12-06T12:00:00.000Z" }));
  await s.setStatus("C-1", "done");
  await new Promise((r) => setTimeout(r, 0));
  const exp = s.exportAnswers();
  assert.equal(exp.statuses.length, 1);
  assert.equal(exp.statuses[0].status, "done");
  assert.equal(db.log.length, 1);
  const doc = db.docs.get(inboxDocPath("demo board", "statuses", exp.statuses[0].id));
  assert.ok(doc);
  assert.equal(doc.kind, "statuses");
  assert.ok(validate(doc), JSON.stringify(validate.errors));
  assert.equal(validate({ ...doc, status: undefined }), false, "a status entry needs a status");
});

test("marks in the database come back on load when storage is empty", async () => {
  const db = fakeDb();
  const first = store();
  await first.load();
  first.setSync(createDbSync({ db, uid: "u1", projectId: "demo board" }));
  await first.setStatus("C-1", "done");
  await new Promise((r) => setTimeout(r, 0));

  const fresh = store(); // new empty storage
  await fresh.load();
  assert.equal(fresh.exportAnswers().statuses.length, 0);
  let seen = null;
  fresh.subscribe((st) => { seen = st; });
  const sync = createDbSync({ db, projectId: "demo board" });
  let pending;
  const stop = sync.onStatuses((list) => { pending = fresh.mergeRemoteStatuses(list); });
  assert.equal(await pending, true);
  stop();
  assert.equal(seen.items.find((i) => i.id === "C-1").status, "done");
  assert.equal(fresh.exportAnswers().statuses.length, 1);
  assert.equal(await fresh.mergeRemoteStatuses([...db.docs.values()]), false, "merging again changes nothing");
  assert.equal(db.log.length, 1, "reading marks back writes nothing");
});

test("latest mark wins; an acked mark yields to a board published after the ack", async () => {
  const mk = (updatedAt) => ({ ...structuredClone(BOARD), project: { ...BOARD.project, ...(updatedAt ? { updatedAt } : {}) } });
  const marks = [
    { id: "s-2", item: "C-1", at: "2026-12-06T10:00:00Z", status: "todo" },
    { id: "s-1", item: "C-1", at: "2026-12-06T09:00:00Z", status: "done" },
  ];
  assert.equal(resolveState(mk(), { ...emptyOverlay(), statuses: marks }).items[0].status, "todo", "latest by at, not array order");
  const acked = [{ ...marks[1], ackAt: "2026-12-06T11:00:00Z" }];
  assert.equal(resolveState(mk(), { ...emptyOverlay(), statuses: acked }).items[0].status, "done", "unpublished: the mark holds");
  assert.equal(resolveState(mk("2026-12-06T10:30:00Z"), { ...emptyOverlay(), statuses: acked }).items[0].status, "done", "board older than the ack");
  assert.equal(resolveState(mk("2026-12-06T11:00:00Z"), { ...emptyOverlay(), statuses: acked }).items[0].status, "todo", "board published at the ack: published status wins");
  assert.equal(resolveState(mk("2026-12-06T12:00:00Z"), { ...emptyOverlay(), statuses: [{ ...marks[1] }] }).items[0].status, "done", "an unacked mark always holds");
});

test("an expired latest mark does not expose an older one", () => {
  const mk = (updatedAt) => ({ ...structuredClone(BOARD), project: { ...BOARD.project, updatedAt } });
  const marks = [
    { id: "s-1", item: "C-1", at: "2026-12-06T09:00:00Z", status: "done" },
    { id: "s-2", item: "C-1", at: "2026-12-06T10:00:00Z", status: "todo", ackAt: "2026-12-06T10:30:00Z" },
  ];
  const resolved = resolveState(mk("2026-12-06T11:00:00Z"), { ...emptyOverlay(), statuses: marks });
  assert.equal(resolved.items[0].status, "todo", "the acked 10:00 mark yields to the published status, not to the 09:00 one");
  assert.ok(resolved.activity.some((a) => a.id === "s-1"), "the older mark stays in the activity history");
});

test("an undone mark stays undone after a reload with empty storage", async () => {
  const db = fakeDb();
  const first = store();
  await first.load();
  first.setSync(createDbSync({ db, uid: "u1", projectId: "demo board" }));
  const done = await first.setStatus("C-1", "done");
  const markId = first.lastCommitted();
  await first.revoke(markId, "C-1", "marked done");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(done.items.find((i) => i.id === "C-1").status, "done");

  const fresh = store();
  await fresh.load();
  let seen = null;
  fresh.subscribe((st) => { seen = st; });
  const sync = createDbSync({ db, projectId: "demo board" });
  const pending = [];
  const stops = [
    sync.onRevocations((list) => pending.push(fresh.mergeRemoteRevocations(list))),
    sync.onStatuses((list) => pending.push(fresh.mergeRemoteStatuses(list))),
  ];
  await Promise.all(pending);
  stops.forEach((s) => s());
  assert.equal(seen.items.find((i) => i.id === "C-1").status, "todo");
  assert.equal(db.log.filter(([, p]) => p.includes("/revocations/")).length, 1, "reading back writes nothing");
});

test("an agent ack delivered through onAcks reaches the status mark", async () => {
  const s = store();
  await s.load();
  await s.setStatus("C-1", "done");
  const id = s.lastCommitted();
  const acks = new Map([[id, { ackAt: "2026-12-06T13:00:00Z", ackBy: "agent", kind: "statuses" }], ["other", { ackAt: "2026-12-06T13:00:00Z", kind: "notes" }]]);
  assert.equal(await s.mergeStatusAcks(acks), true);
  assert.equal(s.exportAnswers().statuses[0].ackAt, "2026-12-06T13:00:00Z");
  assert.equal(await s.mergeStatusAcks(acks), false, "idempotent");
});
