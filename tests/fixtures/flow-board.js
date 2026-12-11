// A small board for the register, pipeline and flow-analytics specs.
// December 2026, as of the 9th. Custom stages. No project-specific data.

export function flowBoard(extra = {}) {
  const link = (number, title, state, lane, more = {}) => ({ type: "pr", number, title, state, url: `https://git.example.org/o/r/pull/${number}`, lane, ...more });
  return {
    version: 1,
    project: {
      id: "flow",
      name: "Flow",
      operator: "you",
      timezone: "UTC",
      asOf: "2026-12-09T10:20:00Z",
      stages: [
        { id: "draft", label: "Draft", color: "mute" },
        { id: "review", label: "In review", color: "violet" },
        { id: "queue", label: "Merge queue", color: "amber" },
        { id: "integrated", label: "Integrated", color: "blue" },
        { id: "released", label: "Released", color: "green" },
      ],
    },
    currentSprint: "s1",
    sprints: [{ id: "s1", name: "December", start: "2026-12-01", length: "month" }],
    lanes: [
      { id: "a", name: "Alpha", color: "#2231dd", links: [link(50, "Lane-wide cleanup", "queued", "a")] },
      { id: "b", name: "Beta", color: "#0b7a55" },
    ],
    people: [
      { id: "you", name: "You", kind: "human", initials: "Y", color: "ink" },
      { id: "bot", name: "bot", kind: "agent", initials: "BO", color: "#2231dd" },
    ],
    items: [
      {
        id: "A-1", kind: "task", title: "Alpha importer", status: "in_progress", sprint: "s1", lane: "a", owner: "bot",
        links: [link(1, "Importer core", "merged", "a", { stage: "released" }), link(2, "Importer retries", "review", "a"), link(3, "Importer docs", "draft", "a")],
      },
      { id: "A-2", kind: "task", title: "Alpha quiet task", status: "todo", sprint: "s1", lane: "a", owner: "bot" },
      { id: "B-1", kind: "task", title: "Beta cache", status: "in_review", sprint: "s1", lane: "b", owner: "bot", links: [link(4, "Cache layer", "merged", "b"), link(5, "Cache tuning", "queued", "b")] },
    ],
    packages: [],
    questions: [],
    confirmations: [],
    decisions: [],
    activity: [],
    register: [
      { id: "D1", at: "2026-12-01T09:00:00Z", actor: "operator", kind: "scope", text: "Freeze the scope for the release.", items: ["A-1"] },
      { id: "D2", at: "2026-12-05T10:00:00Z", actor: "bot", kind: "policy", text: "Every migration carries a rollback note.", items: ["A-1", "B-1"], source: "https://example.org/policy" },
      { id: "D3", at: "2026-12-08T11:00:00Z", actor: "operator", kind: "cut", text: "Drop the dark variant from this release.", items: ["B-1"] },
      { id: "D4", at: "2026-12-08T15:00:00Z", actor: "agent", kind: "risk", text: "Backfill in batches with a resume token.", items: ["B-1", "ZZ-9"] },
      { id: "D5", at: "2026-12-09T08:00:00Z", actor: "bot", kind: "policy", text: "Lint is a required check.", items: [] },
    ],
    repoActivity: [
      { type: "pr_opened", number: 1, at: "2026-12-01T10:00:00Z", lane: "a" },
      { type: "pr_merged", number: 1, at: "2026-12-01T16:00:00Z", lane: "a", queueEnteredAt: "2026-12-01T15:00:00Z", ciMinutes: 10 },
      { type: "pr_opened", number: 4, at: "2026-12-02T00:00:00Z", lane: "b" },
      { type: "pr_merged", number: 4, at: "2026-12-03T00:00:00Z", lane: "b", ciMinutes: 20 },
      { type: "pr_opened", number: 9, at: "2026-12-02T00:00:00Z", lane: "b" },
      { type: "pr_merged", number: 9, at: "2026-12-05T00:00:00Z", lane: "b" },
    ],
    snapshots: [
      // Sprint-scoped: the sprint holds three items.
      { date: "2026-12-01", counts: { todo: 3, in_progress: 0, done: 0 } },
      { date: "2026-12-05", counts: { todo: 2, in_progress: 1, done: 0 } },
      { date: "2026-12-09", counts: { todo: 1, in_progress: 1, in_review: 1, done: 0 } },
    ],
    ...extra,
  };
}

/** The same project with none of the optional data. */
export function bareBoard() {
  const board = flowBoard();
  delete board.register;
  delete board.repoActivity;
  delete board.snapshots;
  delete board.project.stages;
  for (const item of board.items) delete item.links;
  for (const lane of board.lanes) delete lane.links;
  return board;
}
