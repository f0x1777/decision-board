#!/usr/bin/env node
// Local inbox for Decision Board answers. Node built-ins only.
//
//   node scripts/inbox-server.mjs --port 4777 --dir .decision-board/inbox
//
// The page POSTs each answer here; the agent reads the files (or GETs them)
// and acks with PATCH. Binds 127.0.0.1 only. Every /inbox call needs the
// token printed at start (or passed with --token / DECISION_BOARD_INBOX_TOKEN).
//
// Routes (all JSON):
//   GET   /health                                 no token; {ok, service, version}
//   POST  /inbox/<projectId>/<kind>               store one entry (body.id), append-only
//   GET   /inbox/<projectId>                      {<kind>: [entries]} for every kind
//   GET   /inbox/<projectId>/<kind>               [entries]
//   GET   /inbox/<projectId>/<kind>/<entryId>     one entry
//   PATCH /inbox/<projectId>/<kind>/<entryId>     merge ackAt/ackBy (agent) or removedAt (page)
//
// Files: <dir>/<projectId>/<kind>/<entryId>.json

import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SERVICE = "decision-board-inbox";
export const VERSION = 1;
export const DEFAULT_PORT = 4777;
export const DEFAULT_DIR = ".decision-board/inbox";
export const KINDS = ["confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"];
export const MAX_BODY_BYTES = 256 * 1024;

const ID_RE = /^[A-Za-z0-9_.~:@+-]{1,120}$/;
const PATCH_FIELDS = new Set(["ackAt", "ackBy", "removedAt"]);
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Accept an id segment only as-is: no rewriting, no `.`/`..`. */
export function validId(value) {
  return typeof value === "string" && ID_RE.test(value) && value !== "." && value !== "..";
}

function tokenMatches(expected, header) {
  const match = /^Bearer\s+(\S+)$/i.exec(header || "");
  if (!match) return false;
  const a = Buffer.from(match[1]);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Same-host check against DNS rebinding: only loopback names on our port. */
function hostAllowed(hostHeader, port) {
  if (!hostHeader) return false;
  const m = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(hostHeader.toLowerCase());
  if (!m) return false;
  return LOOPBACK_HOSTS.has(m[1]) && (!m[2] || Number(m[2]) === port);
}

function originAllowed(origin, allowedOrigins) {
  if (!origin) return true; // curl, the agent, same-process tests
  if (!allowedOrigins || !allowedOrigins.length) return true; // the token is the gate
  return allowedOrigins.includes(origin);
}

function corsHeaders(req, allowedOrigins) {
  const origin = req.headers.origin;
  const headers = { Vary: "Origin" };
  if (origin && originAllowed(origin, allowedOrigins)) {
    headers["Access-Control-Allow-Origin"] = origin; // echo, includes "null" for file://
    headers["Access-Control-Expose-Headers"] = "Content-Type";
  }
  return headers;
}

function send(res, status, body, extra = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function parseJson(req) {
  const raw = await readBody(req);
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value;
  } catch {
    throw Object.assign(new Error("Body must be a JSON object"), { status: 400 });
  }
}

async function readEntry(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

async function listKind(dir, projectId, kind) {
  const folder = join(dir, projectId, kind);
  let names = [];
  try {
    names = await readdir(folder);
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const out = [];
  for (const name of names.sort()) {
    if (!name.endsWith(".json") || !validId(name.slice(0, -5))) continue;
    const entry = await readEntry(join(folder, name));
    if (entry) out.push(entry);
  }
  return out;
}

async function writeAtomic(file, value) {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  await rename(tmp, file);
}

/**
 * Build the request handler. Exported for tests; `startInboxServer` binds it.
 * `now` is injectable so tests get stable timestamps.
 */
export function createInboxHandler({ dir, token, port, allowedOrigins = [], now = () => new Date().toISOString() }) {
  if (!token || token.length < 16) throw new Error("A token of at least 16 characters is required");
  const root = resolve(dir);
  // One write at a time per file so a PATCH cannot lose a concurrent PATCH.
  const chains = new Map();
  function serial(key, task) {
    const prev = chains.get(key) || Promise.resolve();
    const next = prev.then(task, task);
    chains.set(key, next.catch(() => {}));
    return next;
  }

  return async function handle(req, res) {
    const cors = corsHeaders(req, allowedOrigins);
    const boundPort = port ?? req.socket.localPort;
    if (!hostAllowed(req.headers.host, boundPort)) return send(res, 421, { error: "host_not_allowed" });
    if (!originAllowed(req.headers.origin, allowedOrigins)) return send(res, 403, { error: "origin_not_allowed" }, { Vary: "Origin" });

    if (req.method === "OPTIONS") {
      const headers = {
        ...cors,
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "600",
      };
      // Private Network Access preflight (Chromium): an https page asking for loopback.
      if (req.headers["access-control-request-private-network"] === "true") {
        headers["Access-Control-Allow-Private-Network"] = "true";
      }
      res.writeHead(204, headers);
      return res.end();
    }

    // Split the raw path: URL parsing would resolve `..` before validation.
    const pathname = String(req.url || "").split("?")[0];
    if (!pathname.startsWith("/")) return send(res, 400, { error: "bad_url" }, cors);
    const parts = pathname.split("/").filter(Boolean).map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return "\u0000";
      }
    });

    if (req.method === "GET" && pathname === "/health") {
      return send(res, 200, { ok: true, service: SERVICE, version: VERSION }, cors);
    }
    if (parts[0] !== "inbox") return send(res, 404, { error: "not_found" }, cors);
    if (!tokenMatches(token, req.headers.authorization)) return send(res, 401, { error: "unauthorized" }, cors);

    const [, projectId, kind, entryId, extra] = parts;
    if (extra !== undefined || !projectId) return send(res, 404, { error: "not_found" }, cors);
    if (kind !== undefined && entryId !== undefined && !validId(entryId)) return send(res, 400, { error: "invalid_entry_id" }, cors);
    if (!validId(projectId)) return send(res, 400, { error: "invalid_project_id" }, cors);
    if (kind !== undefined && !KINDS.includes(kind)) return send(res, 400, { error: "invalid_kind" }, cors);
    if (entryId !== undefined && !validId(entryId)) return send(res, 400, { error: "invalid_entry_id" }, cors);

    try {
      if (req.method === "GET") {
        if (kind === undefined) {
          const all = {};
          for (const k of KINDS) all[k] = await listKind(root, projectId, k);
          return send(res, 200, all, cors);
        }
        if (entryId === undefined) return send(res, 200, await listKind(root, projectId, kind), cors);
        const entry = await readEntry(join(root, projectId, kind, `${entryId}.json`));
        return entry ? send(res, 200, entry, cors) : send(res, 404, { error: "not_found" }, cors);
      }

      if (req.method === "POST" && kind !== undefined && entryId === undefined) {
        const body = await parseJson(req);
        if (!validId(body.id)) return send(res, 400, { error: "invalid_entry_id" }, cors);
        const entry = { ...body, kind, projectId, receivedAt: now() };
        delete entry.ackAt;
        delete entry.ackBy;
        const folder = join(root, projectId, kind);
        const file = join(folder, `${body.id}.json`);
        return await serial(file, async () => {
          await mkdir(folder, { recursive: true });
          try {
            await writeFile(file, JSON.stringify(entry, null, 2) + "\n", { flag: "wx" });
            return send(res, 201, { ok: true, id: body.id }, cors);
          } catch (err) {
            if (err.code !== "EEXIST") throw err;
            // Append-only: a retry of the same entry is fine, a different body is not.
            const prev = await readEntry(file);
            const same = prev && JSON.stringify(stripServerFields(prev)) === JSON.stringify(stripServerFields(entry));
            return same ? send(res, 200, { ok: true, id: body.id, duplicate: true }, cors) : send(res, 409, { error: "exists" }, cors);
          }
        });
      }

      if (req.method === "PATCH" && entryId !== undefined) {
        const body = await parseJson(req);
        const keys = Object.keys(body);
        if (!keys.length || keys.some((k) => !PATCH_FIELDS.has(k))) return send(res, 400, { error: "only_ackAt_ackBy_removedAt" }, cors);
        const patch = {};
        if ("ackBy" in body || "ackAt" in body) {
          if ("ackAt" in body && (typeof body.ackAt !== "string" || Number.isNaN(new Date(body.ackAt).getTime()))) {
            return send(res, 400, { error: "invalid_ackAt" }, cors);
          }
          patch.ackAt = body.ackAt || now();
          patch.ackBy = typeof body.ackBy === "string" ? body.ackBy.slice(0, 120) : "";
        }
        if ("removedAt" in body) patch.removedAt = now();
        const file = join(root, projectId, kind, `${entryId}.json`);
        return await serial(file, async () => {
          const prev = await readEntry(file);
          if (!prev) return send(res, 404, { error: "not_found" }, cors);
          const next = { ...prev, ...patch };
          await writeAtomic(file, next);
          return send(res, 200, next, cors);
        });
      }

      return send(res, 405, { error: "method_not_allowed" }, cors);
    } catch (err) {
      if (err.status) return send(res, err.status, { error: err.message }, cors);
      return send(res, 500, { error: "internal" }, cors);
    }
  };
}

