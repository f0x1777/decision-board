import assert from "node:assert/strict";
import test from "node:test";
import { jsonEqual, safeUrl } from "../src/model.js";
import {
  ATTACH_FILE_CAP,
  ATTACH_TOTAL_CAP,
  artifactBackend,
  artifactKeyAllowed,
  attachmentRefusal,
  buildExport,
  classifyFile,
  createLocalStore,
  emptyOverlay,
  firstWorkingBackend,
  formatExport,
  githubNewIssueUrl,
  githubRepoTarget,
  localBackend,
  memoryBackend,
  overlayKey,
  parseOverlay,
  resolveState,
  unwrapStorageValue,
} from "../src/store.js";

const AT = "2026-12-06T12:00:00.000Z";

function board() {
  return {
    version: 1,
    project: { id: "quarry", name: "Quarry", operator: "you", repo: "https://git.example.org/quarry/quarry" },
    currentSprint: "s",
    sprints: [{ id: "s", name: "December", start: "2026-12-01", length: 2 }],
    lanes: [],
    people: [{ id: "you", name: "You", kind: "human" }],
    items: [
      { id: "DAT-7", kind: "confirm", title: "Run the batch", status: "todo", sprint: "s", package: "pkg-1" },
      { id: "WEB-9", kind: "decision", title: "Pick a layout", status: "todo", sprint: "s", question: "q-web-9", needs: "you" },
    ],
    packages: [
      {
        id: "pkg-1",
        item: "DAT-7",
        what: "Run it",
        changes: "Rows update",
        irreversible: "The batch writes.",
        undo: "Restore the backup.",
        object: { database: "prod", n: 1, nested: { a: true } },
      },
    ],
    questions: [
      {
        id: "q-web-9",
        item: "WEB-9",
        prompt: "Which layout?",
        options: [
          { id: "A", label: "List" },
          { id: "B", label: "Board" },
        ],
      },
    ],
    activity: [],
  };
}

function jsonResponse(body, ok = true) {
  return { ok, status: ok ? 200 : 404, async json() { return body; } };
}

function fakeLocal(initial = {}) {
  const data = { ...initial };
  const calls = [];
  return {
    calls,
    data,
    getItem(k) {
      calls.push(["get", k]);
      if (Object.prototype.hasOwnProperty.call(data, k)) return data[k];
      return null;
    },
    setItem(k, v) {
      calls.push(["set", k, v]);
      data[k] = String(v);
    },
    removeItem(k) {
      calls.push(["remove", k]);
      delete data[k];
    },
  };
}

function artifactApi({ onGet, onSet, onList, onDelete } = {}) {
  const calls = [];
  const store = new Map();
  return {
    calls,
    store,
    async get(key, shared) {
      calls.push(["get", key, shared]);
      if (onGet) return onGet(key, shared, store);
      if (!store.has(key)) throw new Error("Key not found");
      return { key, value: store.get(key), shared: Boolean(shared) };
    },
    async set(key, value, shared) {
      calls.push(["set", key, value, shared]);
      if (onSet) return onSet(key, value, shared, store);
      store.set(key, String(value));
      return { key, value: String(value), shared: Boolean(shared) };
    },
    async delete(key, shared) {
      calls.push(["delete", key, shared]);
      if (onDelete) return onDelete(key, shared, store);
      store.delete(key);
      return { key, deleted: true, shared: Boolean(shared) };
    },
    async list(prefix, shared) {
      calls.push(["list", prefix, shared]);
      if (onList) return onList(prefix, shared, store);
      return { keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), shared: Boolean(shared) };
    },
  };
}

function storeFor(doc, { storage, localStorage, backends } = {}) {
  const env = { fetch: async () => jsonResponse(doc) };
  if (backends) env.backends = backends;
  else {
    env.storage = storage;
    env.localStorage = localStorage;
  }
  return createLocalStore({ url: "data/sample.json", env });
}

test("overlay key stays decision-board:overlay:<project.id>", () => {
  assert.equal(overlayKey("quarry"), "decision-board:overlay:quarry");
  assert.equal(overlayKey(""), "decision-board:overlay:default");
  assert.equal(overlayKey(undefined), "decision-board:overlay:default");
});

