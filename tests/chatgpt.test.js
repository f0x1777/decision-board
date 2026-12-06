import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { DEFAULT_ACK_TOOL, DEFAULT_SUBMIT_TOOL, FOLLOWUP_MARKER, acksFrom, chatgptAdapter, chatgptConfig, createChatgptSync, followupPrompt } from "../src/chatgpt.js";
import { connectTransport, detectTransport } from "../src/transport.js";
import { createLocalStore, memoryBackend } from "../src/store.js";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const schema = (name) => JSON.parse(readFileSync(new URL(`../schema/${name}`, import.meta.url), "utf8"));
const validateEntry = ajv.compile(schema("inbox-entry.schema.json"));
const validateAcks = ajv.compile(schema("inbox-acks.schema.json"));

/** A fake window.openai: an agent-controlled MCP server with submit + ack tools. */
function fakeOpenai({ tools = true, followups = true, toolOutput = null } = {}) {
  const inbox = new Map();
  const acked = new Map();
  const calls = [];
  const messages = [];
  const openai = {
    toolOutput,
    widgetState: null,
    async setWidgetState(state) {
      openai.widgetState = state;
    },
  };
  if (tools) {
    openai.callTool = async (name, args) => {
      calls.push([name, structuredClone(args)]);
      if (name === DEFAULT_SUBMIT_TOOL) {
        inbox.set(args.entry.id, args.entry);
        return { structuredContent: { received: args.entry.id, acks: [...acked.values()] } };
      }
      if (name === DEFAULT_ACK_TOOL) return { structuredContent: { acks: [...acked.values()] } };
      throw Object.assign(new Error("unknown tool"), { code: "not_found" });
    };
  }
  if (followups) openai.sendFollowUpMessage = async ({ prompt }) => messages.push(prompt);
  return { openai, inbox, acked, calls, messages, ack: (id, ackBy = "agent-1") => acked.set(id, { id, ackAt: "2026-12-06T13:00:00Z", ackBy }) };
}

const timers = { setTimeout: () => 1, clearTimeout: () => {} };
const project = { id: "demo" };

test("window.openai selects the chatgpt transport after the artifact db", () => {
  const { openai } = fakeOpenai();
  assert.equal(detectTransport({ win: { openai } }), "chatgpt");
  assert.equal(detectTransport({ win: { openai, claude: { use: () => null } } }), "artifact-db");
  assert.equal(detectTransport({ win: { openai: {} } }), "export-only");
  assert.equal(chatgptAdapter.detect({ win: {} }), false);
});

test("connectTransport falls back to chatgpt when the artifact db is not granted", async () => {
  const { openai } = fakeOpenai();
  const conn = await connectTransport({ win: { openai, claude: { use: async () => null } }, options: { timeoutMs: 10 } });
  assert.equal(conn.name, "chatgpt");
  assert.equal(conn.note, "this ChatGPT conversation");
});

test("tool mode: one callTool per entry, the document matches the inbox schema", async () => {
  const host = fakeOpenai();
  const sync = createChatgptSync({ openai: host.openai, project, timers, now: () => "2026-12-06T12:00:00.000Z" });
  assert.equal(await sync.write("decisions", { id: "d-1", item: "IT-1", at: "2026-12-06T11:59:00.000Z", decision: "approve", note: "" }), true);
  const submits = host.calls.filter(([name]) => name === DEFAULT_SUBMIT_TOOL);
  assert.equal(submits.length, 1);
  const doc = submits[0][1].entry;
  assert.ok(validateEntry(doc), JSON.stringify(validateEntry.errors));
  assert.equal(doc.kind, "decisions");
  assert.equal(doc.projectId, "demo");
  assert.equal(host.messages.length, 0);
  assert.equal(sync.status().mode, "tool");
});

test("a confirmation keeps its exact object for the agent's jsonEqual re-check", async () => {
  const host = fakeOpenai();
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  const object = { pr: 12, sha: "abc123", migrations: ["a.sql"] };
  await sync.write("confirmations", { id: "c-1", item: "IT-2", at: "2026-12-06T12:00:00Z", object });
  assert.deepEqual(host.inbox.get("c-1").object, object);
  assert.ok(validateEntry(host.inbox.get("c-1")));
});

test("pending entries are mirrored to widgetState.modelContent until acked", async () => {
  const host = fakeOpenai();
  host.openai.widgetState = { privateContent: { keep: 1 } };
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  await sync.write("notes", { id: "n-1", item: "IT-1", at: "2026-12-06T12:00:00Z", text: "hi" });
  assert.equal(host.openai.widgetState.privateContent.keep, 1);
  assert.deepEqual(host.openai.widgetState.modelContent.decisionBoardInbox.demo.map((d) => d.id), ["n-1"]);
  host.ack("n-1");
  await sync.write("notes", { id: "n-2", item: "IT-1", at: "2026-12-06T12:01:00Z", text: "again" });
  assert.deepEqual(host.openai.widgetState.modelContent.decisionBoardInbox.demo.map((d) => d.id), ["n-2"]);
});

