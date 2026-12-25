import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { check, fields, otherLanguage, run } from "../scripts/check-locale.mjs";

const EN_TEXT = "The greenhouse sensor is waiting for a new battery.";
const ES_TEXT = "El sensor del invernadero está esperando una batería nueva.";

const board = (locale) => ({
  project: { id: "greenhouse", locale },
  items: [
    { id: "GH-1", status: "todo", title: EN_TEXT, summary: ES_TEXT, steps: [{ label: EN_TEXT }], action: { text: ES_TEXT }, links: [{ title: EN_TEXT }] },
    { id: "GH-2", status: "done", title: EN_TEXT },
  ],
  questions: [{ id: "Q-1", item: "GH-1", prompt: ES_TEXT, options: [{ id: "A", label: EN_TEXT }] }, { id: "Q-2", item: "GH-2", prompt: EN_TEXT }],
  packages: [{ id: "PK-1", item: "GH-1", what: EN_TEXT, undo: ES_TEXT, object: { note: EN_TEXT } }],
});

test("open cards, questions and packages are reported in the other language only", () => {
  const where = (locale) => check(board(locale)).map((f) => `${f.id} ${f.field}`);
  assert.deepEqual(where("es"), ["GH-1 title", "GH-1 steps.0.label", "Q-1 options.A.label", "PK-1 what"]);
  assert.deepEqual(where("en"), ["GH-1 summary", "GH-1 action.text", "Q-1 prompt", "PK-1 undo"]);
  assert.ok(!fields(board("es")).some((f) => f.id === "GH-2" || f.id === "Q-2"));
});

test("it stays quiet when it cannot tell, and ignores code, quotes, URLs and names", () => {
  for (const text of [
    "Deploy staging",
    "Merge PR #12",
    "Correr `the job and then wait for it` en producción",
    "El botón dice «Wait for the next run of this» y no se toca",
    'El error es "there is no room for this" en el registro',
    "Ver https://example.org/how-to-run-the-job-with-this",
    "Revisar max_rows_for_the_job y src/the/of/and.js",
    "Comprar el diario The Times of the North",
  ]) assert.equal(otherLanguage(text, "es"), null, text);
  assert.equal(otherLanguage("Call the Sociedad de Fomento de la Costa", "en"), null);
});

test("one foreign sentence inside a mixed field is found and quoted as written", () => {
  assert.equal(otherLanguage("La batería llegó ayer. The sensor is still not reporting to the hub.", "es"), "The sensor is still not reporting to the hub.");
});

test("the baseline silences known findings, can only shrink, and sees edited text", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "check-locale-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "board.json");
  const baseline = join(dir, "baseline.json");
  const save = (value) => writeFileSync(file, JSON.stringify(value));
  const quiet = () => {};
  const go = (...extra) => run([file, ...extra], quiet, quiet);
  const entries = () => JSON.parse(readFileSync(baseline, "utf8")).entries.length;

  const data = board("es");
  save(data);
  assert.equal(go(), 1);
  assert.equal(go("--baseline", baseline), 2, "a missing baseline is an error, not a pass");
  assert.equal(go("--baseline", baseline, "--init-baseline"), 0);
  assert.equal(go("--baseline", baseline, "--init-baseline"), 2, "it is never regenerated");
  assert.equal(go("--baseline", baseline), 0);

  data.items[0].title = "The hub is still not answering the sensor.";
  save(data);
  assert.equal(go("--baseline", baseline), 1, "edited text is checked again");
  assert.equal(go("--baseline", baseline, "--update-baseline"), 1, "updating never adds it");
  assert.equal(entries(), 3);
  data.items[0].title = ES_TEXT;
  save(data);
  assert.equal(go("--baseline", baseline), 0);
});

test("wrong use and unreadable input exit 2", () => {
  const quiet = () => {};
  assert.equal(run([], quiet, quiet), 2);
  assert.equal(run(["/nonexistent/board.json"], quiet, quiet), 2);
});
