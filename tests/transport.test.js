import assert from "node:assert/strict";
import test from "node:test";
import { ADAPTERS, TRANSPORT_ORDER, artifactDbAdapter, connectTransport, detectTransport } from "../src/transport.js";

const fakeAdapter = (name, { detect = true, conn = { note: name, forProject: () => ({ write: async () => true }) }, throws = false } = {}) => ({
  name,
  detect: () => {
    if (throws) throw new Error("boom");
    return detect;
  },
  connect: async () => conn,
});

test("the order is same-origin-api, artifact-db, chatgpt, github, github-link, export-only", () => {
  assert.deepEqual(TRANSPORT_ORDER, ["same-origin-api", "artifact-db", "chatgpt", "github", "github-link", "export-only"]);
  assert.ok(ADAPTERS.includes(artifactDbAdapter));
});

test("detectTransport: nothing present is export-only", () => {
  assert.equal(detectTransport({ win: {} }), "export-only");
  assert.equal(detectTransport({}), "export-only");
});

test("detectTransport: claude.use selects the artifact db", () => {
  assert.equal(detectTransport({ win: { claude: { use: () => null } } }), "artifact-db");
  assert.equal(detectTransport({ win: { claude: {} } }), "export-only");
});

test("detectTransport follows the order, not the adapter list order", () => {
  const list = [fakeAdapter("github"), fakeAdapter("chatgpt")];
  assert.equal(detectTransport({}, list), "chatgpt");
  assert.equal(detectTransport({}, [fakeAdapter("chatgpt", { throws: true }), fakeAdapter("github")]), "github");
});

test("connectTransport falls through when a detected host does not connect", async () => {
  const list = [fakeAdapter("artifact-db", { conn: null }), fakeAdapter("github")];
  const conn = await connectTransport({}, list);
  assert.equal(conn.name, "github");
  assert.equal(typeof conn.forProject, "function");
});

test("connectTransport resolves null for export-only and never throws", async () => {
  assert.equal(await connectTransport({ win: {} }), null);
  const broken = { name: "chatgpt", detect: () => true, connect: async () => { throw new Error("x"); } };
  assert.equal(await connectTransport({}, [broken]), null);
});

test("artifact-db adapter keeps #22 behaviour: no write access means no channel", async () => {
  const db = { doc() {}, collection() {} };
  const claude = (canWrite) => ({ use: async (name) => (name === "db" ? db : { id: async () => "u1", can: async () => canWrite }) });
  assert.equal(await connectTransport({ win: { claude: claude(false) } }), null);
  const conn = await connectTransport({ win: { claude: claude(true) } });
  assert.equal(conn.name, "artifact-db");
  const sync = conn.forProject({ id: "p1" });
  for (const fn of ["write", "markRemoved", "onAcks", "status"]) assert.equal(typeof sync[fn], "function");
});
