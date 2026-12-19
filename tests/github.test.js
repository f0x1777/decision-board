import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { API, ENTRY_MARKER, INBOX_LABEL, acksFromComment, createGithubSync, entryComment, fenceFor, forgetToken, githubAdapter, githubConfig, parseEntryComment, readToken, saveToken } from "../src/github.js";
import { connectTransport, detectTransport } from "../src/transport.js";
import { createLocalStore, memoryBackend } from "../src/store.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateEntry = ajv.compile(JSON.parse(readFileSync(new URL("../schema/inbox-entry.schema.json", import.meta.url), "utf8")));
const boardSchema = JSON.parse(readFileSync(new URL("../schema/board.schema.json", import.meta.url), "utf8"));

// Never a real token: a well-shaped fake.
const TOKEN = `github_pat_${"A".repeat(22)}_${"b".repeat(59)}`;
const cfgProject = { id: "demo", github: { owner: "octo-org", repo: "board" } };

function memStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** A fake api.github.com: issues and comments in memory. Records every request. */
function fakeGithub({ status = {}, existingIssue = null } = {}) {
  const requests = [];
  const issues = existingIssue ? [existingIssue] : [];
  const comments = [];
  let nextId = 100;
  const json = (body, code = 200) => ({ ok: code < 400, status: code, json: async () => body });
  async function fetchImpl(url, init = {}) {
    requests.push({ url, init });
    const u = new URL(url);
    if (u.origin !== API) throw new Error(`unexpected origin ${u.origin}`);
    const key = `${init.method || "GET"} ${u.pathname}`;
    if (status[key]) return json({ message: "nope" }, status[key]);
    if (key === "GET /repos/octo-org/board") return json({ full_name: "octo-org/board" });
    if (key === "GET /repos/octo-org/board/issues") return json(issues.filter((i) => u.searchParams.get("labels") === INBOX_LABEL && i.labels.includes(INBOX_LABEL)));
    if (key === "POST /repos/octo-org/board/issues") {
      const body = JSON.parse(init.body);
      const issue = { number: 7, body: body.body, title: body.title, labels: body.labels };
      issues.push(issue);
      return json(issue, 201);
    }
    const m = u.pathname.match(/^\/repos\/octo-org\/board\/issues\/(\d+)\/comments$/);
    if (m && init.method === "POST") {
      const c = { id: nextId++, body: JSON.parse(init.body).body, user: { login: "viewer" }, created_at: "2026-12-06T12:00:00Z", updated_at: "2026-12-06T12:00:00Z" };
      comments.push(c);
      return json(c, 201);
    }
    if (m) {
      const since = u.searchParams.get("since");
      return json(comments.filter((c) => !since || c.updated_at > since));
    }
    return json({ message: "Not Found" }, 404);
  }
  const agentComment = (body, login = "agent-bot", at = "2026-12-06T13:00:00Z") => comments.push({ id: nextId++, body, user: { login }, created_at: at, updated_at: at });
  return { fetchImpl, requests, issues, comments, agentComment };
}

const timers = { setTimeout: () => 1, clearTimeout: () => {} };

test("config: owner/repo validated; the board schema accepts project.github", () => {
  assert.deepEqual(githubConfig(cfgProject), { owner: "octo-org", repo: "board", issue: null, agents: null });
  assert.equal(githubConfig({ github: { owner: "../x", repo: "board" } }), null);
  assert.equal(githubConfig({ github: { owner: "o", repo: ".." } }), null);
  assert.equal(githubConfig({ github: { owner: "o", repo: "r/../../x" } }), null);
  assert.equal(githubConfig({}), null);
  assert.deepEqual(githubConfig({ github: { owner: "o", repo: "r", issue: 3, agents: ["Agent-Bot", "bad login!"] } }).agents, ["agent-bot"]);
  const validate = ajv.compile(boardSchema);
  const board = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  board.project.github = { owner: "octo-org", repo: "board", issue: 4 };
  assert.ok(validate(board), JSON.stringify(validate.errors));
  board.project.github.token = "x";
  assert.equal(validate(board), false, "a token in the board JSON is rejected");
});

test("token: only fine-grained tokens are kept, per repo, and can be forgotten", () => {
  const s = memStorage();
  const cfg = githubConfig(cfgProject);
  assert.equal(saveToken(s, cfg, "ghp_classicclassicclassicclassic"), false);
  assert.equal(saveToken(s, cfg, "not a token"), false);
  assert.equal(readToken(s, cfg), null);
  assert.equal(saveToken(s, cfg, `  ${TOKEN}\n`), true);
  assert.equal(readToken(s, cfg), TOKEN);
  assert.equal(readToken(s, githubConfig({ github: { owner: "other", repo: "board" } })), null);
  forgetToken(s, cfg);
  assert.equal(readToken(s, cfg), null);
  const throwing = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); } };
  assert.equal(saveToken(throwing, cfg, TOKEN), false);
  assert.equal(readToken(throwing, cfg), null);
});

