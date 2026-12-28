import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startInboxServer } from "../scripts/inbox-server.mjs";
import { createDbSync } from "../src/dbsync.js";
import {
  DEFAULT_LOCAL_PORT,
  TOKEN_KEY_PREFIX,
  chainSyncs,
  createLocalInboxSync,
  isLocalPage,
  localInboxConfig,
  probeLocalInbox,
  readLocalToken,
  shouldProbe,
  writeLocalToken,
} from "../src/localinbox.js";
import { createLocalStore, memoryBackend } from "../src/store.js";

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** Mocked fetch: records calls, answers from a handler. */
function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

function fakeStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

test("config: port from the board JSON, default 4777, bad values fall back", () => {
  assert.deepEqual(localInboxConfig({}), { enabled: true, declared: false, port: DEFAULT_LOCAL_PORT });
  assert.deepEqual(localInboxConfig({ localInbox: { port: 5000 } }), { enabled: true, declared: true, port: 5000 });
  assert.equal(localInboxConfig({ localInbox: { port: "x" } }).port, 4777);
  assert.equal(localInboxConfig({ localInbox: { port: 70000 } }).port, 4777);
  assert.equal(localInboxConfig({ localInbox: { enabled: false } }).enabled, false);
});

test("shouldProbe: opt-in by the board or a stored token; never in a Claude Artifact", () => {
  const local = { protocol: "file:", hostname: "" };
  const pages = { protocol: "https:", hostname: "you.github.io" };
  const artifact = { protocol: "https:", hostname: "x.claudeusercontent.com" };
  assert.equal(shouldProbe(localInboxConfig({}), { loc: local, bridge: undefined }), false, "no console error for viewers who never ran the server");
  assert.equal(shouldProbe(localInboxConfig({ localInbox: {} }), { loc: local, bridge: undefined }), true);
  assert.equal(shouldProbe(localInboxConfig({}), { loc: local, bridge: undefined, hasToken: true }), true);
  assert.equal(shouldProbe(localInboxConfig({ localInbox: { enabled: false } }), { loc: local, bridge: undefined, hasToken: true }), false);
  assert.equal(shouldProbe(localInboxConfig({}), { loc: pages, bridge: undefined }), false, "no LNA prompt for every visitor");
  assert.equal(shouldProbe(localInboxConfig({ localInbox: {} }), { loc: pages, bridge: undefined }), true);
  assert.equal(shouldProbe(localInboxConfig({ localInbox: {} }), { loc: artifact, bridge: {} }), false);
  assert.equal(shouldProbe(localInboxConfig({ localInbox: {} }), { loc: { protocol: "https:", hostname: "x.web-sandbox.oaiusercontent.com" }, bridge: {} }), false, "ChatGPT");
});

test("requests declare targetAddressSpace loopback for Local Network Access", async () => {
  let init;
  await probeLocalInbox({ fetch: async (_u, i) => ((init = i), jsonResponse(200, {})) });
  assert.equal(init.targetAddressSpace, "loopback");
  assert.equal(init.credentials, "omit");
});

test("isLocalPage: file:// and loopback hosts only", () => {
  assert.equal(isLocalPage({ protocol: "file:", hostname: "" }), true);
  assert.equal(isLocalPage({ protocol: "http:", hostname: "localhost" }), true);
  assert.equal(isLocalPage({ protocol: "http:", hostname: "127.0.0.1" }), true);
  assert.equal(isLocalPage({ protocol: "https:", hostname: "you.github.io" }), false);
});

test("probe: true only for our /health; failures and timeouts are silent", async () => {
  const ok = mockFetch(() => jsonResponse(200, { ok: true, service: "decision-board-inbox", version: 1 }));
  assert.equal(await probeLocalInbox({ port: 4999, fetch: ok }), true);
  assert.equal(ok.calls[0].url, "http://127.0.0.1:4999/health");
  assert.equal(await probeLocalInbox({ fetch: mockFetch(() => jsonResponse(200, { ok: true, service: "other" })) }), false);
  assert.equal(await probeLocalInbox({ fetch: mockFetch(() => jsonResponse(500, {})) }), false);
  assert.equal(await probeLocalInbox({ fetch: mockFetch(() => Promise.reject(new TypeError("Failed to fetch"))) }), false);
  const started = Date.now();
  assert.equal(await probeLocalInbox({ fetch: () => new Promise(() => {}), timeoutMs: 30 }), false);
  assert.ok(Date.now() - started < 1000);
  // undefined selects globalThis.fetch and may hit a developer's running inbox.
  assert.equal(await probeLocalInbox({ fetch: null }), false);
});

