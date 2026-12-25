import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanProviderExtras, cleanTaskExtras, measured, percent, providerEnabled, providerState, requestState } from "../src/honest.js";
import { latestOverride, routingChange } from "../src/stack.js";

const row = (extra) => ({ taskClass: "code", primary: "a", fallback: "b", ...extra });
const ran = { from: "2026-01-01", to: "2026-01-07", source: "run records", runs: [{ model: "a", n: 3 }, { model: "b", n: 1 }] };

test("measured: counts against the wanted model, and nothing to count is not 0%", () => {
  assert.equal(measured(row()), null);
  assert.equal(measured(row({ ran: { ...ran, runs: [] } })), null);
  const m = measured(row({ ran }));
  assert.deepEqual([m.rate, m.match, m.backup, m.sample], ["75%", 3, 1, 4]);
  assert.equal(measured(row({ ran, model: "b" })).match, 1);
});

test("percent never rounds a partial result to 0% or 100%", () => {
  assert.deepEqual([percent(1, 1000), percent(999, 1000), percent(0, 5), percent(5, 5)], ["<1%", ">99%", "0%", "100%"]);
});

test("a match without source or period is dropped with an issue", () => {
  for (const bad of [{ ...ran, source: "" }, { ...ran, from: undefined }, { ...ran, runs: [{ model: "a", n: -1 }] }]) {
    const r = row({ ran: bad });
    const issues = [];
    cleanTaskExtras(r, "/routing/0", issues);
    assert.equal(r.ran, undefined);
    assert.equal(issues.length, 1);
  }
});

test("appliedBy without appliedAt is a preference", () => {
  const p = { appliedBy: "script" };
  const issues = [];
  cleanProviderExtras(p, "/providers/0", issues);
  assert.equal(p.appliedBy, undefined);
  assert.equal(issues.length, 1);
});

test("requestState: applied needs an enforcer that ran after the request", () => {
  const request = { at: "2026-01-05T00:00:00Z" };
  const at = (appliedAt) => ({ appliedBy: "script", appliedAt });
  assert.equal(requestState({}, null, true), "");
  assert.equal(requestState({}, request, false), "pending");
  assert.equal(requestState({}, request, true), "recorded");
  assert.equal(requestState(at("2026-01-04T00:00:00Z"), request, true), "pending");
  assert.equal(requestState(at("2026-01-06T00:00:00Z"), request, true), "applied");
});

test("providerState: a past pause is expired, the last day still counts", () => {
  const p = { status: "paused", until: "2026-01-05" };
  assert.equal(providerState(p, "2026-01-05").state, "paused");
  assert.equal(providerState(p, "2026-01-06").state, "expired");
  assert.equal(providerState({ status: "disabled", until: "2026-02-01" }, "2026-01-06").state, "paused");
  assert.equal(providerState({}, "2026-01-06").state, "");
  assert.equal(providerEnabled({ status: "disabled" }), false);
});

test("routingChange: provider and default requests; they do not count as model overrides", () => {
  const board = { project: { routingEditable: true }, providers: [{ id: "p" }], roster: [{ id: "a" }, { id: "b" }], routing: [row()] };
  assert.deepEqual(routingChange(board, { providerId: "p", enabled: false }), { providerId: "p", enabled: false });
  assert.deepEqual(routingChange(board, { taskClass: "code", primary: "b", fallback: "" }), { taskClass: "code", primary: "b", fallback: "" });
  assert.throws(() => routingChange(board, { providerId: "x", enabled: true }));
  assert.throws(() => routingChange(board, { taskClass: "code", primary: "z" }));
  assert.throws(() => routingChange({ ...board, project: {} }, { providerId: "p", enabled: true }));
  assert.equal(latestOverride([{ taskClass: "code", primary: "b" }], { taskClass: "code" }), null);
});
