import assert from "node:assert/strict";
import test from "node:test";
import { issueCoverage, issueStatus, linkCountLabel, prMergeStatus, progressOf, spanRange, workCounts } from "../src/model.js";
import { readRoadmapGroup, readRoadmapScope, writeRoadmapGroup, writeRoadmapScope } from "../src/prefs.js";

test("a roadmap merge mark comes only from pull requests", () => {
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "merged" }, { type: "pr", state: "merged" }] }),
    { kind: "merged", label: "PRs 2/2 merged", merged: 2, total: 2 },
  );
  assert.deepEqual(
    prMergeStatus({
      links: [
        { type: "pr", state: "merged" },
        { type: "issue", state: "open" },
        { type: "pr", state: "review" },
      ],
    }),
    { kind: "partial", label: "PRs 1/2 merged", merged: 1, total: 2 },
  );
  assert.deepEqual(
    prMergeStatus({ links: [{ type: "pr", state: "open" }, { type: "pr", state: "review" }] }),
    { kind: "review", label: "PRs 0/2 merged", merged: 0, total: 2 },
  );
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "draft" }] }).label, "PRs 0/1 merged");
  assert.equal(prMergeStatus({ links: [{ type: "pr", state: "queued" }] }).kind, "review");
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

test("roadmap progress counts done of total and splits the rest by status", () => {
  const p = progressOf([
    { status: "done" },
    { status: "done" },
    { status: "in_progress" },
    { status: "in_review" },
    { status: "blocked" },
    { status: "todo" },
    { status: "something-new" },
  ]);
  assert.equal(p.total, 7);
  assert.equal(p.done, 2);
  assert.equal(p.pct, 28);
  assert.deepEqual(p.counts, { done: 2, in_review: 1, in_progress: 1, blocked: 1, todo: 2 });
  assert.equal(progressOf([{ status: "done" }, { status: "done" }, { status: "done" }]).pct, 100);
  // Rounds down: 199 of 200 is not 100%.
  const almost = Array.from({ length: 200 }, (_, i) => ({ status: i ? "done" : "todo" }));
  assert.equal(progressOf(almost).pct, 99);
  assert.deepEqual(progressOf([]), { total: 0, done: 0, pct: 0, counts: { done: 0, in_review: 0, in_progress: 0, blocked: 0, todo: 0 } });
});

test("the everything window covers every sprint and every dated item", () => {
  const sprints = [
    { id: "a", start: "2026-03-02", length: 2 },
    { id: "b", start: "2026-03-16", length: "month" },
  ];
  const items = [
    { start: "2026-02-20", due: "2026-03-03" },
    { start: "2026-04-01", due: "2026-04-30" },
    { start: "2026-04-05" },
    { start: "2026-05-10", due: "2026-05-01" },
  ];
  const r = spanRange(sprints, items);
  assert.equal(r.start.toISOString().slice(0, 10), "2026-02-20");
  assert.equal(r.end.toISOString().slice(0, 10), "2026-04-30");
  assert.equal(r.days, 70);
  assert.equal(r.weeks.length, 10);
  assert.equal(spanRange([], [{ start: "2026-01-01" }]), null);
});

test("the roadmap scope stays in local storage and ignores a bad value", () => {
  assert.equal(readRoadmapScope(), "sprint");
  assert.equal(writeRoadmapScope("all"), "all");
  assert.equal(readRoadmapScope(), "all");
  assert.equal(writeRoadmapScope("forever"), "sprint");
  assert.equal(readRoadmapScope(), "sprint");
});

test("sprintProgress rounds down: 199 of 200 is not 100%, and progressOf agrees", async () => {
  const { sprintProgress, progressOf } = await import("../src/model.js");
  const items = Array.from({ length: 200 }, (_, i) => ({ status: i < 199 ? "done" : "todo" }));
  assert.equal(sprintProgress(items).pct, 99);
  assert.equal(progressOf(items).pct, 99);
  assert.equal(sprintProgress(items.map(() => ({ status: "done" }))).pct, 100);
  assert.equal(sprintProgress([{ status: "weird" }, {}]).todo, 2);
});

test("an issue's bucket comes from its own state, then its pull requests", () => {
  assert.equal(issueStatus({ type: "issue", state: "closed", prs: [{ number: 1, state: "open" }] }), "closed");
  assert.equal(issueStatus({ type: "issue", state: "open", prs: [{ number: 1, state: "review" }, { number: 2, state: "merged" }] }), "merged");
  assert.equal(issueStatus({ type: "issue", state: "open", prs: [{ number: 1, state: "draft" }, { number: 2, state: "closed" }] }), "in_pr");
  assert.equal(issueStatus({ type: "issue", state: "open", prs: [{ number: 2, state: "closed" }] }), "no_pr");
  assert.equal(issueStatus({ type: "issue", state: "open", prs: [] }), "no_pr");
  assert.equal(issueStatus({ type: "issue", state: "open" }), "no_pr");
  assert.equal(issueStatus({ type: "issue", state: "open", prs: "nope" }), "no_pr");
});