test("token lives in localStorage per port; storage errors are swallowed", () => {
  const s = fakeStorage();
  assert.equal(readLocalToken(4777, s), null);
  writeLocalToken(4777, "  abc  ", s);
  assert.equal(s.map.get(TOKEN_KEY_PREFIX + "4777"), "abc");
  assert.equal(readLocalToken(4777, s), "abc");
  writeLocalToken(4777, null, s);
  assert.equal(readLocalToken(4777, s), null);
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  assert.equal(readLocalToken(4777, broken), null);
  assert.equal(writeLocalToken(4777, "x", broken), false);
  const desc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  try {
    assert.equal(readLocalToken(4777), null, "a throwing getter is swallowed");
    assert.equal(writeLocalToken(4777, "x"), false);
  } finally {
    if (desc) Object.defineProperty(globalThis, "localStorage", desc);
    else delete globalThis.localStorage;
  }
});

test("local sync: POSTs the entry with the bearer token; 401 stops and reports once", async () => {
  let status = 201;
  const f = mockFetch(() => jsonResponse(status, { ok: true }));
  let unauthorized = 0;
  const sync = createLocalInboxSync({ port: 4777, token: "tok", projectId: "demo board", uid: "u1", fetch: f, now: () => "T", onUnauthorized: () => unauthorized++ });
  assert.equal(await sync.write("answers", { id: "a-1", question: "q1", choice: "a" }), true);
  const [first] = f.calls;
  assert.equal(first.url, "http://127.0.0.1:4777/inbox/demo_board/answers");
  assert.equal(first.method, "POST");
  assert.equal(first.headers.Authorization, "Bearer tok");
  assert.deepEqual(first.body, { id: "a-1", question: "q1", choice: "a", kind: "answers", projectId: "demo board", by: "u1", writtenAt: "T" });
  assert.equal(await sync.write("nope", { id: "x" }), false);
  status = 401;
  assert.equal(await sync.write("answers", { id: "a-2", question: "q1", choice: "a" }), false);
  assert.equal(await sync.write("answers", { id: "a-3", question: "q1", choice: "a" }), false);
  assert.equal(unauthorized, 1);
  assert.equal(f.calls.length, 2, "no call after a 401");
  assert.deepEqual(sync.status(), { readOnly: true, lastError: "unauthorized" });
});

test("fallback order: db first, local only when the db write fails, false means export", async () => {
  const order = [];
  const db = { name: "db", write: async () => (order.push("db"), dbOk), markRemoved: async () => true, onAcks: () => () => {} };
  let dbOk = true;
  let localStatus = 201;
  const f = mockFetch(() => (order.push("local"), localStatus === 0 ? Promise.reject(new TypeError("Failed to fetch")) : jsonResponse(localStatus, {})));
  const local = createLocalInboxSync({ token: "tok", projectId: "p", fetch: f });
  const chain = chainSyncs([db, local]);

  assert.equal(await chain.write("decisions", { id: "d-1", item: "I", decision: "go" }), true);
  assert.deepEqual(order, ["db"]);
  assert.equal(chain.status().lastDelivered, "db");

  dbOk = false;
  order.length = 0;
  assert.equal(await chain.write("decisions", { id: "d-2", item: "I", decision: "go" }), true);
  assert.deepEqual(order, ["db", "local"]);
  assert.equal(chain.status().lastDelivered, "local");

  localStatus = 0;
  order.length = 0;
  assert.equal(await chain.write("decisions", { id: "d-3", item: "I", decision: "go" }), false, "both failed: the export is the channel");
  assert.deepEqual(order, ["db", "local"]);
  assert.equal(chain.status().lastDelivered, null);

  const throwing = { name: "db", write: () => { throw new Error("boom"); } };
  localStatus = 201;
  assert.equal(await chainSyncs([throwing, local]).write("notes", { id: "n-1", item: "I", text: "x" }), true);
  assert.equal(chainSyncs([]), null);
  assert.equal(chainSyncs([local]), local);
});

