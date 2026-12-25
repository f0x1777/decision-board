import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { checkRefs } from "../scripts/check-refs.mjs";
import { compareImageSrc, compareRelative, diffWords, readComparisons, validateComparison } from "../src/compare.js";
import { acceptTarget } from "../src/decide.js";
import { translate } from "../src/i18n.js";
import { itemQuestions, turn } from "../src/model.js";
import { annotateAnswers } from "../src/writers.js";
import { comparisons, item, questions } from "./fixtures/compare-board.js";

const base = comparisons[0];

test("diffWords keeps both versions intact and groups a rewritten phrase", () => {
  const before = "Loose leaf tea for your home.\nSee products.";
  const after = "Fresh tea for your kitchen.\nSee our products.";
  const parts = diffWords(before, after);
  const rebuild = (own) => parts.filter((p) => p.type === "same" || p.type === own).map((p) => p.text).join("");
  assert.equal(rebuild("del"), before);
  assert.equal(rebuild("ins"), after);
  assert.deepEqual(parts.slice(0, 2), [{ type: "del", text: "Loose leaf" }, { type: "ins", text: "Fresh" }]);
  assert.deepEqual(diffWords("same text", "same text"), [{ type: "same", text: "same text" }]);
  assert.deepEqual(diffWords("", "new"), [{ type: "ins", text: "new" }]);
});

test("sources outside compare/ and unsafe schemes are refused", () => {
  for (const ok of ["compare/a.png", "compare/shop/home-v2.html"]) assert.equal(compareRelative(ok), ok);
  const bad = [
    "a.png", "/compare/a.png", "compare/../secret", "compare/%2e%2e/secret", "compare/.\t./secret", "compare/a\\..\\b",
    "compare/a.png?x=1", "//evil.example/compare/a", "javascript:alert(1)", "data:text/html,x", "https://evil.example/a.html",
  ];
  for (const src of bad) assert.equal(compareRelative(src), null, src);
  assert.equal(compareImageSrc("https://example.com/a.png?v=2"), "https://example.com/a.png?v=2");
  for (const src of ["http://example.com/a.png", "data:image/png;base64,AA", "https://example.com/a/../b.png", "https://example.com/%2E%2E/b.png", "file:///etc/passwd"]) {
    assert.equal(compareImageSrc(src), null, src);
  }
});

test("an invalid pair says why, in both locales", () => {
  const cases = [
    [null, "cmp.bad.object"],
    [{ ...base, current: null, proposed: null }, "cmp.bad.bothNull"],
    [{ ...base, kind: "video" }, "cmp.bad.kind"],
    [{ ...base, current: undefined }, "cmp.bad.side"],
    [{ ...comparisons[2], proposed: { src: "https://example.com/x.html" } }, "cmp.bad.html"],
    [{ ...comparisons[1], proposed: { images: [{ viewport: "desktop", src: "http://example.com/a.png" }] } }, "cmp.bad.src"],
    [{ ...base, proposed: { text: "x", capturedAt: "yesterday" } }, "cmp.bad.date"],
  ];
  for (const [spec, key] of cases) {
    const result = validateComparison(spec);
    assert.equal(result.ok, false);
    assert.equal(result.key, key);
    for (const locale of ["en", "es"]) assert.notEqual(translate(locale, key), key);
  }
  const twice = readComparisons({ comparisons: [base, base] });
  assert.equal(twice[1].key, "cmp.bad.duplicate");
  assert.equal(readComparisons({ comparisons: Array(13).fill(base) }).at(-1).key, "cmp.bad.tooMany");
});

test("a decision stays with the operator until every linked question is answered", () => {
  const open = structuredClone(questions);
  const state = { items: [item], questions: open };
  assert.equal(turn(item, state), "you");
  open[0].answer = { choice: "B" };
  assert.equal(turn(item, state), "you");
  open[1].answer = { choice: "yes" };
  assert.equal(turn(item, state), "resolved");
});

test("a question asked only by a pair that cannot be drawn does not hold the item", () => {
  const broken = { ...item, comparisons: [{ ...comparisons[2], proposed: { src: "nope.html" } }] };
  const state = { items: [broken], questions: [{ ...questions[0], answer: { choice: "A" } }, questions[1]] };
  assert.equal(turn(broken, state), "resolved");
});

test("check-refs reports broken pairs and missing questions", () => {
  const board = { items: [{ ...item, comparisons: [{ ...base, question: "q-none" }, { ...base, id: "x", kind: "video" }] }], questions };
  const problems = checkRefs(board).join("\n");
  assert.match(problems, /asks question "q-none", which does not exist/);
  assert.match(problems, /cannot be shown: The kind must be/);
});

test("the schema accepts the fixture and refuses what the page refuses", () => {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(JSON.parse(readFileSync(new URL("../schema/board.schema.json", import.meta.url))), "board");
  const check = ajv.getSchema("board#/$defs/comparison");
  for (const pair of comparisons) assert.ok(check(pair), JSON.stringify(check.errors));
  for (const pair of [
    { ...base, current: null, proposed: null },
    { ...comparisons[2], proposed: { src: "compare/../x.html" } },
    { ...comparisons[1], proposed: { images: [{ viewport: "desktop", src: "http://example.com/a.png" }] } },
  ]) {
    assert.equal(check(pair), false, JSON.stringify(pair));
  }
});

const answered = (q, choice) => ({ ...q, answer: { choice } });
const linked = (id) => ({ ...base, id, question: id });
const asks = (id, itemId) => ({ id, item: itemId, prompt: id, options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });

test("accept never acts on a question that is already answered", () => {
  const it = { id: "D1", kind: "decision", question: "q1", recommendation: { option: "a" }, comparisons: [linked("q2")] };
  const state = { items: [it], questions: [answered(asks("q1", "D1"), "b"), asks("q2", "D1")] };
  assert.equal(acceptTarget(it, state), null);
});

test("open linked questions reach the operator without item.question, and check-refs names the gap", () => {
  const it = { id: "D2", kind: "decision", title: "Two pairs", comparisons: [linked("q1"), linked("q2")] };
  const questions = [asks("q1", "D2"), asks("q2", "D2")];
  const state = { items: [it], questions };
  assert.equal(turn(it, state), "you");
  questions[0].answer = { choice: "a" };
  assert.equal(turn(it, state), "you");
  questions[1].answer = { choice: "a" };
  assert.equal(turn(it, state), "resolved");
  assert.match(checkRefs({ items: [it], questions }).join("\n"), /set item\.question/);
});

test("a pair cannot ask another item's question", () => {
  const it = { id: "D3", kind: "decision", question: "q3", comparisons: [linked("q4")] };
  const state = { items: [it, { id: "D4", kind: "decision", question: "q4" }], questions: [asks("q3", "D3"), asks("q4", "D4")] };
  assert.deepEqual(itemQuestions(it, state).map((q) => q.id), ["q3"]);
  const [entry] = readComparisons(it, state.questions);
  assert.equal(entry.ok, false);
  assert.equal(entry.key, "cmp.bad.foreign");
  assert.match(checkRefs(state).join("\n"), /belongs to item D4/);
});

test("answers to pair questions name the item's agent", () => {
  const board = {
    items: [{ id: "D5", kind: "decision", agent: "designer", question: "q5", comparisons: [linked("q6")] }],
    questions: [asks("q5", "D5"), asks("q6", "D5")],
  };
  const out = annotateAnswers({ answers: [{ question: "q5" }, { question: "q6" }] }, board);
  assert.deepEqual(out.answers.map((a) => a.agent), ["designer", "designer"]);
});