test("issue coverage counts each issue once, in its most advanced bucket, and ignores other links", () => {
  const a = {
    links: [
      { type: "issue", number: 1, state: "closed" },
      { type: "issue", number: 2, state: "open", prs: [{ number: 10, state: "merged" }] },
      { type: "issue", number: 3, state: "open", prs: [{ number: 11, state: "queued" }] },
      { type: "issue", number: 4, state: "open" },
      { type: "pr", number: 10, state: "merged" },
      { type: "url", url: "https://example.org" },
    ],
  };
  const b = { links: [{ type: "issue", number: 4, state: "open", prs: [{ number: 12, state: "open" }] }, { type: "issue", number: 5, state: "open" }] };
  assert.deepEqual(issueCoverage(a), { total: 4, counts: { closed: 1, merged: 1, in_pr: 1, no_pr: 1 } });
  assert.deepEqual(issueCoverage([a, b]), { total: 5, counts: { closed: 1, merged: 1, in_pr: 2, no_pr: 1 } });
  // A comment link is its issue; the closed copy wins.
  const issue = { type: "issue", state: "closed", url: "https://github.com/acme/app/issues/7" };
  const comment = { type: "issue", state: "open", url: "https://github.com/acme/app/issues/7/#issuecomment-1" };
  assert.deepEqual(issueCoverage([{ links: [issue] }, { links: [comment] }]), { total: 1, counts: { closed: 1, merged: 0, in_pr: 0, no_pr: 0 } });
  // The query stays part of the key: trackers such as Bugzilla put the id there.
  const bug = (id) => ({ type: "issue", state: "open", url: `https://bugs.example.org/show_bug.cgi?id=${id}` });
  assert.equal(issueCoverage({ links: [bug(123), bug(456)] }).total, 2);
  // A GitHub issue stored as a plain URL link counts, as its chip shows it as an issue; a pull URL does not.
  const asUrl = { type: "url", url: "https://github.com/acme/app/issues/9", prs: [{ number: 10, state: "merged" }] };
  const pullUrl = { type: "url", url: "https://github.com/acme/app/pull/10" };
  assert.deepEqual(issueCoverage({ links: [asUrl, pullUrl] }), { total: 1, counts: { closed: 0, merged: 1, in_pr: 0, no_pr: 0 } });
  assert.deepEqual(issueCoverage([{}, { links: null }]), { total: 0, counts: { closed: 0, merged: 0, in_pr: 0, no_pr: 0 } });
});

test("sprintProgress leaves cancelled items out of numerator and denominator", async () => {
  const { sprintProgress, progressOf, turn } = await import("../src/model.js");
  const items = [{ status: "done" }, { status: "todo" }, { status: "cancelled" }, { status: "cancelled" }];
  assert.deepEqual(sprintProgress(items), { total: 2, done: 1, review: 0, progress: 0, moving: 0, blocked: 0, todo: 1, pct: 50 });
  assert.equal(progressOf(items).total, 2);
  assert.equal(sprintProgress([{ status: "cancelled" }]).pct, 0);
  assert.equal(turn({ id: "x", kind: "decision", status: "cancelled" }, { decisions: [], questions: [] }), "cancelled");
});

test("sprintProgress totals match for the lane view: one done plus one cancelled is 1 of 1", async () => {
  const { sprintProgress } = await import("../src/model.js");
  assert.equal(sprintProgress([{ status: "done" }, { status: "cancelled" }]).total, 1);
});

test("one definition of linked work: PRs merged of PRs, issues resolved of issues", () => {
  const item = {
    links: [
      { type: "pr", number: 1, state: "merged" },
      { type: "pr", number: 1, state: "merged" }, // the same PR twice counts once
      { type: "pr", number: 2, state: "review" },
      { type: "issue", number: 10, state: "closed" },
      { type: "issue", number: 11, state: "open", prs: [{ number: 1, state: "merged" }] },
      { type: "issue", number: 12, state: "open" },
      { url: "https://github.com/o/r/issues/13#issuecomment-1" }, // a comment link is its issue
    ],
  };
  assert.deepEqual(workCounts(item), { prs: { merged: 1, total: 2 }, issues: { resolved: 2, total: 4 } });
  assert.deepEqual(workCounts([item, { links: [{ type: "pr", number: 3, state: "merged" }] }]).prs, { merged: 2, total: 3 });
  assert.deepEqual(workCounts({}), { prs: { merged: 0, total: 0 }, issues: { resolved: 0, total: 0 } });
  // The detail's link count uses the same totals as the roadmap.
  assert.equal(linkCountLabel(item), "2 PRs · 4 issues");
  assert.equal(prMergeStatus(item).label, "PRs 1/2 merged");
});

test("a PR is identified by its normalized URL, with the number as the fallback", () => {
  const item = {
    links: [
      { type: "pr", number: 12, url: "https://github.com/o/a/pull/12", state: "merged" },
      { type: "pr", number: 12, url: "https://github.com/o/b/pull/12", state: "open" }, // another repository's #12
      { type: "pr", url: "https://github.com/o/a/pull/12/", state: "merged" }, // the same PR, URL only, trailing slash
      { type: "pr", number: 30, state: "merged" },
    ],
  };
  assert.deepEqual(workCounts(item).prs, { merged: 2, total: 3 });
});

test("cancelled items add no issues to the coverage", () => {
  const live = { status: "todo", links: [{ type: "issue", url: "https://example.org/o/r/issues/1", state: "open" }] };
  const gone = { status: "cancelled", links: [{ type: "issue", url: "https://example.org/o/r/issues/2", state: "open" }] };
  assert.equal(issueCoverage([live, gone]).total, 1);
  assert.equal(issueCoverage(gone).total, 0);
  assert.equal(workCounts([live, gone]).issues.total, 1);
});
