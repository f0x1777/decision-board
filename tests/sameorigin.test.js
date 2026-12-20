import assert from "node:assert/strict";
import test from "node:test";
import { apiConfig, canonicalLink, createSameOriginSync, parseAcks, sameOriginAdapter } from "../src/sameorigin.js";
import { TRANSPORT_ORDER, connectTransport, detectTransport } from "../src/transport.js";

const project = { id: "demo", api: { base: "/api" } };
const entry = { id: "n1", item: "WEB-9", text: "hello", at: "2026-12-19T10:00:00Z" };

test("config: only a same-origin absolute path is accepted", () => {
  assert.deepEqual(apiConfig(project), { base: "/api" });
  assert.deepEqual(apiConfig({ api: { base: "/api/" } }), { base: "/api" });
  for (const base of ["https://evil.example/api", "//evil.example", "api", "/a/../b", "", 3, undefined]) assert.equal(apiConfig({ api: { base } }), null, String(base));
  assert.equal(apiConfig({}), null);
  assert.equal(apiConfig(null), null);
});

test("it is first in the order and wins over every other host channel", async () => {
  assert.equal(TRANSPORT_ORDER[0], "same-origin-api");
  const env = { win: { claude: { use: () => null } }, projects: [project] };
  assert.equal(detectTransport(env), "same-origin-api");
  assert.equal(detectTransport({ win: {}, projects: [{ id: "x" }] }), "export-only");
  assert.equal((await connectTransport(env)).name, "same-origin-api");
});

test("write POSTs the entry document to <base>/entries with same-origin credentials; 2xx is delivered", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => (calls.push({ url, init }), { ok: true, status: 200 });
  const sync = createSameOriginSync({ cfg: { base: "/api" }, project, fetchImpl, now: () => "2026-12-19T10:00:01Z" });
  assert.equal(await sync.write("notes", entry), true);
  assert.equal(calls[0].url, "/api/entries");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(calls[0].init.body), { ...entry, kind: "notes", projectId: "demo", by: null, writtenAt: "2026-12-19T10:00:01Z" });
});

test("write stays pending (false) on a non-2xx, a network error, a bad kind or a bad entry", async () => {
  const mk = (fetchImpl) => createSameOriginSync({ cfg: { base: "/api" }, project, fetchImpl });
  assert.equal(await mk(async () => ({ ok: false, status: 500 })).write("notes", entry), false);
  assert.equal(await mk(async () => ({ ok: false, status: 401 })).write("notes", entry), false);
  assert.equal(await mk(async () => { throw new Error("offline"); }).write("notes", entry), false);
  const never = mk(async () => { throw new Error("must not be called"); });
  assert.equal(await never.write("bogus", entry), false);
  assert.equal(await never.write("notes", { text: "no id" }), false);
  assert.equal(never.status().lastError, null);
});

test("parseAcks keeps well-formed rows only", () => {
  const map = parseAcks({ a: { at: "2026-12-19T11:00:00Z", by: "coordinador", text: "done" }, b: { at: "nope" }, c: null, d: { by: "x" } });
  assert.deepEqual([...map.keys()], ["a"]);
  assert.deepEqual(map.get("a"), { ackAt: "2026-12-19T11:00:00Z", ackBy: "coordinador", text: "done" });
  assert.equal(parseAcks(null).size, 0);
  assert.equal(parseAcks([1]).size, 0);
});

test("onAcks polls GET <base>/acks now and every 30 s, and stops when unsubscribed", async () => {
  const seen = [];
  let tick = null;
  let cleared = false;
  const fetchImpl = async (url, init) => {
    seen.push(url);
    assert.equal(init.credentials, "same-origin");
    return { ok: true, status: 200, json: async () => ({ n1: { at: "2026-12-19T11:00:00Z", by: "coordinador", text: "ok" } }) };
  };
  const sync = createSameOriginSync({
    cfg: { base: "/api" }, project, fetchImpl,
    setIntervalImpl: (fn, ms) => ((tick = { fn, ms }), 7),
    clearIntervalImpl: (id) => { cleared = id === 7; },
  });
  const got = [];
  const stop = sync.onAcks((m) => got.push(m));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(tick.ms, 30000);
  assert.equal(got.at(-1).get("n1").ackBy, "coordinador");
  await tick.fn();
  assert.equal(seen.length, 2);
  assert.ok(seen.every((u) => u === "/api/acks"));
  stop();
  assert.equal(cleared, true);
});

test("a failing acks poll keeps the last acks and does not throw", async () => {
  const sync = createSameOriginSync({ cfg: { base: "/api" }, project, fetchImpl: async () => { throw new Error("offline"); }, setIntervalImpl: () => 1, clearIntervalImpl: () => {} });
  const got = [];
  sync.onAcks((m) => got.push(m));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(got.length, 0);
});

test("the adapter connects only for a project with api and hands out a sync per project", async () => {
  assert.equal(sameOriginAdapter.detect({ projects: [{ id: "a" }] }), false);
  assert.equal(await sameOriginAdapter.connect({ projects: [{ id: "a" }] }), null);
  const conn = await sameOriginAdapter.connect({ projects: [project] });
  assert.equal(conn.forProject({ id: "a" }), null);
  assert.equal(conn.forProject(project).name, "same-origin-api");
});

test("canonical: an absolute http(s) URL without credentials, query or hash; anything else is dropped", () => {
  assert.deepEqual(apiConfig({ api: { base: "/api", canonical: "https://licitar-board.vercel.app" } }), { base: "/api", canonical: "https://licitar-board.vercel.app/" });
  for (const canonical of ["javascript:alert(1)", "//x.example", "/relative", "https://u:p@x.example", "https://x.example/?a=1", "https://x.example/#h", 3, ""]) assert.deepEqual(apiConfig({ api: { base: "/api", canonical } }), { base: "/api" }, String(canonical));
});

test("canonicalLink: origin mismatch gives the canonical URL with the card hash; a match gives null", () => {
  const cfg = apiConfig({ api: { base: "/api", canonical: "https://licitar-board.vercel.app" } });
  const pages = { origin: "https://xipher-labs.github.io", hash: "#/p/licitar/inbox/CO-1" };
  assert.deepEqual(canonicalLink(cfg, pages), { url: "https://licitar-board.vercel.app/#/p/licitar/inbox/CO-1", host: "licitar-board.vercel.app" });
  assert.equal(canonicalLink(cfg, { origin: "https://licitar-board.vercel.app", hash: "#/x" }), null);
  assert.equal(canonicalLink({ base: "/api" }, pages), null);
  assert.equal(canonicalLink(cfg, pages, "bad").url, "https://licitar-board.vercel.app/");
});

test("the same-origin transport stays off on a copy served from another origin than the canonical one", async () => {
  const p = { id: "demo", api: { base: "/api", canonical: "https://licitar-board.vercel.app" } };
  assert.equal(sameOriginAdapter.detect({ projects: [p], win: { location: { origin: "https://xipher-labs.github.io" } } }), false);
  assert.equal(sameOriginAdapter.detect({ projects: [p], win: { location: { origin: "https://licitar-board.vercel.app" } } }), true);
});
