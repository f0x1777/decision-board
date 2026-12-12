import test from "node:test";
import assert from "node:assert/strict";
import {
  availability,
  cleanModelGuide,
  compactNumber,
  coordinatorModels,
  modelSlot,
  tokenReport,
  tierGroups,
  tokenSlices,
  usageByModel,
  versionPolicy,
} from "../src/modelguide.js";
import { latestOverride, routingChange } from "../src/stack.js";
import { createLocalStore, emptyOverlay, resolveState } from "../src/store.js";

const WINDOW = { today: "2026-12-09", sprintStart: "2026-12-01", sprintEnd: "2026-12-14" };

function board() {
  return {
    project: { id: "demo", routingEditable: true },
    people: [
      { id: "you", name: "You", kind: "human" },
      { id: "lead", name: "Lead coordinator", kind: "agent", model: "opus" },
      { id: "data", name: "Data group", kind: "agent", model: "Some free text model" },
      { id: "web", name: "Web group", kind: "agent" },
    ],
    roster: [
      { id: "opus", name: "Opus 5", kind: "model", provider: "anthropic", tier: "B", version: "5.5", versionPolicy: "latest", bestFor: "Reviews", costTier: "high" },
      { id: "sonnet", name: "Sonnet", kind: "model", provider: "anthropic", tier: "C", versionPolicy: "pinned", version: "4.6" },
      { id: "gpt", name: "GPT", kind: "model", provider: "openai", tier: "A" },
      { id: "grok", name: "Grok", kind: "model", provider: "xai" },
      { id: "old", name: "Old", kind: "model", provider: "anthropic", status: "retired" },
      { id: "bot", name: "Bot", kind: "tool" },
    ],
    providers: [
      { id: "anthropic", name: "Anthropic", status: "connected" },
      { id: "openai", name: "OpenAI", status: "limited", until: "2026-12-12" },
      { id: "xai", name: "xAI", status: "disabled" },
    ],
    routing: [{ taskClass: "code", primary: "sonnet" }],
    modelGuide: {
      lead: "Write with one family, review with the other.",
      tiers: [
        { key: "A", label: "Audit", summary: "Audits and arbitration", guard: "One verdict per question", use: ["Release audit"] },
        { key: "B", label: "Bulk", summary: "Most of the sprint" },
        { key: "C", label: "Cheap", summary: "Volume" },
      ],
      escalation: ["C to B on a material discrepancy"],
      anti: ["Two tier A models on the same thing"],
    },
    usageMeta: { generatedAt: "2026-12-09T04:00:00Z", note: "tokens = input+output" },
    usage: [
      { date: "2026-12-09", member: "opus", runs: 2, tokens: 1000 },
      { date: "2026-12-08", member: "opus", runs: 3, kind: "review", tokens: 500 },
      { date: "2026-12-01", member: "opus", runs: 5, tokens: 2000 },
      { date: "2026-12-05", member: "sonnet", runs: 1 },
      { date: "2026-12-06", member: "gpt", runs: 4, tokens: 300 },
      { date: "2026-12-07", member: "gpt", runs: 1 },
      { date: "2026-11-20", member: "grok", runs: 4, tokens: 99 },
    ],
  };
}

test("cleanModelGuide keeps a valid guide, usage meta and the new roster fields", () => {
  const b = board();
  b.roster[0].bestFor = "  Reviews \n and specs ";
  b.roster[1].versionPolicy = "sometimes";
  b.roster[2].tier = "not a tier!";
  b.modelGuide.tiers.push({ label: "no key" });
  b.modelGuide.escalation.push(42);
  b.usageMeta.generatedAt = "yesterday";
  const issues = [];
  cleanModelGuide(b, issues);
  assert.equal(b.roster[0].bestFor, "Reviews and specs");
  assert.equal(b.roster[1].versionPolicy, undefined);
  assert.equal(b.roster[2].tier, undefined);
  assert.equal(b.modelGuide.tiers.length, 3);
  assert.deepEqual(b.modelGuide.escalation, ["C to B on a material discrepancy"]);
  assert.equal(b.usageMeta.generatedAt, undefined);
  assert.equal(b.usageMeta.note, "tokens = input+output");
  for (const path of ["/roster/1/versionPolicy", "/roster/2/tier", "/modelGuide/tiers/3/key", "/usageMeta/generatedAt"]) {
    assert.ok(issues.some((i) => i.path === path), `issue at ${path}`);
  }
});

