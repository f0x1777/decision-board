// Text written on a Spanish board must still be recognised by the code that reads it back.
import test from "node:test";
import assert from "node:assert/strict";
import { translate, t, setLocale } from "../src/i18n.js";
import { decisionVerb, isHumanDecision } from "../src/analytics.js";
import { decisionStatus, parseChoice } from "../src/register.js";
import { createLocalStore } from "../src/store.js";

const KEYS = [
  ["confirmed", "s.store.confirmedTheExactObjectAs"],
  ["answered", "s.store.answered"],
  ["decided", "s.store.decided"],
  ["not_yet", "s.store.saidNotYet"],
];

test("stored and text-only entries are recognised in both languages", () => {
  for (const locale of ["en", "es"]) {
    for (const [verb, key] of KEYS) {
      const text = translate(locale, key, { 0: "B · Drop" });
      assert.equal(decisionVerb({ text }), verb, text);
      assert.ok(isHumanDecision({ human: true, at: "2026-01-01T00:00:00Z", text }), text);
    }
    assert.equal(parseChoice(translate(locale, "s.store.answered", { 0: "B · Drop" })).id, "B");
    assert.equal(parseChoice(translate(locale, "s.store.decided", { 0: "B" })).id, "B");
    assert.equal(decisionStatus({ origin: "board", text: translate(locale, "s.store.saidNotYet"), items: [] }, { items: [] }), "answered");
  }
});

test("every English message that offers a link does so in Spanish too", () => {
  for (const key of ["s.store.thisItemAlreadyHas5", "s.store.thatFileTypeIsNot", "s.store.svgFilesAreNotAttached", "s.store.thatFileIsTheCap", "s.store.thatWouldPassThe2"]) {
    const en = translate("en", key);
    if (/paste a link/i.test(en)) assert.match(translate("es", key), /pegá un enlace/i, key);
  }
});

test("the first load of a Spanish board is written in Spanish, without changing the drawn language", async () => {
  setLocale("en");
  const store = createLocalStore({ board: { project: { id: "p", name: "P", locale: "es" }, items: [] } });
  const state = await store.load();
  assert.equal(state.lanes.length, 0);
  assert.ok(state.sprints[0].name === translate("es", "s.lite.currentSprint"), state.sprints[0].name);
  assert.equal(t("s.store.saidNotYet"), "said not yet");
});