function stripServerFields(entry) {
  // writtenAt changes on a client retry; it is not part of the answer.
  const { receivedAt, writtenAt, ackAt, ackBy, removedAt, ...rest } = entry || {};
  return rest;
}

/** Start listening on 127.0.0.1. Resolves { server, port, token, url }. `port: 0` picks a free port. */
export function startInboxServer({ port = DEFAULT_PORT, dir = DEFAULT_DIR, token = randomBytes(24).toString("base64url"), allowedOrigins = [], now } = {}) {
  return new Promise((resolveStart, reject) => {
    let handler = null;
    const server = createServer((req, res) => handler(req, res));
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const bound = server.address().port;
      handler = createInboxHandler({ dir, token, port: bound, allowedOrigins, now });
      resolveStart({ server, port: bound, token, url: `http://127.0.0.1:${bound}` });
    });
  });
}

export function parseArgs(argv) {
  const opts = { port: DEFAULT_PORT, dir: DEFAULT_DIR, allowedOrigins: [], token: process.env.DECISION_BOARD_INBOX_TOKEN || undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`${arg} needs a value`);
      i += 1;
      return v;
    };
    if (arg === "--port") opts.port = Number(value());
    else if (arg === "--dir") opts.dir = value();
    else if (arg === "--origin") opts.allowedOrigins.push(value());
    else if (arg === "--token") opts.token = value();
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else throw new Error(`Unknown argument ${arg}`);
  }
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) throw new Error("--port must be 0-65535");
  return opts;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(2);
  }
  if (opts.help) {
    console.log("node scripts/inbox-server.mjs [--port 4777] [--dir .decision-board/inbox] [--origin https://you.github.io]... [--token T]");
    process.exit(0);
  }
  const { url, token } = await startInboxServer(opts);
  console.log(`Decision Board inbox on ${url} (127.0.0.1 only)`);
  console.log(`Entries go to ${resolve(opts.dir)}`);
  console.log(`Token (paste it into the board once): ${token}`);
  if (opts.allowedOrigins.length) console.log(`Allowed origins: ${opts.allowedOrigins.join(", ")}`);
}