test("cleanModelGuide drops a guide that is not an object and leaves absent fields absent", () => {
  const issues = [];
  const b = { roster: [], modelGuide: "text", usageMeta: [] };
  cleanModelGuide(b, issues);
  assert.equal(b.modelGuide, undefined);
  assert.equal(b.usageMeta, undefined);
  const plain = { roster: [{ id: "x", name: "X", kind: "model" }] };
  cleanModelGuide(plain, []);
  assert.deepEqual(Object.keys(plain), ["roster"]);
});

test("availability comes from the member and its provider; an elapsed limit is available", () => {
  const b = board();
  const at = (id, today = "2026-12-09") => availability(b, b.roster.find((m) => m.id === id), today).status;
  assert.equal(at("opus"), "available");
  assert.equal(at("gpt"), "limited");
  assert.equal(availability(b, b.roster[2], "2026-12-09").until, "2026-12-12");
  // The quota reset day is past: the provider row is stale, the model is usable.
  assert.equal(at("gpt", "2026-12-13"), "available");
  assert.equal(at("grok"), "disabled");
  assert.equal(at("old"), "disabled");
  // No provider named: nothing says it is limited.
  assert.equal(at("bot"), "available");
});

test("tierGroups follows the guide order, keeps tierless models last and leaves agents out", () => {
  const groups = tierGroups(board());
  assert.deepEqual(groups.map((g) => g.key), ["A", "B", "C", ""]);
  assert.deepEqual(groups[0].models.map((m) => m.id), ["gpt"]);
  assert.deepEqual(groups[1].models.map((m) => m.id), ["opus"]);
  assert.equal(groups[0].label, "Audit");
  assert.deepEqual(groups[3].models.map((m) => m.id), ["grok", "old"]);
  // A tier only on the roster still gets a column.
  const b = board();
  delete b.modelGuide;
  assert.deepEqual(tierGroups(b).map((g) => g.key), ["A", "B", "C", ""]);
});

test("usageByModel sums runs and tokens per window and says when tokens are missing", () => {
  const rows = usageByModel(board(), WINDOW);
  const opus = rows.find((r) => r.id === "opus");
  assert.equal(opus.runs7, 5);
  assert.equal(opus.runsSprint, 10);
  assert.equal(opus.tokens7, 1500);
  assert.equal(opus.tokensSprint, 3500);
  assert.equal(opus.partialSprint, false);
  // Runs without any token figure: unknown, never zero.
  const sonnet = rows.find((r) => r.id === "sonnet");
  assert.equal(sonnet.runsSprint, 1);
  assert.equal(sonnet.tokensSprint, null);
  assert.equal(sonnet.tokens7, null);
  // Some rows with tokens, some without: a lower bound, flagged partial.
  const gpt = rows.find((r) => r.id === "gpt");
  assert.equal(gpt.tokensSprint, 300);
  assert.equal(gpt.partialSprint, true);
  // Usage outside both windows does not make a row; members with no usage are not listed.
  assert.equal(rows.find((r) => r.id === "grok"), undefined);
  assert.equal(rows.find((r) => r.id === "bot"), undefined);
  // Largest token count first, unknown tokens after known ones.
  assert.deepEqual(rows.map((r) => r.id), ["opus", "gpt", "sonnet"]);
});

