import test from "node:test";
import assert from "node:assert/strict";
import { cleanModels, hasModels, modelLabel, modelsSummary, providerFor, usageSummary } from "../src/providers.js";
import { normalizeLocale, setLocale, t, translate } from "../src/i18n.js";
import { parseLocationHash } from "../src/catalog.js";
import { mergeBoards } from "../src/writers.js";

function board() {
  return {
    project: { id: "demo", locale: "es" },
    roster: [
      { id: "opus", name: "Opus", kind: "model", provider: "anthropic" },
      { id: "sonnet", name: "Sonnet", kind: "model", provider: "Anthropic" },
      { id: "gpt", name: "GPT", kind: "model", provider: "openai" },
      { id: "grok", name: "Grok", kind: "model", provider: "xai" },
      { id: "local", name: "Local", kind: "tool" },
      { id: "old", name: "Old", kind: "model", provider: "anthropic", status: "retired" },
    ],
    providers: [
      { id: "anthropic", name: "Anthropic", status: "connected", docsUrl: "https://example.com/docs" },
      { id: "openai", name: "OpenAI", status: "limited", note: "quota exhausted until Dec 12", until: "2026-12-12" },
      { id: "xai", name: "xAI", status: "disabled", note: "account suspended" },
    ],
    usage: [
      { date: "2026-12-09", member: "opus", runs: 2, costUsd: 1.5, tokens: 1000 },
      { date: "2026-12-08", member: "opus", runs: 3, kind: "work" },
      { date: "2026-12-01", member: "opus", runs: 5 },
      { date: "2026-12-05", member: "sonnet", runs: 1 },
      { date: "2026-11-20", member: "gpt", runs: 4 },
    ],
    items: [{ id: "A-1", title: "x", model: " opus ", reviewer: "gpt", modelWhy: "  touches   secrets " }],
  };
}

const WINDOW = { today: "2026-12-09", sprintStart: "2026-12-01", sprintEnd: "2026-12-14" };

test("cleanModels keeps valid providers, usage and item fields", () => {
  const b = board();
  const issues = [];
  cleanModels(b, issues);
  assert.deepEqual(issues, []);
  assert.equal(b.providers.length, 3);
  assert.equal(b.providers[0].docsUrl, "https://example.com/docs");
  assert.equal(b.usage.length, 5);
  assert.deepEqual({ m: b.items[0].model, r: b.items[0].reviewer, w: b.items[0].modelWhy }, { m: "opus", r: "gpt", w: "touches secrets" });
});

test("cleanModels drops what it cannot show and says why", () => {
  const b = board();
  b.providers.push({ id: "bad id" }, { id: "openai" }, { id: "x", status: "great", docsUrl: "http://insecure.example", until: "2026-13-40", note: "  " }, "nope");
  b.usage.push({ date: "2026-02-30", member: "opus", runs: 1 }, { date: "2026-12-09", member: "ghost", runs: 1 }, { date: "2026-12-09", member: "opus", runs: 1.5 }, { date: "2026-12-09", member: "opus", runs: -1 }, { date: "2026-12-02", member: "opus", runs: 1, costUsd: -2, tokens: 1.2 });
  const issues = [];
  cleanModels(b, issues);
  const paths = issues.map((i) => i.path);
  assert.ok(paths.includes("/providers/3/id"));
  assert.ok(paths.includes("/providers/4"));
  assert.ok(paths.includes("/providers/5/status"));
  assert.ok(paths.includes("/providers/5/docsUrl"));
  assert.ok(paths.includes("/providers/5/until"));
  assert.ok(paths.includes("/providers/6"));
  assert.equal(b.providers.find((p) => p.id === "x").docsUrl, undefined);
  assert.equal(b.providers.find((p) => p.id === "x").status, undefined);
  assert.equal(b.usage.length, 6); // the last row keeps its runs, loses cost and tokens
  assert.equal(b.usage[5].costUsd, undefined);
  assert.equal(b.usage[5].tokens, undefined);
});