test("detect: github (token) first, then the github-link default, after claude and openai", () => {
  const s = memStorage();
  const env = { win: {}, storage: s, projects: [cfgProject] };
  assert.equal(detectTransport(env), "github-link");
  saveToken(s, githubConfig(cfgProject), TOKEN);
  assert.equal(detectTransport(env), "github");
  assert.equal(detectTransport({ ...env, win: { claude: { use: () => null } } }), "artifact-db");
  assert.equal(detectTransport({ ...env, projects: [{ id: "x" }] }), "export-only");
});

test("connect checks the token once per repo and gives up on 401", async () => {
  const s = memStorage();
  saveToken(s, githubConfig(cfgProject), TOKEN);
  const ok = fakeGithub();
  const conn = await connectTransport({ win: {}, storage: s, projects: [cfgProject, { ...cfgProject, id: "two" }], fetch: ok.fetchImpl, timers });
  assert.equal(conn.name, "github");
  assert.equal(conn.note, "a GitHub issue");
  assert.equal(ok.requests.length, 1);
  assert.ok(conn.forProject(cfgProject));
  assert.equal(conn.forProject({ id: "nogh" }), null);
  const bad = fakeGithub({ status: { "GET /repos/octo-org/board": 401 } });
  assert.equal((await connectTransport({ win: {}, storage: s, projects: [cfgProject], fetch: bad.fetchImpl, timers })).name, "github-link", "a refused token falls back to the issue link channel");
});

test("every request goes to api.github.com with the token only in Authorization, no cookies", async () => {
  const gh = fakeGithub();
  const sync = createGithubSync({ cfg: githubConfig(cfgProject), token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage: memStorage(), timers });
  await sync.write("notes", { id: "n-1", item: "IT-1", at: "2026-12-06T12:00:00Z", text: "hi" });
  assert.ok(gh.requests.length >= 2);
  for (const { url, init } of gh.requests) {
    assert.ok(url.startsWith(`${API}/repos/octo-org/board/`), url);
    assert.ok(!url.includes(TOKEN));
    assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(init.credentials, "omit");
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.ok(!String(init.body || "").includes(TOKEN));
  }
});

test("first write creates the labelled inbox issue, then one comment per entry, schema-valid", async () => {
  const gh = fakeGithub();
  const storage = memStorage();
  const sync = createGithubSync({ cfg: githubConfig(cfgProject), token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage, timers });
  await sync.write("decisions", { id: "d-1", item: "IT-1", at: "2026-12-06T12:00:00Z", decision: "approve", note: "" });
  await sync.write("confirmations", { id: "c-1", item: "IT-2", at: "2026-12-06T12:01:00Z", object: { pr: 3, sha: "abc" } });
  assert.equal(gh.issues.length, 1);
  assert.deepEqual(gh.issues[0].labels, [INBOX_LABEL]);
  assert.equal(gh.comments.length, 2);
  const docs = gh.comments.map((c) => parseEntryComment(c.body));
  assert.deepEqual(docs.map((d) => d.id), ["d-1", "c-1"]);
  for (const d of docs) assert.ok(validateEntry(d), JSON.stringify(validateEntry.errors));
  assert.deepEqual(docs[1].object, { pr: 3, sha: "abc" });
  assert.equal(sync.status().issue, 7);
  // A second visit reuses the cached issue: no search, no create.
  const again = createGithubSync({ cfg: githubConfig(cfgProject), token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage, timers });
  gh.requests.length = 0;
  await again.write("notes", { id: "n-1", item: "IT-1", at: "2026-12-06T12:02:00Z", text: "x" });
  assert.equal(gh.requests.length, 1);
  assert.equal(gh.requests[0].init.method, "POST");
});

test("an existing open inbox issue for the project is found, not duplicated", async () => {
  const gh = fakeGithub({ existingIssue: { number: 42, body: "<!-- decision-board-inbox project=demo -->\nInbox", labels: [INBOX_LABEL] } });
  const sync = createGithubSync({ cfg: githubConfig(cfgProject), token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage: memStorage(), timers });
  await sync.write("notes", { id: "n-1", item: "IT-1", at: "2026-12-06T12:00:00Z", text: "x" });
  assert.equal(gh.issues.length, 1);
  assert.equal(sync.status().issue, 42);
});

test("comment fence survives backticks in viewer text", () => {
  const doc = { id: "n-1", kind: "notes", projectId: "demo", at: "2026-12-06T12:00:00Z", writtenAt: "2026-12-06T12:00:00Z", by: null, item: "I", text: "````\n```json\n{}\n```" };
  assert.equal(fenceFor("a ```` b"), "`````");
  const body = entryComment(doc);
  assert.ok(body.startsWith(ENTRY_MARKER));
  assert.deepEqual(parseEntryComment(body), doc);
  assert.equal(parseEntryComment("random comment"), null);
});

