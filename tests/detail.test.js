import assert from "node:assert/strict";
import test from "node:test";
import { detailBrief, subline, taskBlockers } from "../src/model.js";

test("detailBrief shows the summary only when there is no lede", () => {
  assert.equal(detailBrief({ summary: "Sign the release" }), "Sign the release");
  assert.equal(detailBrief({ summary: "Sign the release", lede: "Longer text" }), null);
  assert.equal(detailBrief({ summary: "Same", lede: "Same" }), null);
  assert.equal(detailBrief({ summary: "  " }), null);
  assert.equal(detailBrief({}), null);
  assert.equal(detailBrief({ summary: 7 }), null);
});

test("subline never prints undefined when the owner is missing", () => {
  assert.equal(subline("Ada", "Sign it"), "Ada · Sign it");
  assert.equal(subline(undefined, "Sign it"), "Sign it");
  assert.equal(subline("Ada", undefined), "Ada");
  assert.equal(subline(undefined, undefined), "");
  assert.equal(subline(null, ""), "");
});

test("taskBlockers reports a blocked task and its open dependencies", () => {
  const state = {
    items: [
      { id: "A-1", title: "Order the part", status: "todo" },
      { id: "A-2", title: "Old step", status: "done" },
    ],
  };
  assert.deepEqual(taskBlockers({ status: "todo" }, state), { blocked: false, by: [] });
  const r = taskBlockers({ status: "blocked", deps: ["A-1", "A-2", "Z-9"] }, state);
  assert.equal(r.blocked, true);
  assert.deepEqual(r.by, [{ id: "A-1", title: "Order the part" }, { id: "Z-9", title: "" }]);
  assert.deepEqual(taskBlockers({ status: "blocked" }, state), { blocked: true, by: [] });
});