test("duplicate usage rows (same date, member, kind) are dropped and reported", () => {
  const b = board();
  b.usage.push({ date: "2026-12-09", member: "opus", runs: 99, costUsd: 99 }, { date: "2026-12-09", member: "opus", runs: 7, kind: "review" });
  const issues = [];
  cleanModels(b, issues);
  assert.equal(b.usage.length, 6); // the 99-run duplicate is gone, the "review" row is a different key
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /Duplicate usage row/);
  const u = usageSummary(b, WINDOW);
  assert.equal(u.members.get("opus").runs7, 12); // 2 + 3 + 7, not 99
  assert.equal(u.members.get("opus").costUsd, 1.5);
});

test("a provider that never ran still has zeros and no last use", () => {
  const b = board();
  b.usage = b.usage.filter((r) => r.member !== "gpt");
  cleanModels(b, []);
  const u = usageSummary(b, WINDOW);
  const openai = u.providers.get("openai");
  assert.ok(openai);
  assert.equal(openai.runs7, 0);
  assert.equal(openai.lastUsed, null);
  assert.equal(openai.series.length, 7);
  assert.ok(u.providers.get("")); // "local" names no provider
  assert.ok(u.providers.get("xai"));
});

test("javascript: and other non-https docs links are rejected", () => {
  const b = { providers: [{ id: "a", docsUrl: "javascript:alert(1)" }, { id: "b", docsUrl: "https://ok.example/x" }] };
  cleanModels(b, []);
  assert.equal(b.providers[0].docsUrl, undefined);
  assert.equal(b.providers[1].docsUrl, "https://ok.example/x");
});

test("locale: a bad value is dropped, an unsupported one falls back to English", () => {
  const bad = { project: { locale: "español!" } };
  const issues = [];
  cleanModels(bad, issues);
  assert.equal(bad.project.locale, undefined);
  assert.equal(issues[0].path, "/project/locale");
  const fr = { project: { locale: "fr" } };
  const frIssues = [];
  cleanModels(fr, frIssues);
  assert.equal(frIssues.length, 1);
  assert.equal(normalizeLocale("fr"), "en");
  const ok = { project: { locale: "es-AR" } };
  const okIssues = [];
  cleanModels(ok, okIssues);
  assert.deepEqual(okIssues, []);
});

test("providerFor matches by id first, then by name without case", () => {
  const b = board();
  assert.equal(providerFor(b, b.roster[0]).id, "anthropic");
  assert.equal(providerFor(b, b.roster[1]).id, "anthropic"); // "Anthropic" is the name
  assert.equal(providerFor(b, { provider: "Mystery" }), null);
  assert.equal(providerFor(b, b.roster[4]), null);
});

