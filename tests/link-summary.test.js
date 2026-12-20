import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const schema = JSON.parse(read("schema/board.schema.json"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
const sample = JSON.parse(read("data/sample.json"));
const validateLink = (link) => {
  const board = structuredClone(sample);
  board.items[0].links = [{ title: "t", state: "open", url: "https://github.com/o/r/pull/1", ...link }];
  return validate(board);
};

test("a link may carry a summary of at most 280 characters", () => {
  assert.equal(validateLink({ type: "pr", number: 1, summary: "x".repeat(280) }), true);
  assert.equal(validateLink({ type: "pr", number: 1 }), true);
  assert.equal(validateLink({ type: "pr", number: 1, summary: "x".repeat(281) }), false);
  assert.equal(validateLink({ type: "pr", number: 1, summary: 5 }), false);
});

test("workChips renders link.summary as a muted expandable line, capped at 280", () => {
  const src = read("src/views/signals.js");
  assert.match(src, /export function linkSummary/);
  assert.match(src, /slice\(0, 280\)/);
  assert.match(src, /h\("div\.wchip-wrap", null, chip, sum\)/);
  assert.match(read("src/styles.css"), /\.wsum\{[^}]*color:var\(--mute\)/);
});
