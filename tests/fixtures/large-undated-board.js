// Synthetic board shaped like a large real one: 12 lanes, 120 items, most
// items without dates, and linked pull requests that carry a state but no
// `updated` time. No real data.
export function largeUndatedBoard() {
  const lanes = Array.from({ length: 12 }, (_, i) => ({ id: `lane-${i + 1}`, name: `Lane ${i + 1}`, color: "#335577" }));
  const states = ["open", "merged", "review", "queued", "draft", "merged"];
  const items = [];
  for (let i = 0; i < 120; i += 1) {
    const lane = lanes[i % lanes.length].id;
    const item = { id: `IT-${i + 1}`, kind: "task", title: `Item ${i + 1}`, status: "progress", sprint: "s-1", lane, agent: "agent" };
    if (i % 3 !== 2) item.links = [{ type: "pr", number: 1000 + i, state: states[Math.floor(i / 3) % states.length], url: `https://git.example.org/org/repo/pull/${1000 + i}` }];
    if (i === 0) item.links.push({ type: "pr", number: 1000, state: "open" }); // same PR linked twice
    items.push(item);
  }
  return {
    version: 1,
    project: { id: "big", name: "Big", timezone: "America/Argentina/Buenos_Aires", operator: "you" },
    currentSprint: "s-1",
    sprints: [{ id: "s-1", name: "Month", start: "2026-12-01", length: "month" }],
    lanes,
    items,
    activity: [{ id: "a1", at: "2026-12-06T20:25:00Z", actor: "agent", item: "IT-1", text: "Agent note, not a decision." }],
  };
}
