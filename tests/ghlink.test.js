import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { entryDocument } from "../src/dbsync.js";
import { deliveryEntries } from "../src/delivery.js";
import { ENTRY_MARKER, parseEntryComment } from "../src/github.js";
import {
  BATCH_MAX, LINK_LABEL, URL_LIMIT, boardAcks, canonicalJson, compactDoc, confirmationMatches, createGithubLinkSync, docsForPending, githubLinkAdapter, objectSha256, parseEntryIssue,
  planIssues,
} from "../src/ghlink.js";
import { connectTransport, detectTransport } from "../src/transport.js";

const CFG = { owner: "octo-org", repo: "board", issue: null, agents: null };
const doc = (kind, entry) => entryDocument(kind, entry, { projectId: "demo", by: null, writtenAt: "2026-12-19T12:00:00Z" });
const note = (n, text = "short") => doc("notes", { id: `n-${n}`, item: "C-1", text, at: `2026-12-19T12:00:${String(n).padStart(2, "0")}Z` });
const query = (url) => new URL(url).searchParams;

test("canonical JSON sorts keys and its sha256 matches an independent hash", async () => {
  assert.equal(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: "x" } }), '{"a":{"c":"x","d":[2,{"y":2,"z":1}]},"b":1}');
  const object = { sha: "abc", pr: 12, files: ["a", "b"] };
  assert.equal(await objectSha256(object), createHash("sha256").update(canonicalJson(object)).digest("hex"));
});

test("one short entry becomes one link with the entry label and the same comment body the token channel posts", async () => {
  const [plan] = await planIssues(CFG, [note(1)]);
  assert.ok(plan.url.startsWith("https://github.com/octo-org/board/issues/new?"));
  assert.equal(query(plan.url).get("labels"), LINK_LABEL);
  assert.equal(query(plan.url).get("title"), "Decision board entry n-1");
  const body = query(plan.url).get("body");
  assert.ok(body.startsWith(ENTRY_MARKER));
  assert.deepEqual(parseEntryComment(body), note(1));
  assert.deepEqual(plan.compact, []);
});

test("a big confirmation goes compact: object replaced by its sha256, link under the limit, full object stays verifiable", async () => {
  const object = { pr: 7, sha: "deadbeef", files: Array.from({ length: 400 }, (_, i) => ({ path: `src/module-${i}.js`, hash: `h${i}`.repeat(6) })) };
  const confirmation = doc("confirmations", { id: "c-1", item: "C-1", object, at: "2026-12-19T12:00:00Z" });
  const [plan] = await planIssues(CFG, [confirmation]);
  assert.ok(plan.url.length <= URL_LIMIT);
  assert.deepEqual(plan.compact, ["c-1"]);
  const [got] = parseEntryIssue(query(plan.url).get("body"));
  assert.equal(got.compact, true);
  assert.equal(got.object, undefined);
  assert.equal(got.id, "c-1");
  assert.equal(got.item, "C-1");
  assert.equal(got.objectSha256, await objectSha256(object));
  assert.equal(await confirmationMatches(got, object), true);
  assert.equal(await confirmationMatches(got, { ...object, sha: "other" }), false, "a changed object no longer matches");
});

test("a full confirmation that fits stays full and is compared structurally", async () => {
  const object = { pr: 7, sha: "abc" };
  const confirmation = doc("confirmations", { id: "c-2", item: "C-1", object, at: "2026-12-19T12:00:00Z" });
  const [plan] = await planIssues(CFG, [confirmation]);
  const [got] = parseEntryIssue(query(plan.url).get("body"));
  assert.deepEqual(got.object, object);
  assert.equal(await confirmationMatches(got, { sha: "abc", pr: 7 }), true);
  assert.equal(await confirmationMatches(got, { pr: 8, sha: "abc" }), false);
  assert.equal(await confirmationMatches({ id: "x" }, object), false, "no object and no hash never matches");
});

test("a long note is cut, marked truncated and carries the sha256 of the full text", async () => {
  const text = "x".repeat(20000);
  const [plan] = await planIssues(CFG, [note(1, text)]);
  assert.ok(plan.url.length <= URL_LIMIT);
  const [got] = parseEntryIssue(query(plan.url).get("body"));
  assert.deepEqual(got.truncated, ["text"]);
  assert.equal(got.textSha256, createHash("sha256").update(text).digest("hex"));
  assert.ok(got.text.length <= 200);
});

