// Pure helpers for POST /api/entries. No I/O, no @vercel/board: tested in tests/init/.

import { createHash } from "node:crypto";

export const KINDS = ["confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"];
export const ID_RE = /^[A-Za-z0-9_.~:@+-]{1,120}$/;
export const MAX_BODY_BYTES = 256 * 1024;
/** A Vercel Board message holds 10,000 characters; leave room for the readable line. */
export const MESSAGE_LIMIT = 9000;
export const PROJECT_THREAD = "_project";

/** JSON with sorted keys and no whitespace: the form that is hashed (`jq -cS`). */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export const sha256Hex = (text) => createHash("sha256").update(String(text)).digest("hex");

/**
 * Check one request before it touches the board.
 * The cookie that lets the viewer in is ambient, so require a JSON content type
 * (a cross-site form cannot send one) and a same-origin Origin / Sec-Fetch-Site.
 * `headers` is a Headers-like object with get().
 */
export function checkRequest(headers) {
  const type = String(headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("application/json")) return { ok: false, status: 415, error: "content_type" };
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return { ok: false, status: 403, error: "cross_site" };
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch {
      return { ok: false, status: 403, error: "origin" };
    }
    if (originHost !== host) return { ok: false, status: 403, error: "origin" };
  }
  return { ok: true };
}

/** Validate an entry document. Returns { ok, doc } or { ok: false, status, error }. */
export function validateEntry(doc, { projectId, now = Date.now() } = {}) {
  const bad = (error, status = 400) => ({ ok: false, status, error });
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return bad("not_an_object");
  if (typeof doc.id !== "string" || !ID_RE.test(doc.id) || doc.id === "." || doc.id === "..") return bad("bad_id");
  if (!KINDS.includes(doc.kind)) return bad("bad_kind");
  if (projectId && doc.projectId !== projectId) return bad("wrong_project", 403);
  if (typeof doc.at !== "string" || Number.isNaN(Date.parse(doc.at))) return bad("bad_at");
  if (Date.parse(doc.at) > now + 24 * 3600 * 1000) return bad("bad_at");
  if (doc.item !== undefined && (typeof doc.item !== "string" || !ID_RE.test(doc.item))) return bad("bad_item");
  const needs = { confirmations: ["item", "object"], answers: ["question", "choice"], decisions: ["item", "decision"], notes: ["item", "text"], attachments: ["item", "name"], statuses: ["item", "status"], revocations: ["target"], requests: ["type"] }[doc.kind] || [];
  for (const key of needs) if (doc[key] === undefined || doc[key] === null || doc[key] === "") return bad(`missing_${key}`);
  if (JSON.stringify(doc).length > MAX_BODY_BYTES) return bad("too_large", 413);
  return { ok: true, doc };
}

/** The thread an entry belongs to: its item id, or the project thread. */
export const threadKey = (doc) => (typeof doc.item === "string" && doc.item ? doc.item : PROJECT_THREAD);

/** Cut the big fields of an entry and keep their sha256, so it fits one message. */
export function compactEntry(doc, keep = 200) {
  const out = { ...doc, compact: true };
  const truncated = [];
  for (const key of Object.keys(doc)) {
    const value = doc[key];
    const text = typeof value === "string" ? value : canonicalJson(value);
    if (text.length <= 300 || ["id", "kind", "projectId", "at", "item"].includes(key)) continue;
    if (key === "object") {
      delete out.object;
      out.objectSha256 = sha256Hex(canonicalJson(value));
    } else if (typeof value === "string") {
      out[key] = value.slice(0, keep);
      out[`${key}Sha256`] = sha256Hex(value);
      truncated.push(key);
    } else {
      delete out[key];
      out[`${key}Sha256`] = sha256Hex(canonicalJson(value));
      truncated.push(key);
    }
  }
  if (truncated.length) out.truncated = truncated;
  return out;
}

const fenceFor = (text) => "`".repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((m) => m[0].length + 1)));

/** The first line a person reads in Vercel Board. */
export function readableLine(doc) {
  const bits = {
    confirmations: `confirmed ${doc.item}`,
    answers: `answered "${String(doc.choice ?? "").slice(0, 80)}"`,
    decisions: `decided "${String(doc.decision ?? "").slice(0, 80)}" on ${doc.item}`,
    notes: `noted on ${doc.item}: ${String(doc.text ?? "").slice(0, 120)}`,
    attachments: `attached ${String(doc.name ?? "").slice(0, 80)} to ${doc.item}`,
    statuses: `marked ${doc.item} ${doc.status}`,
    revocations: `revoked ${doc.target}`,
    routingOverrides: "changed model routing",
    requests: `asked for a new ${doc.type}`,
  }[doc.kind];
  return `Decision board: ${bits} (\`${doc.kind}\` \`${doc.id}\`)`.replace(/\s+/g, " ");
}

/** The reply posted in the thread: readable line, then the fenced JSON entry. */
export function entryMessage(doc) {
  let body = doc;
  let json = JSON.stringify(body, null, 2);
  if (json.length > MESSAGE_LIMIT) {
    body = compactEntry(doc);
    json = JSON.stringify(body, null, 2);
  }
  if (json.length > MESSAGE_LIMIT) {
    body = compactEntry(doc, 40);
    json = JSON.stringify(body, null, 2);
  }
  const fence = fenceFor(json);
  return `${readableLine(doc)}\n\n${fence}json\n${json}\n${fence}\n`;
}

/** The document inside an entry message, or null. Agents and the inbox script use it. */
export function parseEntryMessage(text) {
  const match = String(text || "").match(/\n(`{3,})json\n([\s\S]*?)\n\1/);
  if (!match || !String(text).startsWith("Decision board:")) return null;
  try {
    const doc = JSON.parse(match[2]);
    return doc && typeof doc === "object" && !Array.isArray(doc) ? doc : null;
  } catch {
    return null;
  }
}

export const threadIdempotencyKey = (projectId, key) => `db-thread-${projectId}-${key}`.slice(0, 200);
export const entryIdempotencyKey = (projectId, id) => `db-entry-${projectId}-${id}`.slice(0, 200);