test("acks: decision-board-ack lines, filtered by agents when configured", async () => {
  const gh = fakeGithub();
  const cfg = githubConfig({ github: { owner: "octo-org", repo: "board", issue: 9, agents: ["agent-bot"] } });
  const sync = createGithubSync({ cfg, token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage: memStorage(), timers });
  await sync.write("answers", { id: "a-1", question: "Q", at: "2026-12-06T12:00:00Z", choice: "A" });
  gh.agentComment("decision-board-ack a-1 by run-7\ndecision-board-ack ../bad");
  gh.agentComment("decision-board-ack a-1 by impostor", "random-user", "2026-12-06T14:00:00Z");
  let seen;
  sync.onAcks((map) => (seen = map));
  await sync.poll();
  assert.equal(seen.get("a-1").ackBy, "run-7");
  assert.equal(seen.get("a-1").ackAt, "2026-12-06T13:00:00Z");
  assert.equal(seen.get("a-1").kind, "answers");
  assert.equal(seen.size, 1);
  assert.equal(acksFromComment({ body: "decision-board-ack x", user: { login: "u" }, created_at: "bad" }).size, 0);
  assert.equal(acksFromComment({ body: "decision-board-ack x", user: { login: "u" }, created_at: "2026-12-06T13:00:00Z" }).get("x").ackBy, "u");
});

test("a 401 stops writing for the visit; the store and export are unaffected", async () => {
  const gh = fakeGithub({ status: { "POST /repos/octo-org/board/issues/9/comments": 401 } });
  const cfg = githubConfig({ github: { owner: "octo-org", repo: "board", issue: 9 } });
  const sync = createGithubSync({ cfg, token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage: memStorage(), timers });
  const board = {
    version: 1,
    project: { id: "demo", name: "Demo", operator: "you", timezone: "UTC" },
    currentSprint: "s1",
    sprints: [{ id: "s1", name: "S1", start: "2026-12-01", length: 2 }],
    lanes: [{ id: "l", name: "Lane" }],
    items: [{ id: "I-1", kind: "decision", title: "Pick", status: "todo", sprint: "s1", lane: "l", agent: "a" }],
  };
  const store = createLocalStore({ board, env: { backends: () => [memoryBackend()] } });
  await store.load();
  store.setSync(sync);
  await store.addNote("I-1", "one");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(sync.status().readOnly, true);
  assert.equal(sync.status().lastError, "http_401");
  const before = gh.requests.length;
  assert.equal(await sync.write("notes", { id: "n-2", item: "I-1", at: "2026-12-06T12:00:00Z", text: "two" }), false);
  assert.equal(gh.requests.length, before);
  assert.equal(store.exportAnswers().notes.length, 1);
});

test("attachment removal posts the full document with removedAt; inline data is not uploaded", async () => {
  const gh = fakeGithub();
  const cfg = githubConfig({ github: { owner: "octo-org", repo: "board", issue: 9 } });
  const sync = createGithubSync({ cfg, token: TOKEN, project: cfgProject, fetchImpl: gh.fetchImpl, storage: memStorage(), timers });
  await sync.write("attachments", { id: "f-1", item: "I-1", at: "2026-12-06T12:00:00Z", name: "a.png", url: "data:image/png;base64,AAAA" });
  assert.ok(!gh.comments[0].body.includes("base64"));
  assert.equal(await sync.markRemoved("attachments", "f-1"), true);
  const removed = parseEntryComment(gh.comments[1].body);
  assert.ok(removed.removedAt);
  assert.ok(validateEntry(removed));
  assert.equal(await sync.markRemoved("attachments", "unknown"), false);
});

test("the adapter is registered under the github name", () => {
  assert.equal(githubAdapter.name, "github");
});

test("tokenless board: a stored token is ignored, the transport is github-link, and nothing connects with a token", async () => {
  const tokenless = { id: "demo", github: { owner: "octo-org", repo: "board", tokenless: true } };
  const s = memStorage();
  // Store a token the way a browser that used the token channel earlier would have it.
  saveToken(s, githubConfig(cfgProject), TOKEN);
  assert.equal(detectTransport({ win: {}, storage: s, projects: [cfgProject] }), "github", "tokenless absent: unchanged");
  assert.equal(githubConfig(tokenless).tokenless, true);
  assert.equal(githubConfig(cfgProject).tokenless, undefined);
  assert.equal(readToken(s, githubConfig(tokenless)), null);
  assert.equal(saveToken(s, githubConfig(tokenless), TOKEN), false);
  assert.equal(detectTransport({ win: {}, storage: s, projects: [tokenless] }), "github-link");
  const gh = fakeGithub();
  const conn = await connectTransport({ win: {}, storage: s, projects: [tokenless], fetch: gh.fetchImpl, timers });
  assert.equal(conn.name, "github-link");
  assert.equal(gh.requests.length, 0, "no request reaches api.github.com");
});
