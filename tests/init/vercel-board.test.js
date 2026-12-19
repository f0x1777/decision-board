import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { KINDS, MAX_BODY_BYTES, MESSAGE_LIMIT, canonicalJson, checkRequest, compactEntry, entryMessage, parseEntryMessage, readableLine, sha256Hex, threadKey, validateEntry } from "../../templates/vercel-board/lib/entries.mjs";
import { collectAcks, parseAckMessage } from "../../templates/vercel-board/lib/acks.mjs";
import { ackText, classifyThread, nextCursor, rootForEntry, sortNew } from "../../templates/vercel-board/scripts/vboard-lib.mjs";
import { SYNC_KINDS, entryDocument } from "../../src/dbsync.js";
import { objectSha256 } from "../../src/ghlink.js";

const doc = (extra = {}) => entryDocument("answers", { id: "a-1", at: "2026-12-19T10:00:00Z", question: "q", choice: "yes", ...extra }, { projectId: "p", by: null, writtenAt: "2026-12-19T10:00:01Z" });
const NOW = Date.parse("2026-12-19T12:00:00Z");
const headers = (o) => ({ get: (k) => o[k.toLowerCase()] ?? null });

test("kinds match the page", () => assert.deepEqual(KINDS, SYNC_KINDS));

test("validateEntry accepts what the page sends and rejects bad shapes", () => {
  assert.equal(validateEntry(doc(), { projectId: "p", now: NOW }).ok, true);
  const bad = (d, error, status = 400, opts = { projectId: "p", now: NOW }) => assert.deepEqual(validateEntry(d, opts), { ok: false, status, error });
  bad(null, "not_an_object");
  bad([], "not_an_object");
  bad(doc({ id: "a b" }), "bad_id");
  bad(doc({ id: ".." }), "bad_id");
  bad({ ...doc(), kind: "nope" }, "bad_kind");
  bad({ ...doc(), projectId: "other" }, "wrong_project", 403);
  bad(doc({ at: "yesterday" }), "bad_at");
  bad(doc({ at: "2030-01-01T00:00:00Z" }), "bad_at");
  bad(doc({ item: "x y" }), "bad_item");
  bad(doc({ choice: "" }), "missing_choice");
  bad(doc({ text: "x".repeat(MAX_BODY_BYTES) }), "too_large", 413);
});

test("each kind needs its own fields", () => {
  const base = { id: "e", at: "2026-12-19T10:00:00Z", projectId: "p" };
  const ok = (kind, extra) => validateEntry({ ...base, kind, ...extra }, { projectId: "p", now: NOW }).ok;
  assert.ok(ok("confirmations", { item: "I-1", object: { a: 1 } }));
  assert.ok(!ok("confirmations", { item: "I-1" }));
  assert.ok(ok("notes", { item: "I-1", text: "hi" }));
  assert.ok(ok("revocations", { target: "e0" }));
  assert.ok(!ok("requests", {}));
  assert.ok(ok("routingOverrides", {}));
});

