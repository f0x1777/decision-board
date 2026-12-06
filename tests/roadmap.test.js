import assert from "node:assert/strict";
import test from "node:test";
import { prMergeStatus } from "../src/model.js";
import { readRoadmapGroup, writeRoadmapGroup } from "../src/prefs.js";

test("a roadmap merge mark comes only from pull requests", () => {
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "merged" }, { type: "pr", state: "merged" }] }),
    { kind: "merged", label: "Merged" },
  );
  assert.deepEqual(
    prMergeStatus({
      links: [
        { type: "pr", state: "merged" },
        { type: "issue", state: "open" },
        { type: "pr", state: "review" },
      ],
    }),
    { kind: "partial", label: "1/2 merged" },
  );
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "open" }, { type: "pr", state: "review" }] }),
    { kind: "review", label: "In review" },
  );
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "draft" }] }).label, "In review");
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "queued" }] }).label, "In review");
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "closed" }] }), null);
  assert.equal(prMergeStatus({ links: [{ type: "issue", state: "merged" }] }), null);
  assert.equal(prMergeStatus({}), null);
});

test("the roadmap group choice stays in local storage and ignores a bad value", () => {
  assert.equal(writeRoadmapGroup("agent"), "agent");
  assert.equal(readRoadmapGroup(), "agent");
  assert.equal(writeRoadmapGroup("none"), "none");
  assert.equal(readRoadmapGroup(), "none");
  assert.equal(writeRoadmapGroup("week"), "lane");
  assert.equal(readRoadmapGroup(), "lane");
});
