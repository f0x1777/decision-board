import { h } from "../h.js";
import { turn } from "../model.js";

const KIND = { confirm: "Confirm", decision: "Decision", task: "Task" };
const RANK = { confirm: 0, decision: 1, task: 2 };

/** Open items on each project's current sprint, tagged with that project. */
export function needsRows(projects) {
  const rows = [];
  for (const project of projects || []) {
    const state = project?.state;
    if (!state) continue;
    for (const item of state.items || []) {
      if (item.sprint !== state.currentSprint) continue;
      if (turn(item, state) !== "you") continue;
      rows.push({
        projectId: project.id,
        projectName: project.name || state.project?.name || project.id,
        item,
      });
    }
  }
  rows.sort(
    (a, b) =>
      a.projectName.localeCompare(b.projectName) ||
      (RANK[a.item.kind] ?? 9) - (RANK[b.item.kind] ?? 9) ||
      a.item.id.localeCompare(b.item.id),
  );
  return rows;
}

export function needsView(ctx) {
  const rows = needsRows(ctx.projects);
  const n = new Set(rows.map((row) => row.projectId)).size;
  const lead = rows.length
    ? `${rows.length} open across ${n} ${n === 1 ? "project" : "projects"}, on each current sprint.`
    : "Nothing needs you on the current sprints.";
  return h(
    "section.view",
    { "aria-labelledby": "h-needs" },
    h("div.top", null, h("h1", { id: "h-needs" }, "Needs you"), h("span.crumb", null, `· ${lead}`)),
    h(
      "div.scroll.needs",
      null,
      rows.length
        ? null
        : h("div.empty", null, h("b", null, "Nothing needs you"), "Open items on each current sprint show up here."),
      rows.map((row) =>
        h(
          "a.need",
          {
            href: ctx.projectHref(row.projectId, "inbox", row.item.id, { sprint: null, lane: null, tab: null }),
          },
          h("span.tag", null, row.projectName),
          h("span.t", null, row.item.title),
          h("span.id.mono", null, row.item.id),
          h("span.s", null, KIND[row.item.kind] || row.item.kind),
        ),
      ),
    ),
  );
}
