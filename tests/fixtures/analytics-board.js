// A generic board for the Analytics layout checks: long group names, many groups, moved and cancelled cards.

const NAMES = [
  "Mobile apps, offline sync and release engineering",
  "Onboarding",
  "Team workspaces and permissions for large organisations",
  "Third-party integrations: scheduled jobs and retries",
  "Recipe import and ingredient matching",
  "Public API and software development kits",
  "Accessibility and localisation",
  "Design system",
  "Customer support tooling and help centre",
  "Recommendations and learning from feedback",
  "Security, access reviews and admin tooling",
  "Observability",
];
// [done, in_review, in_progress, blocked, todo, moved, movedDone, cancelled]
const MIX = [
  [83, 3, 11, 4, 19, 2, 0, 6], [31, 5, 8, 0, 7, 1, 0, 3], [12, 2, 5, 0, 6, 4, 1, 2], [27, 4, 3, 0, 2, 0, 0, 1],
  [16, 0, 4, 3, 2, 0, 0, 3], [9, 2, 1, 2, 0, 1, 1, 0], [8, 1, 1, 0, 2, 0, 0, 0], [13, 0, 2, 1, 1, 0, 0, 2],
  [10, 0, 2, 2, 0, 7, 2, 1], [6, 1, 1, 0, 0, 3, 1, 0], [5, 0, 0, 1, 0, 2, 0, 0], [0, 0, 0, 0, 0, 5, 0, 0],
];
const STATUS = ["done", "in_review", "in_progress", "blocked", "todo"];

const day = (n) => `2026-12-${String(n).padStart(2, "0")}`;

export function analyticsBoard({ locale = "en", issues = true } = {}) {
  const lanes = NAMES.map((name, i) => ({ id: `g${i + 1}`, name, color: "#2563eb" }));
  const items = [];
  const add = (lane, status, extra = {}) =>
    items.push({ id: `T-${items.length + 1}`, kind: "task", title: `Task ${items.length + 1} with a description long enough to wrap on a narrow phone screen`, lane, status, sprint: "s-12", ...extra });
  MIX.forEach(([done, review, doing, blocked, todo, moved, movedDone, cancelled], i) => {
    const lane = lanes[i].id;
    [done, review, doing, blocked, todo].forEach((n, k) => {
      for (let j = 0; j < n; j += 1) add(lane, STATUS[k]);
    });
    for (let j = 0; j < moved; j += 1) add(lane, j < movedDone ? "done" : "todo", { sprint: "s-01", plannedSprint: "s-12" });
    for (let j = 0; j < cancelled; j += 1) add(lane, "cancelled");
  });
  // Snapshots count a wider set than the sprint does today (cancelled cards included), as a publisher might.
  const snapshots = [];
  for (let d = 7; d <= 25; d += 1) {
    if (d === 12 || d === 13) continue;
    const k = d - 7;
    const done = 50 + Math.round(k * 8.5);
    const total = 250 + k * 3 + (d >= 21 ? 20 : 0);
    snapshots.push({ date: day(d), sprint: "s-12", counts: { done, in_review: 16, in_progress: 24 + k, blocked: 9, todo: total - done - 49 - k } });
    // The older shape: no sprint named, counting every sprint and the cancelled cards.
    snapshots.push({ date: day(d), counts: { done: done + 5, todo: total - done + 31, cancelled: 17 } });
  }
  const repoActivity = [];
  let number = 100;
  for (let d = 1; d <= 25; d += 1) {
    for (let j = 0; j < 3 + ((d * 7) % 9); j += 1) {
      number += 1;
      const lane = lanes[(number * 5) % 11].id;
      const state = number % 9 === 0 ? "open" : number % 13 === 0 ? "review" : "merged";
      const at = `${day(d)}T${String((number * 3) % 24).padStart(2, "0")}:15:00Z`;
      repoActivity.push({ type: "pr", lane, at, state, number, title: `Change ${number}: tighten the retry policy for the import worker`, url: `https://git.example.org/acme/app/pull/${number}`, ...(state === "merged" ? { mergedAt: at, openedAt: `${day(d - (d > 1 ? number % 2 : 0))}T00:00:00Z`, queueEnteredAt: `${day(d)}T00:00:00Z` } : {}) });
      repoActivity.push({ type: "commit", lane, at, sha: `c${number}`, title: `Commit ${number}` });
    }
  }
  const issueDays = [19, 20, 21, 22, 23, 24, 25].map((d, i) => ({ date: day(d), opened: 9 + i * 4, closed: 5 + i * 3, open: 140 + i * 6 }));
  const roster = ["Planner", "Builder", "Reviewer with a deliberately long model name"].map((name, i) => ({ id: `m${i + 1}`, name, kind: "model" }));
  const usage = [19, 20, 21, 22, 23, 24].flatMap((d) => roster.map((m, i) => ({ date: day(d), member: m.id, runs: 4 + i * 11 + (d % 3) })));
  return {
    roster,
    usage,
    ...(issues ? { issueDays } : {}),
    version: 1,
    project: { id: "acme", name: "Acme", operator: "you", timezone: "UTC", asOf: "2026-12-25T15:00:00Z", locale },
    currentSprint: "s-12",
    sprints: [
      { id: "s-12", name: "December 2026", start: "2026-12-01", length: "month" },
      { id: "s-01", name: "January 2027", start: "2027-01-01", length: "month" },
    ],
    lanes,
    people: [{ id: "you", name: "You", initials: "YO" }],
    items,
    questions: [],
    activity: [],
    snapshots,
    repoActivity,
  };
}