test("artifact keys reject whitespace, slashes, quotes, and length over 200", () => {
  assert.equal(artifactKeyAllowed(overlayKey("quarry")), true);
  assert.equal(artifactKeyAllowed("decision-board:overlay:a/b"), false);
  assert.equal(artifactKeyAllowed('decision-board:overlay:say"hi'), false);
  assert.equal(artifactKeyAllowed(`decision-board:overlay:${"x".repeat(200)}`), false);
});

test("unwraps a string or a { value } result from window.storage", () => {
  assert.equal(unwrapStorageValue(null), null);
  assert.equal(unwrapStorageValue('{"v":1}'), '{"v":1}');
  assert.equal(unwrapStorageValue({ key: "k", value: '{"v":1}', shared: false }), '{"v":1}');
  assert.equal(unwrapStorageValue({ value: null }), null);
  assert.equal(unwrapStorageValue({ value: { v: 1 } }), '{"v":1}');
});

test("feature-detects window.storage and skips a host whose get is a hard failure", async () => {
  assert.equal(artifactBackend({ get() {} }, overlayKey("quarry")), null);
  assert.equal(artifactBackend({ get() {}, set() {} }, "bad/key"), null);

  const local = fakeLocal();
  const broken = artifactApi({ onGet: () => { throw new Error("Internal server error"); } });
  const chosen = await firstWorkingBackend([
    artifactBackend(broken, overlayKey("quarry")),
    localBackend(local, overlayKey("quarry")),
  ]);
  assert.equal(chosen.kind, "local");
  assert.equal(broken.calls[0][0], "get");
});

test("a missing artifact key is an empty overlay, not a failed host", async () => {
  const local = fakeLocal({ [overlayKey("quarry")]: JSON.stringify({ ...emptyOverlay(), notes: [{ id: "n", item: "DAT-7", at: AT, text: "from local" }] }) });
  const api = artifactApi();
  const store = storeFor(board(), { storage: api, localStorage: local });
  await store.load();
  assert.equal(store.persistence(), "artifact");
  assert.equal(store.exportAnswers(AT).notes.length, 0);
  assert.equal(local.calls.some((c) => c[0] === "set"), false);

  await store.addNote("DAT-7", "Keep the batch under 5k.");
  const set = api.calls.find((c) => c[0] === "set");
  assert.ok(set);
  assert.equal(set[1], "decision-board:overlay:quarry");
  assert.equal(set[3], false);
  const saved = JSON.parse(api.store.get(overlayKey("quarry")));
  assert.equal(saved.v, 1);
  assert.deepEqual(Object.keys(saved), Object.keys(emptyOverlay()));
  assert.equal(saved.notes[0].text, "Keep the batch under 5k.");
});

test("falls through to localStorage when artifact storage is absent", async () => {
  const local = fakeLocal();
  const store = storeFor(board(), { storage: undefined, localStorage: local });
  await store.load();
  assert.equal(store.persistence(), "local");
  await store.setStatus("DAT-7", "done");
  const saved = JSON.parse(local.data[overlayKey("quarry")]);
  assert.equal(saved.statuses[0].status, "done");
  assert.equal(local.data[`${overlayKey("quarry")}:probe`], undefined);
  assert.equal(store.exportAnswers(AT).statuses[0].status, "done");
});

test("falls through to memory when localStorage writes throw, and a new store does not see it", async () => {
  const local = fakeLocal();
  local.setItem = () => { throw new Error("SecurityError"); };
  const store = storeFor(board(), { storage: undefined, localStorage: local });
  await store.load();
  assert.equal(store.persistence(), "memory");

  const obj = { database: "prod", n: 1, nested: { a: true } };
  await store.confirm("DAT-7", obj);
  obj.nested.a = false;
  const exp = store.exportAnswers(AT);
  assert.equal(jsonEqual(exp.confirmations[0].object, { database: "prod", n: 1, nested: { a: true } }), true);
  exp.confirmations[0].object.nested.a = false;
  assert.equal(jsonEqual(store.exportAnswers(AT).confirmations[0].object, { n: 1, database: "prod", nested: { a: true } }), true);

  const again = storeFor(board(), { storage: undefined, localStorage: local });
  await again.load();
  assert.equal(again.exportAnswers(AT).confirmations.length, 0);
});