test("checkRequest requires JSON and same-origin", () => {
  const good = { "content-type": "application/json", host: "b.example", origin: "https://b.example", "sec-fetch-site": "same-origin" };
  assert.equal(checkRequest(headers(good)).ok, true);
  assert.equal(checkRequest(headers({ ...good, "content-type": "text/plain" })).status, 415);
  assert.equal(checkRequest(headers({ ...good, "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal(checkRequest(headers({ ...good, origin: "https://evil.example" })).status, 403);
  assert.equal(checkRequest(headers({ ...good, origin: "not a url" })).status, 403);
  assert.equal(checkRequest(headers({ "content-type": "application/json", host: "b.example" })).ok, true);
});

test("thread key is the item, else the project thread", () => {
  assert.equal(threadKey({ item: "I-1" }), "I-1");
  assert.equal(threadKey({}), "_project");
});

test("entryMessage round-trips and keeps a readable first line", () => {
  const d = doc({ item: "I-1", note: "has ``` fences" });
  const text = entryMessage(d);
  assert.match(text.split("\n")[0], /^Decision board: answered "yes"/);
  assert.deepEqual(parseEntryMessage(text), d);
  assert.equal(parseEntryMessage("hello"), null);
  assert.ok(readableLine({ kind: "statuses", item: "I-1", status: "done", id: "s" }).includes("marked I-1 done"));
});

test("a big confirmation is sent compact with the same hash the page uses", async () => {
  const object = { rows: Array.from({ length: 800 }, (_, i) => ({ i, v: "x".repeat(20) })) };
  const d = entryDocument("confirmations", { id: "c-1", at: "2026-12-19T10:00:00Z", item: "I-1", object }, { projectId: "p", by: null, writtenAt: "2026-12-19T10:00:01Z" });
  const text = entryMessage(d);
  assert.ok(text.length <= 10000);
  const got = parseEntryMessage(text);
  assert.equal(got.compact, true);
  assert.equal(got.object, undefined);
  assert.equal(got.objectSha256, await objectSha256(object));
  assert.equal(got.objectSha256, sha256Hex(canonicalJson(object)));
});

test("compactEntry cuts long strings and records their hash", () => {
  const long = "y".repeat(2000);
  const c = compactEntry({ id: "n", kind: "notes", projectId: "p", at: "2026-12-19T10:00:00Z", item: "I", text: long });
  assert.equal(c.text.length, 200);
  assert.equal(c.textSha256, sha256Hex(long));
  assert.deepEqual(c.truncated, ["text"]);
  assert.ok(entryMessage({ ...doc(), text: "z".repeat(MESSAGE_LIMIT * 2) }).length <= 10000);
});

const msg = (text, extra = {}) => ({ id: "m", text, createdAt: "2026-12-19T11:00:00Z", author: { handle: "ada/fx", name: "fx" }, ...extra });

test("parseAckMessage reads the first line, the note and the author", () => {
  assert.deepEqual(parseAckMessage(msg("ack a-1")), { id: "a-1", at: "2026-12-19T11:00:00Z", by: "fx", text: "" });
  assert.deepEqual(parseAckMessage(msg("ack a-1 by run-7\nclosed it\nbye")), { id: "a-1", at: "2026-12-19T11:00:00Z", by: "run-7", text: "closed it\nbye" });
  assert.equal(parseAckMessage(msg("please ack a-1")), null);
  assert.equal(parseAckMessage(msg("ack a b")), null);
  assert.equal(parseAckMessage(msg("ack a-1", { author: { handle: "vercel:project:prj_1:production+decision-board" } })), null);
  assert.equal(parseAckMessage(msg("ack a-1", { deleted: true })), null);
  assert.equal(parseAckMessage(msg("ack a-1", { createdAt: "nope" })), null);
  assert.equal(parseAckMessage(msg("Decision board: x\nack a-1")), null);
});

test("collectAcks keeps the first ack per entry and truncates the note", () => {
  const out = collectAcks([msg("ack a-1 by one"), msg("ack a-1 by two"), msg("ack a-2\n" + "n".repeat(900)), msg("hello")]);
  assert.deepEqual(Object.keys(out), ["a-1", "a-2"]);
  assert.equal(out["a-1"].by, "one");
  assert.equal(out["a-2"].text.length, 500);
  assert.deepEqual(collectAcks(null), {});
});

const dep = { handle: "vercel:project:prj_1:production+decision-board" };
test("classifyThread separates entries, human replies and other agents' acks", () => {
  const entry = doc({ item: "I-1" });
  const thread = {
    message: { id: "root", labels: { "db-item": "I-1", "db-project": "p" } },
    replies: [
      { id: "m1", text: entryMessage(entry), createdAt: "2026-12-19T10:00:02Z", author: dep },
      { id: "m2", text: "please also check X", createdAt: "2026-12-19T10:05:00Z", author: { handle: "ada" } },
      { id: "m3", text: "ack a-1 by run", createdAt: "2026-12-19T10:06:00Z", author: { handle: "ada/fx" } },
      { id: "m4", text: "Decision board: junk", createdAt: "2026-12-19T10:07:00Z", author: dep },
      { id: "m5", text: "old", createdAt: "2026-12-19T09:00:00Z", author: { handle: "ada" } },
    ],
  };
  const got = classifyThread(thread, new Set(["m5"]));
  assert.equal(got.entries.length, 1);
  assert.equal(got.entries[0].item, "I-1");
  assert.equal(got.entries[0].entry.id, "a-1");
  assert.deepEqual(got.replies.map((r) => r.message), ["m2"]);
  assert.deepEqual(classifyThread({}, new Set()), { entries: [], replies: [] });
});

test("sortNew orders oldest first and nextCursor caps the set", () => {
  const s = sortNew({ entries: [{ entry: { at: "2026-12-19T10:00:00Z" } }, { entry: { at: "2026-12-19T09:00:00Z" } }], replies: [] });
  assert.equal(s.entries[0].entry.at, "2026-12-19T09:00:00Z");
  const ids = nextCursor(new Set(["a", "b"]), ["b", "c"], 2);
  assert.deepEqual(ids, ["b", "c"]);
});

test("ackText and rootForEntry", () => {
  assert.equal(ackText("a-1"), "ack a-1");
  assert.equal(ackText("a-1", { by: "run 1", note: "ok" }), "ack a-1 by run 1\nok");
  assert.equal(rootForEntry({ threads: [{ message: { id: "x", labels: {} } }, { message: { id: "root", labels: { "db-project": "p" } } }] }), "root");
  assert.equal(rootForEntry({ threads: [] }), null);
  // a note cannot forge an ack: only the first line counts
  assert.equal(parseAckMessage(msg(ackText("a-1", { note: "ack evil" }))).id, "a-1");
});

test("the template ships a SHA-free, dependency-light package", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../templates/vercel-board/package.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["@vercel/board", "next", "react", "react-dom"]);
});
