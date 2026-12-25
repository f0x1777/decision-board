import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import test from "node:test";
import { artClock, confirmDocument, confirmOf, confirmText, deadlineMs, deadlineText, paraVos, respondidos, sendConfirmation, sha256Hex } from "../src/confirmbtn.js";

const item = { id: "CO-X", kind: "task", needs: "you", status: "todo", confirm: { pkg: "pkg-x-1", object: "npm run thing -- --apply" } };

test("confirmOf accepts only a well-formed pkg and object", () => {
  assert.deepEqual(confirmOf(item), item.confirm);
  for (const c of [null, [], {}, { pkg: "a b", object: "x" }, { pkg: "p", object: "" }, { pkg: "p", object: "  " }, { pkg: "p", object: 3 }, { pkg: "p".repeat(121), object: "x" }, { pkg: "p", object: "x".repeat(6001) }]) assert.equal(confirmOf({ confirm: c }), null, JSON.stringify(c)?.slice(0, 40));
});

test("the document carries the exact phrase, the pkg, the object and its sha256", async () => {
  const doc = await confirmDocument(item, { id: "cf-1", at: "2026-12-20T15:00:00Z", projectId: "licitar", subtle: webcrypto.subtle });
  assert.equal(doc.text, "Confirmo tal cual pkg-x-1");
  assert.equal(doc.text, confirmText("pkg-x-1"));
  assert.equal(doc.kind, "confirmations");
  assert.equal(doc.item, "CO-X");
  assert.equal(doc.confirmedPkg, "pkg-x-1");
  assert.equal(doc.confirmedObject, item.confirm.object);
  assert.equal(doc.confirmedObjectSha256, await sha256Hex(item.confirm.object, webcrypto.subtle));
  assert.match(doc.confirmedObjectSha256, /^[0-9a-f]{64}$/);
  await assert.rejects(confirmDocument({ id: "N" }, { id: "x", at: "t", subtle: webcrypto.subtle }));
});

test("sendConfirmation posts same-origin and reports a failure instead of success", async () => {
  const calls = [];
  const ok = await sendConfirmation("/api", { id: "a" }, async (url, init) => (calls.push({ url, init }), { ok: true, status: 200 }));
  assert.deepEqual(ok, { ok: true });
  assert.equal(calls[0].url, "/api/entries");
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.headers.authorization, undefined);
  const bad = await sendConfirmation("/api", {}, async () => ({ ok: false, status: 502, json: async () => ({ error: "board unavailable" }) }));
  assert.equal(bad.ok, false);
  assert.match(bad.error, /502.*board unavailable/);
  const down = await sendConfirmation("/api", {}, async () => { throw new Error("offline"); });
  assert.deepEqual(down, { ok: false, error: "offline" });
});

test("a 405 (a static host) is flagged as the wrong host, not as a retryable error", async () => {
  const r = await sendConfirmation("/api", {}, async () => ({ ok: false, status: 405, json: async () => ({}) }));
  assert.deepEqual(r, { ok: false, wrongHost: true, error: "HTTP 405" });
});

test("times read in Buenos Aires", () => {
  assert.equal(artClock("2026-12-20T18:05:00Z"), "15:05");
  const now = new Date("2026-12-20T12:00:00Z");
  assert.equal(deadlineText({ deadline: "20/12 18:00Z" }, now), "Dec 20 15:00 ART");
  assert.equal(deadlineText({ deadline: "antes de #7605", due: "2026-12-21" }, now), "antes de #7605");
  assert.equal(deadlineText({ due: "2026-12-21" }, now), "Dec 21");
  assert.equal(deadlineText({ deadline: "20/12 18:00Z" }, now, "UTC"), "Dec 20 18:00 UTC");
});

test("paraVos keeps needs=you only, soonest deadline first, no deadline last", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const items = [
    { id: "C", needs: "you", status: "todo" },
    { id: "B", needs: "you", status: "todo", deadline: "21/12 10:00Z" },
    { id: "A", needs: "you", status: "todo", deadline: "20/12 18:00Z" },
    { id: "D", needs: "agent", status: "todo", deadline: "20/12 01:00Z" },
    { id: "E", needs: "you", status: "done", deadline: "20/12 01:00Z" },
  ];
  assert.deepEqual(paraVos(items, now).map((i) => i.id), ["A", "B", "C"]);
  assert.equal(deadlineMs({ deadline: "sin plazo" }), null);
});

test("respondidos: an answer newer than the ask, and the operator no longer owes anything", () => {
  const items = [
    { id: "1", needs: "agent", askedAt: "2026-12-20T01:00:00Z", lastAnswer: { at: "2026-12-20T02:00:00Z", text: "ok" } },
    { id: "2", needs: "you", askedAt: "2026-12-20T01:00:00Z", lastAnswer: { at: "2026-12-20T02:00:00Z", text: "ok" } },
    { id: "3", needs: "agent", askedAt: "2026-12-20T03:00:00Z", lastAnswer: { at: "2026-12-20T02:00:00Z", text: "old" } },
    { id: "4", needs: "agent", askedAt: "2026-12-20T01:00:00Z", lastAnswer: { at: "2026-12-20T05:00:00Z", text: "new" } },
  ];
  assert.deepEqual(respondidos(items).map((i) => i.id), ["4", "1"]);
});