test("a failed artifact write falls through to localStorage and keeps the overlay shape", async () => {
  const local = fakeLocal();
  const api = artifactApi({
    onSet() { throw new Error("quota exceeded"); },
  });
  const store = storeFor(board(), { storage: api, localStorage: local });
  await store.load();
  assert.equal(store.persistence(), "artifact");
  await store.decide("DAT-7", "not_yet", "Wait for the window.");
  assert.equal(store.persistence(), "local");
  const saved = JSON.parse(local.data[overlayKey("quarry")]);
  assert.equal(saved.decisions[0].decision, "not_yet");
  assert.ok(Array.isArray(saved.confirmations));
  assert.ok(Array.isArray(saved.revocations));
  const exp = store.exportAnswers(AT);
  assert.equal(exp.decisions[0].note, "Wait for the window.");
  assert.equal("sprints" in exp, false);
});

test("buildExport deep-copies confirmation objects and includes statuses, omits sprints", () => {
  const overlay = {
    ...emptyOverlay(),
    confirmations: [{ id: "c1", item: "DAT-7", at: AT, object: { n: 1, nested: { a: true } } }],
    answers: [{ id: "a1", question: "q-web-9", at: AT, choice: "B", text: "" }],
    decisions: [{ id: "d1", item: "DAT-7", at: AT, decision: "not_yet", note: "" }],
    notes: [{ id: "n1", item: "DAT-7", at: AT, text: "After 02:00." }],
    statuses: [{ id: "s1", item: "DAT-7", at: AT, status: "done" }],
    sprints: [{ id: "p1", at: AT, sprint: { id: "s", name: "December" } }],
    revocations: [{ id: "r1", target: "c1", item: "DAT-7", label: "confirmed", at: AT }],
  };
  const exp = buildExport(overlay, { projectId: "quarry", exportedAt: AT });
  assert.deepEqual(Object.keys(exp), ["project", "exportedAt", "confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"]);
  assert.deepEqual(exp.project, { id: "quarry" });
  assert.equal(exp.exportedAt, AT);
  assert.equal(jsonEqual(exp.confirmations[0].object, overlay.confirmations[0].object), true);
  assert.notEqual(exp.confirmations[0].object, overlay.confirmations[0].object);
  assert.notEqual(exp.confirmations[0].object.nested, overlay.confirmations[0].object.nested);
  exp.confirmations[0].object.nested.a = false;
  exp.notes[0].text = "changed";
  assert.equal(overlay.confirmations[0].object.nested.a, true);
  assert.equal(overlay.notes[0].text, "After 02:00.");
  assert.equal(JSON.parse(formatExport(exp)).answers[0].choice, "B");
  assert.equal(exp.statuses[0].status, "done");
  assert.notEqual(exp.statuses[0], overlay.statuses[0]);
  assert.equal("sprints" in exp, false);
});

test("an empty overlay exports empty lists", () => {
  const exp = buildExport(emptyOverlay(), { projectId: "quarry", exportedAt: AT });
  assert.deepEqual(exp, {
    project: { id: "quarry" },
    exportedAt: AT,
    confirmations: [],
    answers: [],
    decisions: [],
    notes: [],
    attachments: [],
    revocations: [],
    routingOverrides: [],
    statuses: [],
    requests: [],
  });
});

test("confirm, answer, and revoke round-trip through the export without dropping the object", async () => {
  const local = fakeLocal();
  const store = storeFor(board(), { storage: undefined, localStorage: local });
  await store.load();
  const obj = { nested: { a: true }, n: 1, database: "prod" };
  await store.confirm("DAT-7", obj);
  const confirmed = store.lastCommitted();
  await store.answer("q-web-9", "B", "Ship the board.");
  await store.revoke(confirmed, "DAT-7", "confirmed the exact object as is");
  const exp = store.exportAnswers(AT);
  assert.equal(exp.project.id, "quarry");
  assert.equal(exp.confirmations[0].id, confirmed);
  assert.equal(jsonEqual(exp.confirmations[0].object, { database: "prod", n: 1, nested: { a: true } }), true);
  assert.equal(exp.answers[0].choice, "B");
  assert.equal(exp.revocations[0].target, confirmed);
  const stored = JSON.parse(local.data[overlayKey("quarry")]);
  assert.equal(stored.v, 1);
  assert.equal(jsonEqual(stored.confirmations[0].object, exp.confirmations[0].object), true);
});