test("tokenSlices keeps at most six slices and folds the tail into Other", () => {
  const rows = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id, i) => ({ id, name: id.toUpperCase(), tokensSprint: (8 - i) * 100 }));
  rows.push({ id: "z", name: "Z", tokensSprint: null });
  const { slices, total } = tokenSlices(rows, "tokensSprint");
  assert.equal(total, 3600);
  assert.equal(slices.length, 6);
  assert.deepEqual(slices.slice(0, 5).map((s) => s.id), ["a", "b", "c", "d", "e"]);
  const other = slices[5];
  assert.equal(other.other, true);
  assert.equal(other.value, 300 + 200 + 100);
  assert.deepEqual(other.members, ["F", "G", "H"]);
  assert.equal(Math.round(slices[0].share * 1000), 222);
  // Six or fewer models: no Other slice.
  const few = tokenSlices(rows.slice(0, 6), "tokensSprint");
  assert.equal(few.slices.length, 6);
  assert.ok(!few.slices.some((s) => s.other));
  assert.deepEqual(tokenSlices([{ id: "x", tokensSprint: null }], "tokensSprint"), { slices: [], total: 0 });
});

test("modelSlot follows roster order of models, not rank", () => {
  const b = board();
  assert.equal(modelSlot(b, "opus"), 1);
  assert.equal(modelSlot(b, "gpt"), 3);
  assert.equal(modelSlot(b, "bot"), 0);
  assert.equal(modelSlot(b, "missing"), 0);
});

test("compactNumber shortens token counts", () => {
  assert.equal(compactNumber(950), "950");
  assert.equal(compactNumber(74480), "74.5K");
  assert.equal(compactNumber(1816329), "1.8M");
  assert.equal(compactNumber(412_300_000), "412M");
  assert.equal(compactNumber(2_100_000_000), "2.1B");
});

test("coordinatorModels names each agent's model through the roster", () => {
  const rows = coordinatorModels(board());
  assert.deepEqual(rows.map((r) => r.person.id), ["lead", "data", "web"]);
  assert.equal(rows[0].member.id, "opus");
  assert.equal(rows[0].label, "Opus 5");
  assert.equal(rows[1].member, null);
  assert.equal(rows[1].label, "Some free text model");
  assert.equal(rows[2].label, "");
});

test("a version policy change is a routing override for one roster member", () => {
  const b = board();
  assert.deepEqual(routingChange(b, { agentId: "opus", versionPolicy: "pinned", version: "5.4" }), { agentId: "opus", versionPolicy: "pinned", version: "5.4" });
  assert.deepEqual(routingChange(b, { agentId: "sonnet", versionPolicy: "latest", version: "4.6" }), { agentId: "sonnet", versionPolicy: "latest" });
  // Pinning without a version pins the version the board shows.
  assert.deepEqual(routingChange(b, { agentId: "opus", versionPolicy: "pinned" }), { agentId: "opus", versionPolicy: "pinned", version: "5.5" });
  assert.throws(() => routingChange(b, { agentId: "gpt", versionPolicy: "pinned" }), /version/);
  assert.throws(() => routingChange(b, { agentId: "opus", versionPolicy: "often" }), /latest or pinned/);
  assert.throws(() => routingChange(b, { taskClass: "code", versionPolicy: "latest" }), /roster member/);
  assert.throws(() => routingChange({ ...b, project: {} }, { agentId: "opus", versionPolicy: "latest" }), /read-only/);
});

test("versionPolicy reads the board and stays pending until the board matches", () => {
  const b = board();
  const none = versionPolicy(b, b.roster[0]);
  assert.deepEqual([none.policy, none.version, none.status], ["latest", "5.5", ""]);
  const gpt = versionPolicy(b, b.roster[2]);
  assert.equal(gpt.policy, null);
  const pinned = { ...b, routingOverrides: [{ id: "o1", agentId: "opus", versionPolicy: "pinned", version: "5.4" }] };
  const p = versionPolicy(pinned, pinned.roster[0]);
  assert.deepEqual([p.policy, p.version, p.status], ["pinned", "5.4", "pending"]);
  const done = structuredClone(pinned);
  done.roster[0].versionPolicy = "pinned";
  done.roster[0].version = "5.4";
  assert.equal(versionPolicy(done, done.roster[0]).status, "applied");
  // A model or effort change for the same member is not a version change, and the reverse.
  const mixed = { ...b, routingOverrides: [{ id: "o1", agentId: "opus", versionPolicy: "pinned", version: "5.4" }, { id: "o2", agentId: "opus", model: "auto", effort: "high" }] };
  assert.equal(versionPolicy(mixed, mixed.roster[0]).version, "5.4");
  assert.equal(latestOverride(mixed.routingOverrides, { agentId: "opus" }).id, "o2");
  assert.equal(latestOverride([mixed.routingOverrides[0]], { agentId: "opus" }), null);
});

