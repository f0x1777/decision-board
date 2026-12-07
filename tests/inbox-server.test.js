import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseArgs, startInboxServer, validId } from "../scripts/inbox-server.mjs";

const TOKEN = "t".repeat(32);

async function withServer(fn, opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "db-inbox-"));
  const { server, port } = await startInboxServer({ port: 0, dir, token: TOKEN, now: () => "2026-12-06T12:00:00.000Z", ...opts });
  try {
    await fn({ port, dir });
  } finally {
    await new Promise((r) => server.close(r));
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Raw http so tests control Host and every header (fetch forbids some). */
function call(port, method, path, { headers = {}, body, auth = true } = {}) {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body);
    const req = request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...(auth ? { Authorization: `Bearer ${TOKEN}` } : {}),
          ...(text ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, json: data ? JSON.parse(data) : null }));
      },
    );
    req.on("error", reject);
    if (text) req.write(text);
    req.end();
  });
}

test("binds 127.0.0.1 only and answers /health without a token", async () => {
  await withServer(async ({ port }) => {
    const res = await call(port, "GET", "/health", { auth: false });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json, { ok: true, service: "decision-board-inbox", version: 1 });
  });
  const { server } = await startInboxServer({ port: 0, dir: mkdtempSync(join(tmpdir(), "db-inbox-")), token: TOKEN });
  assert.equal(server.address().address, "127.0.0.1");
  await new Promise((r) => server.close(r));
});

test("every /inbox call needs the exact bearer token", async () => {
  await withServer(async ({ port }) => {
    assert.equal((await call(port, "GET", "/inbox/p1", { auth: false })).status, 401);
    assert.equal((await call(port, "GET", "/inbox/p1", { auth: false, headers: { Authorization: "Bearer wrong" } })).status, 401);
    assert.equal((await call(port, "GET", "/inbox/p1", { auth: false, headers: { Authorization: `Bearer ${TOKEN}x` } })).status, 401);
    assert.equal((await call(port, "POST", "/inbox/p1/answers", { auth: false, body: { id: "a-1" } })).status, 401);
    assert.equal((await call(port, "GET", "/inbox/p1")).status, 200);
  });
});

test("POST stores one file per entry, append-only, idempotent on retry", async () => {
  await withServer(async ({ port, dir }) => {
    const entry = { id: "a-1", question: "q1", choice: "a", at: "2026-12-06T11:00:00Z", ackAt: "forged" };
    const first = await call(port, "POST", "/inbox/demo/answers", { body: entry });
    assert.equal(first.status, 201);
    const file = join(dir, "demo", "answers", "a-1.json");
    const stored = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(stored.kind, "answers");
    assert.equal(stored.projectId, "demo");
    assert.equal(stored.receivedAt, "2026-12-06T12:00:00.000Z");
    assert.equal(stored.ackAt, undefined, "the page cannot pre-ack");
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: entry })).status, 200);
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: { ...entry, choice: "b" } })).status, 409);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).choice, "a");
    const list = await call(port, "GET", "/inbox/demo/answers");
    assert.equal(list.json.length, 1);
    const all = await call(port, "GET", "/inbox/demo");
    assert.equal(all.json.answers.length, 1);
    assert.deepEqual(all.json.decisions, []);
  });
});

test("ids outside [A-Za-z0-9_.~:@+-] are rejected, never rewritten", async () => {
  assert.equal(validId("c-1.x~y:z@w+v_u"), true);
  for (const bad of ["", ".", "..", "a/b", "a b", "a%2Fb", "x".repeat(121), "é", "a\\b"]) assert.equal(validId(bad), false, bad);
  await withServer(async ({ port, dir }) => {
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: { id: "../../evil" } })).status, 400);
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: { id: ".." } })).status, 400);
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: { id: 7 } })).status, 400);
    assert.equal((await call(port, "POST", "/inbox/..%2F..%2Fetc/answers", { body: { id: "a" } })).status, 400);
    assert.equal((await call(port, "POST", "/inbox/demo/secrets", { body: { id: "a" } })).status, 400);
    assert.equal((await call(port, "GET", "/inbox/demo/answers/..")).status, 400);
    assert.equal((await call(port, "GET", "/inbox/demo/answers/%2e%2e")).status, 400);
    assert.equal((await call(port, "POST", "/inbox/demo/answers", { body: "[1]" })).status, 400);
    assert.equal(existsSync(join(dir, "evil.json")), false);
  });
});