test("parseOverlay keeps version 1 and drops a different version", () => {
  const raw = JSON.stringify({ ...emptyOverlay(), notes: [{ id: "n", item: "DAT-7", at: AT, text: "ok" }] });
  assert.equal(parseOverlay(raw).notes[0].text, "ok");
  assert.equal(parseOverlay('{"v":2}').notes.length, 0);
  assert.equal(parseOverlay("not json").confirmations.length, 0);
  const partial = parseOverlay({ v: 1, notes: "nope" });
  assert.deepEqual(partial.notes, []);
  assert.ok(Array.isArray(partial.revocations));
});

test("memory backend round-trips and is not persistent", async () => {
  const mem = memoryBackend();
  assert.equal(mem.persistent, false);
  assert.equal(await mem.read("k"), null);
  await mem.write("k", "v");
  assert.equal(await mem.read("k"), "v");
  await mem.remove("k");
  assert.equal(await mem.read("k"), null);
});

test("an unrecognized get error is empty when list does not contain the key", async () => {
  const api = artifactApi({
    onGet() { throw new Error("nope"); },
    onList() { return { keys: [] }; },
  });
  const backend = artifactBackend(api, overlayKey("quarry"));
  assert.equal(await backend.read(overlayKey("quarry")), null);
});

test("an unrecognized get error is fatal when list still has the key", async () => {
  const key = overlayKey("quarry");
  const api = artifactApi({
    onGet() { throw new Error("nope"); },
    onList() { return { keys: [{ key }] }; },
  });
  const local = fakeLocal();
  const chosen = await firstWorkingBackend([artifactBackend(api, key), localBackend(local, key)]);
  assert.equal(chosen.kind, "local");
});

test("an inline board is used and fetch is not called", async () => {
  let fetched = 0;
  const env = {
    fetch: async () => {
      fetched += 1;
      return jsonResponse(board());
    },
    storage: null,
    localStorage: fakeLocal(),
  };
  const doc = board();
  const store = createLocalStore({ board: doc, url: "data/missing.json", env });
  const state = await store.load();
  assert.equal(fetched, 0);
  assert.equal(state.project.id, "quarry");
  assert.equal(state.items[0].id, "DAT-7");
  doc.items[0].title = "changed after load";
  assert.equal(state.items[0].title, "Run the batch");

  const bad = createLocalStore({ boardText: "{", env });
  await assert.rejects(() => bad.load(), /not valid/);
  assert.equal(fetched, 0);
  try {
    await bad.load();
  } catch (err) {
    assert.equal(err.inline, true);
  }
});