test("a version override exports with the answers and reads as a log line", async () => {
  const map = new Map();
  const store = createLocalStore({ board: board(), env: { storage: undefined, localStorage: { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) } } });
  await store.load();
  await store.setRouting({ agentId: "sonnet", versionPolicy: "latest" });
  const exp = store.exportAnswers("2026-12-09T12:00:00Z");
  assert.equal(exp.routingOverrides.length, 1);
  assert.equal(exp.routingOverrides[0].versionPolicy, "latest");
  assert.equal(exp.routingOverrides[0].model, undefined);
  const state = resolveState(board(), { ...emptyOverlay(), routingOverrides: [{ id: "o1", at: "2026-12-09T12:00:00Z", agentId: "opus", versionPolicy: "pinned", version: "5.4" }] });
  assert.ok(state.activity.some((e) => e.text === "requested opus pinned to version 5.4"));
});

// ---------- review fixes (#53, Codex round 1) ----------

test("an explicit pin that is not a valid version is rejected, never swapped for the published one", () => {
  const b = board();
  assert.throws(() => routingChange(b, { agentId: "sonnet", versionPolicy: "pinned", version: "4.7?" }), /not a valid version/);
  assert.throws(() => routingChange(b, { agentId: "sonnet", versionPolicy: "pinned", version: "   " }), /not a valid version/);
  // A model with no published version can be pinned when the operator names one.
  assert.deepEqual(routingChange(b, { agentId: "gpt", versionPolicy: "pinned", version: "5.3" }), { agentId: "gpt", versionPolicy: "pinned", version: "5.3" });
});

test("a version request logs as a request, not as done", () => {
  const pinned = resolveState(board(), { ...emptyOverlay(), routingOverrides: [{ id: "o1", at: "2026-12-09T12:00:00Z", agentId: "opus", versionPolicy: "pinned", version: "5.4" }] });
  assert.ok(pinned.activity.some((e) => e.text === "requested opus pinned to version 5.4"));
  const latest = resolveState(board(), { ...emptyOverlay(), routingOverrides: [{ id: "o2", at: "2026-12-09T12:00:00Z", agentId: "sonnet", versionPolicy: "latest" }] });
  assert.ok(latest.activity.some((e) => e.text === "requested sonnet on the latest version"));
});

test("tokenReport names partial and missing counts and tells explicit zeros from no counts", () => {
  const rows = usageByModel(board(), WINDOW);
  const r = tokenReport(rows, "tokensSprint");
  assert.equal(r.total, 3800);
  assert.deepEqual(r.partial, ["GPT"]);
  assert.deepEqual(r.missing, ["Sonnet"]);
  assert.equal(r.state, "counted");
  const zero = tokenReport([{ id: "a", name: "A", runsSprint: 2, tokensSprint: 0, partialSprint: false }], "tokensSprint");
  assert.equal(zero.state, "zero");
  const none = tokenReport([{ id: "a", name: "A", runsSprint: 2, tokensSprint: null, partialSprint: false }], "tokensSprint");
  assert.equal(none.state, "missing");
});

test("the coordinator instructions apply the latest model/effort entry and the latest version entry independently", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["AGENTS.md", "INSTALL-FOR-AGENTS.md", "docs/data-model.md"]) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(text, /latest model\/effort entry and the latest version-policy entry/i, file);
    assert.match(text, /writes? only (?:that entry's|its) fields/i, file);
  }
});