test("batch mode packs up to the cap and the URL limit, in order, one issue per link", async () => {
  const docs = Array.from({ length: BATCH_MAX + 3 }, (_, i) => note(i + 1));
  const plans = await planIssues(CFG, docs);
  assert.equal(plans.length, 2);
  assert.equal(plans[0].ids.length, BATCH_MAX);
  assert.deepEqual(plans.flatMap((p) => p.ids), docs.map((d) => d.id));
  assert.equal(query(plans[0].url).get("title"), `Decision board: ${BATCH_MAX} entries`);
  assert.deepEqual(parseEntryIssue(query(plans[0].url).get("body")).map((d) => d.id), plans[0].ids);

  const wide = Array.from({ length: 6 }, (_, i) => note(i + 1, "y".repeat(1500)));
  const split = await planIssues(CFG, wide);
  assert.ok(split.length > 1, "entries that do not fit one link spill into the next");
  for (const plan of split) assert.ok(plan.url.length <= URL_LIMIT);
  assert.deepEqual(split.flatMap((p) => p.ids), wide.map((d) => d.id));
});

test("link sync: write tells the page and resolves false; board acks flip an entry to received", async () => {
  const project = { id: "demo", github: { owner: "octo-org", repo: "board", acks: [{ entry: "n-1", at: "2026-12-19T13:00:00Z", by: "run-9" }, { entry: 5 }, { entry: "n-x", at: "nope" }] } };
  const sync = createGithubLinkSync({ cfg: CFG, project, now: () => "2026-12-19T12:00:00Z" });
  const seen = [];
  sync.onEntry((d) => seen.push(d));
  assert.equal(await sync.write("notes", { id: "n-1", item: "C-1", text: "hi", at: "2026-12-19T12:00:00Z" }), false);
  assert.equal(await sync.write("nonsense", { id: "z" }), false);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].kind, "notes");
  assert.equal(seen[0].writtenAt, "2026-12-19T12:00:00Z");

  let acks;
  sync.onAcks((m) => (acks = m));
  assert.deepEqual([...acks.keys()], ["n-1"], "malformed ack rows are skipped");
  assert.deepEqual(boardAcks(project).get("n-1"), { ackAt: "2026-12-19T13:00:00Z", ackBy: "run-9" });

  const exp = { notes: [{ id: "n-1", item: "C-1", at: "t1" }, { id: "n-2", item: "C-1", at: "t2" }] };
  const rows = deliveryEntries(exp, {}, acks, { questions: [], items: [] });
  assert.deepEqual(rows.map((r) => [r.id, r.sent]), [["n-1", true], ["n-2", false]]);
});

test("docsForPending keeps the saved order and only the pending ids", () => {
  const exp = { notes: [{ id: "n-2", item: "A", at: "2026-12-19T12:00:02Z" }, { id: "n-1", item: "A", at: "2026-12-19T12:00:01Z" }], answers: [{ id: "a-1", question: "q", at: "2026-12-19T12:00:00Z" }] };
  const docs = docsForPending(exp, [{ id: "n-2" }, { id: "a-1" }], { projectId: "demo" });
  assert.deepEqual(docs.map((d) => [d.id, d.kind]), [["a-1", "answers"], ["n-2", "notes"]]);
});

test("compactDoc leaves small fields alone", async () => {
  const out = await compactDoc(note(1));
  assert.equal(out.text, "short");
  assert.equal(out.truncated, undefined);
});

test("transport: a board with project.github and no token gets the link channel; a token keeps the token channel first", async () => {
  const projects = [{ id: "demo", github: { owner: "octo-org", repo: "board" } }];
  const env = { projects, storage: { getItem: () => null }, win: {} };
  assert.equal(detectTransport(env), "github-link");
  const conn = await connectTransport(env);
  assert.equal(conn.name, "github-link");
  assert.equal(conn.forProject(projects[0]).name, "github-link");
  assert.equal(await githubLinkAdapter.connect({ projects: [{ id: "x" }] }), null);
  const token = `github_pat_${"A".repeat(22)}_${"b".repeat(59)}`;
  assert.equal(detectTransport({ ...env, storage: { getItem: () => token } }), "github");
  assert.equal(detectTransport({ projects: [{ id: "x" }], win: {} }), "export-only");
});