test("github issue URL is built only for a github.com repository and carries the same JSON", () => {
  const payload = buildExport(emptyOverlay(), { projectId: "quarry", exportedAt: AT });
  const text = formatExport(payload);
  const href = githubNewIssueUrl("https://github.com/f0x1777/decision-board.git", {
    title: "Decision board answers · quarry",
    body: text,
  });
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://github.com/f0x1777/decision-board/issues/new");
  assert.equal(url.searchParams.get("title"), "Decision board answers · quarry");
  assert.equal(url.searchParams.get("body"), text);
  assert.deepEqual(githubRepoTarget("https://www.github.com/f0x1777/decision-board/"), { owner: "f0x1777", name: "decision-board" });
  assert.equal(githubNewIssueUrl("https://git.example.org/quarry/quarry", { body: text }), null);
  assert.equal(githubNewIssueUrl("javascript:alert(1)", { body: text }), null);
  assert.equal(githubNewIssueUrl("https://github.com/f0x1777", { body: text }), null);
  assert.equal(githubNewIssueUrl("https://github.com.evil.com/f0x1777/decision-board", { body: text }), null);

  globalThis.location = { href: "http://127.0.0.1:8000/index.html" };
  assert.equal(safeUrl(href), href);
  assert.equal(safeUrl("javascript:alert(1)"), null);
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function dataUrl(bytes) {
  return `data:text/plain;base64,${"A".repeat(bytes)}`;
}

test("human attachments stay in the overlay, export with the answers, and do not change a confirmation", async () => {
  globalThis.location = { href: "http://127.0.0.1:8000/index.html" };
  const doc = board();
  doc.items[0].attachments = [{ name: "plan.pdf", url: "https://git.example.org/quarry/files/plan.pdf", type: "application/pdf", size: 12 }];
  const before = JSON.stringify(doc);
  const local = fakeLocal();
  const store = storeFor(doc, { storage: undefined, localStorage: local });
  await store.load();
  const obj = { nested: { a: true }, n: 1, database: "prod" };
  await store.confirm("DAT-7", obj);
  await store.addAttachment("DAT-7", { name: "shot.png", type: "image/png", size: 68, url: PNG });
  await store.addAttachment("DAT-7", { name: "extra.txt", url: "https://example.org/files/extra.txt" });
  const id = store.lastCommitted();
  await store.removeAttachment("DAT-7", id);
  const saved = JSON.parse(local.data[overlayKey("quarry")]);
  assert.equal(saved.attachments.length, 1);
  assert.equal(saved.attachments[0].name, "shot.png");
  assert.equal(saved.attachments[0].url, PNG);
  assert.equal(JSON.stringify(doc), before);
  const exp = store.exportAnswers(AT);
  assert.equal(exp.attachments.length, 1);
  assert.equal(exp.attachments[0].url, PNG);
  assert.equal(jsonEqual(exp.confirmations[0].object, obj), true);
  const resolved = resolveState(doc, saved);
  assert.equal(resolved.overlayAttachments.length, 1);
  assert.equal(resolved.items.find((item) => item.id === "DAT-7").attachments[0].name, "plan.pdf");
  assert.equal(resolved.activity.some((entry) => entry.text === "attached shot.png"), true);
  assert.equal(resolved.activity.some((entry) => entry.text === "attached extra.txt"), false);
});

test("attachment caps refuse an oversized file, a sixth file, a 2 MB overflow, svg, and a closed sprint", async () => {
  globalThis.location = { href: "http://127.0.0.1:8000/index.html" };
  const doc = board();
  doc.items.push({ id: "OLD-1", kind: "task", title: "Old", status: "done", sprint: "past", needs: "you" });
  const local = fakeLocal();
  const store = storeFor(doc, { storage: undefined, localStorage: local });
  await store.load();
  await assert.rejects(
    () => store.addAttachment("DAT-7", { name: "big.txt", type: "text/plain", size: ATTACH_FILE_CAP + 1, url: dataUrl(32) }),
    /400 KB/,
  );
  assert.equal(classifyFile({ name: "pic.svg", type: "image/svg+xml", size: 20 }).message.includes("SVG"), true);
  await assert.rejects(
    () => store.addAttachment("DAT-7", { name: "pic.svg", type: "image/svg+xml", size: 20, url: "data:image/svg+xml;base64,PHN2Zy8+" }),
    /SVG/,
  );
  await assert.rejects(() => store.addAttachment("DAT-7", { name: "x", url: "javascript:alert(1)" }), /http or https/);
  await assert.rejects(() => store.addAttachment("OLD-1", { name: "note.txt", url: "https://example.org/files/note.txt" }), /read-only/);
  for (let i = 0; i < 5; i += 1) {
    await store.addAttachment("DAT-7", { name: `link-${i}.txt`, url: `https://example.org/files/${i}.txt` });
  }
  await assert.rejects(() => store.addAttachment("DAT-7", { name: "sixth.txt", url: "https://example.org/files/sixth.txt" }), /5 files/);
  assert.equal(store.exportAnswers(AT).attachments.length, 5);
  const disk = fakeLocal();
  const fresh = storeFor(board(), { storage: undefined, localStorage: disk });
  await fresh.load();
  const chunk = dataUrl(500000);
  for (let i = 0; i < 4; i += 1) {
    await fresh.addAttachment("WEB-9", { name: `part-${i}.txt`, type: "text/plain", size: 1000, url: chunk });
  }
  await assert.rejects(
    () => fresh.addAttachment("WEB-9", { name: "overflow.txt", type: "text/plain", size: 1000, url: chunk }),
    /2 MB/,
  );
  const stored = JSON.parse(disk.data[overlayKey("quarry")]);
  assert.equal(stored.attachments.length, 4);
  assert.equal(attachmentRefusal(stored.attachments, "WEB-9", { name: "overflow.txt", type: "text/plain", size: 1000, url: chunk }).includes("2 MB"), true);
  assert.equal(attachmentRefusal([], "DAT-7", { name: "ok.txt", url: "https://example.org/ok.txt" }), "");
});