test("acks come back through the ack tool and the submit result", async () => {
  const host = fakeOpenai();
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  const seen = [];
  sync.onAcks((map) => seen.push(map));
  await sync.write("answers", { id: "a-1", question: "Q-1", at: "2026-12-06T12:00:00Z", choice: "A", text: "" });
  host.ack("a-1", "run-7");
  await sync.write("answers", { id: "a-2", question: "Q-1", at: "2026-12-06T12:01:00Z", choice: "B", text: "" });
  const last = seen.at(-1);
  assert.equal(last.get("a-1").ackBy, "run-7");
  assert.equal(last.get("a-1").kind, "answers");
  assert.ok(host.calls.some(([name, args]) => name === DEFAULT_ACK_TOOL && args.projectId === "demo"));
});

test("acks in the rendering tool output are read on start; malformed ones are dropped", () => {
  const toolOutput = { decisionBoardAcks: [{ id: "d-9", ackAt: "2026-12-06T13:00:00Z", ackBy: "x".repeat(300) }, { id: "bad", ackAt: "not a date" }, { ackAt: "2026-12-06T13:00:00Z" }] };
  assert.ok(validateAcks({ decisionBoardAcks: [toolOutput.decisionBoardAcks[0]].map((a) => ({ ...a, ackBy: "agent" })) }));
  const host = fakeOpenai({ toolOutput });
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  let got;
  sync.onAcks((map) => (got = map));
  assert.deepEqual([...got.keys()], ["d-9"]);
  assert.equal(got.get("d-9").ackBy.length, 120);
});

test("no submit tool on the server: falls back to one follow-up message per batch", async () => {
  const host = fakeOpenai();
  host.openai.callTool = async () => ({ isError: true, content: [{ type: "text", text: "Unknown tool" }] });
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  await sync.write("decisions", { id: "d-1", item: "IT-1", at: "2026-12-06T12:00:00Z", decision: "approve" });
  await sync.write("notes", { id: "n-1", item: "IT-1", at: "2026-12-06T12:00:01Z", text: "```js\nalert(1)\n```" });
  assert.equal(sync.status().mode, "followup");
  assert.equal(host.messages.length, 0); // batched
  await sync.flush();
  assert.equal(host.messages.length, 1);
  const prompt = host.messages[0];
  assert.ok(prompt.startsWith(FOLLOWUP_MARKER));
  const fence = prompt.match(/```json\n([\s\S]*)\n```$/);
  assert.ok(fence, "one json fence at the end");
  const parsed = JSON.parse(fence[1].replace(/​/g, ""));
  assert.deepEqual(parsed.decisionBoardInbox.map((d) => d.id), ["d-1", "n-1"]);
  for (const doc of parsed.decisionBoardInbox) assert.ok(validateEntry(doc), JSON.stringify(validateEntry.errors));
});

test("only sendFollowUpMessage available: follow-up mode from the start", async () => {
  const host = fakeOpenai({ tools: false });
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  assert.equal(sync.status().mode, "followup");
  await sync.write("answers", { id: "a-1", question: "Q", at: "2026-12-06T12:00:00Z", choice: "A" });
  await sync.flush();
  assert.equal(host.messages.length, 1);
});

test("attachment removal re-sends the full document with removedAt", async () => {
  const host = fakeOpenai();
  const sync = createChatgptSync({ openai: host.openai, project, timers });
  await sync.write("attachments", { id: "f-1", item: "IT-1", at: "2026-12-06T12:00:00Z", name: "a.png", url: "data:image/png;base64,AAAA" });
  assert.equal(host.inbox.get("f-1").url, undefined);
  assert.equal(await sync.markRemoved("attachments", "f-1"), true);
  assert.ok(host.inbox.get("f-1").removedAt);
  assert.ok(validateEntry(host.inbox.get("f-1")));
  assert.equal(await sync.markRemoved("attachments", "unknown"), false);
});

test("a throwing host never breaks the store", async () => {
  const openai = { callTool: async () => { throw new Error("x"); }, sendFollowUpMessage: async () => { throw new Error("y"); }, setWidgetState: () => { throw new Error("z"); } };
  const sync = createChatgptSync({ openai, project, timers });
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
  assert.equal(store.syncing(), true);
  await store.addNote("I-1", "still saved");
  assert.ok(store.exportAnswers().notes.some((n) => n.text === "still saved"));
  assert.equal(await sync.flush(), false);
  assert.equal(sync.status().lastError, "unavailable");
});

test("config: odd tool names fall back to the defaults; acksFrom ignores non-objects", () => {
  assert.deepEqual(chatgptConfig({ chatgpt: { submitTool: "my_submit", ackTool: "bad name!" } }), { submitTool: "my_submit", ackTool: DEFAULT_ACK_TOOL });
  assert.equal(acksFrom(null).size, 0);
  assert.equal(acksFrom("x").size, 0);
  assert.ok(followupPrompt([]).includes("0 entries"));
});