test("store + chain: a decision goes to the local inbox when the artifact db refuses it", async () => {
  const refusingDb = {
    doc: () => ({ set: async () => { throw Object.assign(new Error("x"), { code: "unavailable" }); }, update: async () => {} }),
    collection: () => ({ onSnapshot: () => () => {} }),
  };
  const f = mockFetch(() => jsonResponse(201, {}));
  const board = {
    version: 1,
    project: { id: "demo", name: "Demo", operator: "you", timezone: "UTC", asOf: "2026-12-06T12:00:00Z" },
    currentSprint: "s1",
    sprints: [{ id: "s1", name: "S1", start: "2026-12-01", length: 2 }],
    lanes: [{ id: "l", name: "Lane" }],
    items: [{ id: "D-1", kind: "decision", title: "Pick", status: "todo", sprint: "s1", lane: "l", agent: "a" }],
  };
  const store = createLocalStore({ board, env: { backends: () => [memoryBackend()] } });
  await store.load();
  store.setSync(chainSyncs([Object.assign(createDbSync({ db: refusingDb, projectId: "demo" }), { name: "db" }), createLocalInboxSync({ token: "tok", projectId: "demo", fetch: f })]));
  await store.decide("D-1", "go");
  for (let i = 0; i < 20 && !f.calls.length; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0].url, /\/inbox\/demo\/decisions$/);
  assert.equal(f.calls[0].body.decision, "go");
  assert.equal(store.exportAnswers().decisions.length, 1, "the export still carries it");
});

test("acks: polling merges agent acks from the server; unchanged sets do not re-emit", async () => {
  const body = { answers: [{ id: "a-1", ackAt: "2026-12-06T13:00:00Z", ackBy: "agent" }, { id: "a-2" }], decisions: [] };
  const f = mockFetch(() => jsonResponse(200, body));
  const sync = createLocalInboxSync({ token: "tok", projectId: "p", fetch: f });
  const seen = [];
  let tick;
  const stop = sync.onAcks((map) => seen.push(map), { setInterval: (fn) => ((tick = fn), 1), clearInterval: () => {} });
  await new Promise((r) => setTimeout(r, 5));
  await tick();
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].get("a-1"), { ackAt: "2026-12-06T13:00:00Z", ackBy: "agent", kind: "answers" });
  assert.equal(seen[0].has("a-2"), false);
  assert.equal(f.calls[0].url, "http://127.0.0.1:4777/inbox/p");
  stop();
});

test("end to end against a real server on an ephemeral port", async () => {
  const dir = mkdtempSync(join(tmpdir(), "db-inbox-e2e-"));
  const { server, port, token } = await startInboxServer({ port: 0, dir });
  try {
    assert.equal(await probeLocalInbox({ port }), true);
    const sync = createLocalInboxSync({ port, token, projectId: "demo" });
    const object = { pr: 1, sha: "abc" };
    assert.equal(await sync.write("confirmations", { id: "c-1", item: "C-1", at: "2026-12-06T12:00:00Z", object }), true);
    assert.equal(await sync.write("confirmations", { id: "c-1", item: "C-1", at: "2026-12-06T12:00:00Z", object }), true, "retry is idempotent");
    // The agent acks.
    const ack = await fetch(`http://127.0.0.1:${port}/inbox/demo/confirmations/c-1`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ackBy: "agent-1" }),
    });
    assert.equal(ack.status, 200);
    const list = await (await fetch(`http://127.0.0.1:${port}/inbox/demo/confirmations`, { headers: { Authorization: `Bearer ${token}` } })).json();
    assert.deepEqual(list[0].object, object, "the confirmed object arrives unchanged for jsonEqual");
    assert.equal(list[0].ackBy, "agent-1");
    const bad = createLocalInboxSync({ port, token: "wrong-token-wrong-token", projectId: "demo" });
    assert.equal(await bad.write("notes", { id: "n-1", item: "C-1", text: "x" }), false);
    assert.equal(bad.status().lastError, "unauthorized");
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
});
