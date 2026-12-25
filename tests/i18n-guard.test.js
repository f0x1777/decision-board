import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { TABLES, translate } from "../src/i18n.js";
import { eagerTranslations, scanSources, visibleStrings } from "./helpers/visible-strings.js";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const sourceFiles = () =>
  [...readdirSync(SRC), ...readdirSync(`${SRC}/views`).map((f) => `views/${f}`)].filter((f) => f.endsWith(".js") && f !== "i18n.js");

// Strings that look like page text and are not translated on purpose. An entry is `file|start of the string`.
const ALLOWED = [
  // Key names printed on keycaps.
  "app.js|Esc", "app.js|Enter", "views/focus.js|Esc",
  // Read by agents or written to GitHub, not by the person looking at the page.
  "chatgpt.js|Untrusted viewer input", "dbsync.js|Unknown inbox kind", "ghlink.js|Decision board",
  "github.js|Decision board", "github.js|{}\nEntries from the decision board",
  // The exact phrase the agent side matches.
  "confirmbtn.js|Confirmo tal cual",
  // Product name; month names already picked by locale; an unused nav label (the nav renders `nav.<id>`).
  "model.js|Linear", "sprints.js|Sprint del", "sprints.js|Sprint from", "app.js|Who's doing what",
  // An i18n key in a list, and JSON examples shown as code.
  "views/analytics.js|an.chart.oneDay", "views/pipeline.js|{ \"type\"", "views/register.js|{\n",
];

test("every UI key exists in both languages, with the same placeholders", () => {
  assert.deepEqual(Object.keys(TABLES.es).sort(), Object.keys(TABLES.en).sort());
  const holes = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  // A Spanish sentence may drop an English plural suffix, never a value it was given.
  for (const key of Object.keys(TABLES.en)) {
    assert.deepEqual(holes(TABLES.es[key]), holes(TABLES.en[key]), key);
  }
});

test("every literal key passed to a translator exists", () => {
  for (const file of sourceFiles()) {
    const source = readFileSync(`${SRC}/${file}`, "utf8");
    for (const [, key] of source.matchAll(/\b(?:t|tn|tx|lazyPair\("[\w]+",\s*)\(?"([a-z][\w]*(?:\.[\w]+)+)"/g)) {
      assert.notEqual(translate("en", key), key, `${file}: ${key}`);
    }
  }
});

test("no new hard-coded visible string in src/", () => {
  const found = scanSources(SRC).filter((hit) => !ALLOWED.some((entry) => `${hit.file}|${hit.text}`.startsWith(entry)));
  assert.deepEqual(found.map((hit) => `${hit.file}:${hit.line} ${JSON.stringify(hit.text)}`), []);
});

test("no translation runs at import time, before the board locale is known", () => {
  const found = sourceFiles().flatMap((file) => eagerTranslations(readFileSync(`${SRC}/${file}`, "utf8")).map((line) => `${file}:${line}`));
  assert.deepEqual(found, []);
});

test("the guard sees what it claims to see", () => {
  const texts = (source) => visibleStrings(source).map((hit) => hit.text);
  assert.deepEqual(texts('h("p", null, "Nothing here")'), ["Nothing here"]);
  assert.deepEqual(texts('h("th", null, ["Total"])'), ["Total"]);
  assert.deepEqual(texts('h("button", { "aria-label": "Close" })'), ["Close"]);
  assert.deepEqual(texts('h("p.note", null, t("ui.views"), state === "done")'), []);
  assert.deepEqual(eagerTranslations('const A = [t("ui.views")];'), [1]);
  assert.deepEqual(eagerTranslations('const A = { get b() { return t("ui.views"); } };\nconst c = () => t("ui.views");'), []);
});
