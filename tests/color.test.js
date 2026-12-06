import assert from "node:assert/strict";
import test from "node:test";
import { hashProjectColor, PROJECT_PALETTE, resolveProjectColor, sanitizeColor } from "../src/model.js";
import { readProjectColors, writeProjectColor } from "../src/prefs.js";

test("sanitizeColor keeps hex and tokens and drops the rest", () => {
  assert.equal(sanitizeColor("#AbC"), "#abc");
  assert.equal(sanitizeColor("#2231DD"), "#2231dd");
  assert.equal(sanitizeColor("#2231dd80"), "#2231dd80");
  assert.equal(sanitizeColor(" Amber "), "amber");
  assert.equal(sanitizeColor("url(https://evil.example)"), "");
  assert.equal(sanitizeColor("#gg0000"), "");
  assert.equal(sanitizeColor(""), "");
  assert.equal(sanitizeColor(null), "");
});

test("the same project id always hashes to the same palette color", () => {
  const first = hashProjectColor("field-notes");
  assert.equal(hashProjectColor("field-notes"), first);
  assert.ok(PROJECT_PALETTE.includes(first));
  assert.notEqual(hashProjectColor("field-notes"), hashProjectColor(""));
});

test("resolveProjectColor prefers override, then the board, then the index, then the hash", () => {
  assert.equal(resolveProjectColor({ id: "quarry", board: "#2231dd", index: "#b45309", override: "#0b7a55" }), "#0b7a55");
  assert.equal(resolveProjectColor({ id: "quarry", board: "#2231dd", index: "not-a-color", override: "url(https://evil.example)" }), "#2231dd");
  assert.equal(resolveProjectColor({ id: "quarry", board: "", index: "violet" }), "violet");
  assert.equal(resolveProjectColor({ id: "quarry" }), hashProjectColor("quarry"));
});

test("a local color override is not part of the answers export", () => {
  assert.equal(writeProjectColor("quarry", "#B45309").quarry, "#b45309");
  assert.equal(readProjectColors().quarry, "#b45309");
  writeProjectColor("quarry", "nope");
  assert.equal(readProjectColors().quarry, undefined);
  writeProjectColor("bad id", "#2231dd");
  assert.equal(readProjectColors()["bad id"], undefined);
});
