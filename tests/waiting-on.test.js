import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { WAIT_KINDS, WAIT_UNSPECIFIED, waitKind, waitingOnOf, waitingOnProblems } from "../src/model.js";
import { normalizeBoard } from "../src/lite.js";
import { checkRefs, waitingWarnings } from "../scripts/check-refs.mjs";
import { translate } from "../src/i18n.js";

const item = (over) => ({ id: "X-1", kind: "task", title: "T", status: "blocked", needs: "agent", ...over });

test("waitingOnOf keeps a valid value and trims it", () => {
  assert.deepEqual(waitingOnOf({ waitingOn: { kind: "pr", ref: " #12 ", note: " review pending " } }), { kind: "pr", ref: "#12", note: "review pending" });
  assert.deepEqual(waitingOnOf({ waitingOn: { kind: "operator" } }), { kind: "operator" });
});

test("waitingOnOf is null for anything that is not a known kind", () => {
  for (const bad of [undefined, null, "operator", [], { kind: "someone" }, { ref: "x" }]) assert.equal(waitingOnOf({ waitingOn: bad }), null);
});

test("card and pr need a ref; other kinds do not", () => {
  assert.equal(waitingOnProblems({ kind: "card" }).length, 1);
  assert.equal(waitingOnProblems({ kind: "pr", ref: " " }).length, 1);
  assert.deepEqual(waitingOnProblems({ kind: "card", ref: "A-1" }), []);
  assert.deepEqual(waitingOnProblems({ kind: "third" }), []);
  assert.deepEqual(waitingOnProblems(undefined), []);
  assert.ok(waitingOnProblems({ kind: "agent", extra: 1 }).length);
  assert.ok(waitingOnProblems({ kind: "agent", note: "x".repeat(301) }).length);
});

test("without waitingOn the group comes from status, and a blocked item says it has no reason", () => {
  assert.equal(waitKind(item({ status: "todo" })), "queued");
  assert.equal(waitKind(item({ status: "in_progress" })), "agent");
  assert.equal(waitKind(item({ status: "in_review" })), "agent");
  assert.equal(waitKind(item({ status: "blocked" })), WAIT_UNSPECIFIED);
  assert.equal(waitKind(item({ status: "blocked", waitingOn: { kind: "third" } })), "third");
  assert.equal(waitKind(item({ status: "blocked", waitingOn: { kind: "nope" } })), WAIT_UNSPECIFIED);
});

test("every kind has a label in English and Spanish, and none is the generic 'waiting on agent'", () => {
  for (const kind of [...WAIT_KINDS, WAIT_UNSPECIFIED]) {
    for (const locale of ["en", "es"]) {
      const label = translate(locale, `wait.group.${kind}`);
      assert.ok(label && label !== `wait.group.${kind}`, `${locale} ${kind}`);
      assert.doesNotMatch(label, /^(Waiting on agent|Esperando al agente)$/);
    }
  }
  assert.equal(translate("es", "wait.group.operator"), "Espera a vos");
  assert.equal(translate("es", "wait.group.queued"), "Sin empezar");
});

test("normalizeBoard keeps a valid waitingOn and drops an invalid one, keeping every item", () => {
  const { board, issues } = normalizeBoard({
    project: { id: "p", name: "P" },
    items: [
      { id: "A-1", title: "ok", status: "blocked", needs: "agent", waitingOn: { kind: "third", note: "vendor" } },
      { id: "A-2", title: "bad kind", status: "blocked", needs: "agent", waitingOn: { kind: "boss" } },
      { id: "A-3", title: "card without ref", status: "blocked", needs: "agent", waitingOn: { kind: "card" } },
      { id: "A-4", title: "legacy", status: "blocked", needs: "agent" },
    ],
  });
  const by = Object.fromEntries(board.items.map((i) => [i.id, i]));
  assert.equal(Object.keys(by).length, 4);
  assert.deepEqual(by["A-1"].waitingOn, { kind: "third", note: "vendor" });
  assert.equal(by["A-2"].waitingOn, undefined);
  assert.equal(by["A-3"].waitingOn, undefined);
  assert.equal(by["A-4"].waitingOn, undefined);
  assert.deepEqual(issues.filter((i) => i.path.endsWith("/waitingOn")).map((i) => i.path), ["/items/1/waitingOn", "/items/2/waitingOn"]);
});

test("check-refs reports bad waitingOn, a missing card, and kind/needs conflicts; legacy items stay clean", () => {
  const board = {
    items: [
      item({ id: "B-1", waitingOn: { kind: "card", ref: "B-9" } }),
      item({ id: "B-2", needs: "you", waitingOn: { kind: "third" }, askedAt: "2026-12-01T00:00:00Z", action: { text: "x", how: "do" } }),
      item({ id: "B-3", needs: "agent", waitingOn: { kind: "operator" } }),
      item({ id: "B-4", waitingOn: { kind: "pr" } }),
      item({ id: "B-5" }),
      item({ id: "B-6", waitingOn: { kind: "card", ref: "B-5" } }),
    ],
  };
  const problems = checkRefs(board).join("\n");
  assert.match(problems, /B-1: waitingOn.ref "B-9" is not an item/);
  assert.match(problems, /B-2: needs "you" but waitingOn.kind is "third"/);
  assert.match(problems, /B-3: waitingOn.kind is "operator" but needs is not "you"/);
  assert.match(problems, /B-4: waitingOn.ref is required/);
  assert.doesNotMatch(problems, /B-5|B-6/);
  const warnings = waitingWarnings(board);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /B-5/);
});

test("the schema accepts waitingOn and rejects unknown kinds, a missing ref and extra keys", () => {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const full = JSON.parse(readFileSync(new URL("../schema/board.schema.json", import.meta.url), "utf8"));
  const ok = ajv.compile({ $schema: full.$schema, $defs: full.$defs, $ref: "#/$defs/waitingOn" });
  assert.ok(ok({ kind: "third", note: "vendor" }));
  assert.ok(ok({ kind: "card", ref: "A-1" }));
  assert.ok(ok({ kind: "pr", ref: "https://example.com/pull/1" }));
  assert.ok(!ok({ kind: "boss" }));
  assert.ok(!ok({ kind: "card" }));
  assert.ok(!ok({ kind: "pr", ref: "" }));
  assert.ok(!ok({ kind: "agent", who: "me" }));
  const sample = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
  assert.ok(sample.items.some((i) => i.waitingOn?.kind === "card"));
});