test("usageSummary: 7-day window, sprint window, share, last used", () => {
  const b = board();
  cleanModels(b, []);
  const u = usageSummary(b, WINDOW);
  assert.equal(u.have, true);
  assert.deepEqual(u.dates, ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  const opus = u.members.get("opus");
  assert.equal(opus.runs7, 5);
  assert.equal(opus.runsSprint, 10); // 12-01, 12-08, 12-09
  assert.equal(opus.lastUsed, "2026-12-09");
  assert.deepEqual(opus.series.map((s) => s.runs), [0, 0, 0, 0, 0, 3, 2]);
  assert.equal(opus.costUsd, 1.5);
  assert.equal(opus.tokens, 1000);
  assert.equal(u.members.get("sonnet").runs7, 1);
  assert.equal(u.members.get("gpt").runsSprint, 0); // Nov 20 is outside the sprint
  assert.equal(u.members.get("gpt").lastUsed, "2026-11-20");
  assert.equal(u.totalSprint, 11);
  assert.equal(u.total7, 6);
  assert.ok(Math.abs(opus.share - 10 / 11) < 1e-9);
  // Provider rollup: opus + sonnet both resolve to "anthropic".
  assert.equal(u.providers.get("anthropic").runs7, 6);
  assert.equal(u.providers.get("anthropic").runsSprint, 11);
});

test("usageSummary: without sprint bounds the sprint figures cover all usage", () => {
  const b = board();
  cleanModels(b, []);
  const u = usageSummary(b, { today: "2026-12-09" });
  assert.equal(u.members.get("gpt").runsSprint, 4);
  assert.equal(u.totalSprint, 15);
});

test("usageSummary: idle means connected (or no provider), not retired, no runs in 7 days", () => {
  const b = board();
  cleanModels(b, []);
  const u = usageSummary(b, WINDOW);
  assert.ok(!u.idle.has("opus"));
  assert.ok(!u.idle.has("sonnet"));
  assert.ok(!u.idle.has("gpt")); // limited, not connected: not flagged
  assert.ok(!u.idle.has("grok")); // disabled
  assert.ok(u.idle.has("local")); // no provider named, no runs
  assert.ok(!u.idle.has("grok")); // named provider is disabled
  assert.ok(!u.idle.has("old")); // retired
  assert.equal(u.members.get("local").lastUsed, null);
});

test("idle needs an explicit connected provider, except when none is named", () => {
  const b = {
    roster: [
      { id: "a", name: "A", kind: "model", provider: "Nowhere" }, // matches no provider
      { id: "b", name: "B", kind: "model", provider: "nostatus" }, // provider without a status
      { id: "c", name: "C", kind: "model", provider: "up" },
      { id: "d", name: "D", kind: "tool" },
    ],
    providers: [{ id: "nostatus" }, { id: "up", status: "connected" }],
    usage: [{ date: "2026-12-09", member: "d", runs: 1 }],
  };
  cleanModels(b, []);
  const u = usageSummary(b, { today: "2026-12-09" });
  assert.deepEqual([...u.idle].sort(), ["c"]);
  assert.equal(modelsSummary(b, { today: "2026-12-09" }).idle, 1);
});

test("provider since and until must be days, not timestamps", () => {
  const b = { providers: [{ id: "p", since: "2026-12-07T00:00:00Z", until: "2026-12-12" }] };
  const issues = [];
  cleanModels(b, issues);
  assert.equal(b.providers[0].since, undefined);
  assert.equal(b.providers[0].until, "2026-12-12");
  assert.deepEqual(issues.map((i) => i.path), ["/providers/0/since"]);
});

test("usageSummary: a board that publishes no usage flags nothing idle", () => {
  const b = board();
  delete b.usage;
  cleanModels(b, []);
  const u = usageSummary(b, WINDOW);
  assert.equal(u.have, false);
  assert.equal(u.idle.size, 0);
  assert.equal(u.members.get("opus").runs7, 0);
});

test("usageSummary: usage for an unnamed provider still groups by its text", () => {
  const b = { roster: [{ id: "m", name: "M", kind: "model", provider: "Mystery" }], usage: [{ date: "2026-12-09", member: "m", runs: 2 }] };
  cleanModels(b, []);
  const u = usageSummary(b, { today: "2026-12-09" });
  assert.equal(u.providers.get("~Mystery").runs7, 2);
});

test("modelsSummary counts providers by status", () => {
  const b = board();
  cleanModels(b, []);
  const s = modelsSummary(b, WINDOW);
  assert.deepEqual(s.counts, { connected: 1, limited: 1, disabled: 1, not_configured: 0 });
  assert.equal(s.providers, 3);
  assert.equal(s.runs7, 6);
  assert.equal(s.idle, 1);
  assert.equal(hasModels({ providers: [{ id: "p" }] }), true);
  assert.equal(hasModels({}), false);
});

test("modelLabel resolves a roster id and keeps free text", () => {
  const b = board();
  assert.equal(modelLabel(b, "opus"), "Opus");
  assert.equal(modelLabel(b, "gpt-5 mini"), "gpt-5 mini");
  assert.equal(modelLabel(b, ""), "");
});

test("locale fallbacks: unknown locale, missing key, missing variable", () => {
  assert.equal(translate("es", "nav.models"), "Modelos");
  assert.equal(translate("es-AR", "nav.models"), "Modelos");
  assert.equal(translate("en", "nav.models"), "Models");
  assert.equal(translate("fr", "nav.models"), "Models");
  assert.equal(translate(undefined, "nav.models"), "Models");
  assert.equal(translate("es", "no.such.key"), "no.such.key");
  assert.equal(translate("es", "usage.runs7", { n: 4 }), "4 ejecuciones en 7 días");
  assert.equal(translate("es", "usage.runs7"), "{n} ejecuciones en 7 días");
  setLocale("es");
  assert.equal(t("nav.inbox"), "Bandeja");
  setLocale("xx");
  assert.equal(t("nav.inbox"), "Inbox");
});

test("the Spanish table translates the keys the views use", () => {
  for (const key of ["nav.inbox", "nav.models", "models.when", "provider.status.limited", "usage.idle", "overview.models", "item.modelWhy"]) {
    assert.notEqual(translate("es", key), translate("en", key), key);
  }
});

test("#stack is an alias of #models and #models is canonical", () => {
  const single = { multi: false, ids: [] };
  const models = parseLocationHash("#models", single);
  assert.equal(models.view, "models");
  assert.equal(models.redirect, null);
  const stack = parseLocationHash("#stack", single);
  assert.equal(stack.view, "models");
  assert.equal(stack.redirect, "#models");
  const multi = parseLocationHash("#/p/a/stack", { multi: true, ids: ["a"] });
  assert.equal(multi.view, "models");
  assert.equal(multi.redirect, "#/p/a/models");
});

test("mergeBoards merges providers by id and drops duplicate usage rows", () => {
  const a = { project: { id: "x" }, providers: [{ id: "p", name: "P" }], usage: [{ date: "2026-12-09", member: "m", runs: 1 }] };
  const b2 = { project: { id: "x" }, providers: [{ id: "p", name: "Other" }, { id: "q" }], usage: [{ date: "2026-12-09", member: "m", runs: 9 }, { date: "2026-12-08", member: "m", runs: 1 }] };
  const { board: merged, issues } = mergeBoards([{ src: "a", board: a }, { src: "b", board: b2 }]);
  assert.deepEqual(merged.providers.map((p) => p.id), ["p", "q"]);
  assert.equal(merged.usage.length, 2);
  assert.equal(merged.usage[0].runs, 1);
  assert.ok(issues.length >= 2);
});

// ---------- schema ----------

import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const validate = ajv.compile(read("schema/board.schema.json"));

test("schema: the models demo is valid and bad providers or usage rows are not", () => {
  const demo = read("data/models-demo.json");
  assert.equal(validate(demo), true, JSON.stringify(validate.errors));
  const bad = (patch) => {
    const b = structuredClone(demo);
    patch(b);
    return validate(b);
  };
  assert.equal(bad((b) => (b.providers[0].status = "great")), false);
  assert.equal(bad((b) => (b.providers[0].docsUrl = "http://insecure.example")), false);
  assert.equal(bad((b) => (b.providers[0].until = "soon")), false);
  assert.equal(bad((b) => (b.usage[0].runs = 1.5)), false);
  assert.equal(bad((b) => delete b.usage[0].member), false);
  assert.equal(bad((b) => (b.project.locale = "español")), false);
  assert.equal(bad((b) => (b.usage[0].date = "2026-02-30")), false);
  assert.equal(bad((b) => (b.providers[0].since = "2026-13-01")), false);
  assert.equal(bad((b) => (b.providers[0].until = "2026-02-30")), false);
  assert.equal(bad((b) => (b.project.home = "models")), true);
  assert.equal(bad((b) => (b.items[0].modelWhy = "x".repeat(401))), false);
});