test("PATCH acks an entry and accepts only ackAt, ackBy and removedAt", async () => {
  await withServer(async ({ port }) => {
    await call(port, "POST", "/inbox/demo/decisions", { body: { id: "d-1", item: "D-1", decision: "go" } });
    assert.equal((await call(port, "PATCH", "/inbox/demo/decisions/d-1", { body: { decision: "stop" } })).status, 400);
    assert.equal((await call(port, "PATCH", "/inbox/demo/decisions/d-1", { body: { ackAt: "nope" } })).status, 400);
    assert.equal((await call(port, "PATCH", "/inbox/demo/decisions/d-9", { body: { ackBy: "agent" } })).status, 404);
    const res = await call(port, "PATCH", "/inbox/demo/decisions/d-1", { body: { ackBy: "agent-1" } });
    assert.equal(res.status, 200);
    assert.equal(res.json.ackAt, "2026-12-06T12:00:00.000Z");
    assert.equal(res.json.ackBy, "agent-1");
    assert.equal(res.json.decision, "go");
    const one = await call(port, "GET", "/inbox/demo/decisions/d-1");
    assert.equal(one.json.ackBy, "agent-1");
  });
});

test("CORS echoes the origin and answers the Private Network Access preflight", async () => {
  await withServer(async ({ port }) => {
    const pre = await call(port, "OPTIONS", "/inbox/demo/answers", {
      auth: false,
      headers: {
        Origin: "https://example.github.io",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization, content-type",
        "Access-Control-Request-Private-Network": "true",
      },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers["access-control-allow-origin"], "https://example.github.io");
    assert.equal(pre.headers["access-control-allow-private-network"], "true");
    assert.match(pre.headers["access-control-allow-headers"], /Authorization/);
    assert.match(pre.headers["access-control-allow-methods"], /PATCH/);
    assert.equal(pre.headers.vary, "Origin");
    const plain = await call(port, "OPTIONS", "/inbox/demo/answers", { auth: false, headers: { Origin: "null" } });
    assert.equal(plain.headers["access-control-allow-origin"], "null", "file:// pages send Origin: null");
    assert.equal(plain.headers["access-control-allow-private-network"], undefined);
    const get = await call(port, "GET", "/health", { auth: false, headers: { Origin: "http://localhost:8000" } });
    assert.equal(get.headers["access-control-allow-origin"], "http://localhost:8000");
  });
});

test("--origin restricts which pages may call; a foreign Host is refused (DNS rebinding)", async () => {
  await withServer(
    async ({ port }) => {
      assert.equal((await call(port, "GET", "/inbox/demo", { headers: { Origin: "https://evil.test" } })).status, 403);
      const ok = await call(port, "GET", "/inbox/demo", { headers: { Origin: "https://you.github.io" } });
      assert.equal(ok.status, 200);
      assert.equal((await call(port, "GET", "/health", { auth: false, headers: { Host: `evil.test:${port}` } })).status, 421);
      assert.equal((await call(port, "GET", "/health", { auth: false, headers: { Host: `localhost:${port}` } })).status, 200);
    },
    { allowedOrigins: ["https://you.github.io"] },
  );
});

test("parseArgs reads the documented flags", () => {
  assert.deepEqual(parseArgs(["--port", "4777", "--dir", ".decision-board/inbox", "--origin", "https://a.b"]).allowedOrigins, ["https://a.b"]);
  assert.throws(() => parseArgs(["--port", "x"]));
  assert.throws(() => parseArgs(["--nope"]));
});

test("the server accepts status marks like every other kind the page syncs", async () => {
  await withServer(async ({ port, dir }) => {
    const entry = { id: "s-1", item: "PLT-18", status: "done", at: "2026-12-06T11:00:00Z" };
    assert.equal((await call(port, "POST", "/inbox/demo/statuses", { body: entry })).status, 201);
    assert.equal(JSON.parse(readFileSync(join(dir, "demo", "statuses", "s-1.json"), "utf8")).kind, "statuses");
    assert.equal((await call(port, "GET", "/inbox/demo/statuses")).json.length, 1);
    assert.equal((await call(port, "GET", "/inbox/demo")).json.statuses.length, 1);
  });
});
