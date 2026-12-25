import { h } from "../h.js";
import { t as tn, tc } from "../i18n.js";
import { actionType, nowFor, safeColor, turn } from "../model.js";
import { ageMs, blockImpact, isStuck } from "../decide.js";
import { blockingMark } from "./signals.js";
import { actionBadge, actionChips, actionSummary, getActionFilter } from "./common.js";

const KIND = { get confirm() { return tn("s.inbox.confirm"); }, get decision() { return tn("s.focus.decision"); }, get task() { return tn("s.focus.task"); } };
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
        state,
      });
    }
  }
  rows.sort((a, b) => {
    const nowA = nowFor(a.state);
    const nowB = nowFor(b.state);
    const impact = blockImpact(b.item) - blockImpact(a.item);
    if (impact) return impact;
    const age = ageMs(b.item, nowB) - ageMs(a.item, nowA);
    if (age) return age;
    return (
      a.projectName.localeCompare(b.projectName) ||
      (RANK[a.item.kind] ?? 9) - (RANK[b.item.kind] ?? 9) ||
      a.item.id.localeCompare(b.item.id)
    );
  });
  return rows;
}

export function needsView(ctx) {
  const all = needsRows(ctx.projects);
  const counts = { answer: 0, confirm: 0, do: 0, total: 0 };
  for (const row of all) {
    const type = actionType(row.item, row.state);
    if (!type) continue;
    counts[type] += 1;
    counts.total += 1;
  }
  const only = getActionFilter();
  const rows = only ? all.filter((row) => actionType(row.item, row.state) === only) : all;
  const n = new Set(rows.map((row) => row.projectId)).size;
  const lead = all.length
    ? `${actionSummary(counts)} · ${tc("count.projectNeeds", n)}`
    : tn("s.needs.nothingNeedsYouOnThe");
  return h(
    "section.view",
    { "aria-labelledby": "h-needs" },
    h("div.top", null, h("h1", { id: "h-needs" }, tn("nav.needs")), h("span.crumb", null, `· ${lead}`)),
    h(
      "div.scroll.needs",
      null,
      actionChips(counts, () => ctx.redraw()),
      rows.length
        ? null
        : only
          ? h("div.empty", null, h("b", null, tn("act.empty.title")), tn("act.empty.body"))
          : h("div.empty", null, h("b", null, tn("s.inbox.nothingNeedsYou")), tn("s.needs.openItemsOnEachCurrent")),
      rows.map((row) =>
        h(
          isStuck(row.item, row.state.project, nowFor(row.state)) ? "a.need.stuck" : "a.need",
          {
            dataset: { act: actionType(row.item, row.state) },
            href: ctx.projectHref(row.projectId, "inbox", row.item.id, { sprint: null, lane: null, tab: null }),
          },
          h(
            "span.tag",
            null,
            h("span.dot", { style: { background: safeColor(ctx.projectAccent?.(row.projectId)) }, "aria-hidden": "true" }),
            row.projectName,
          ),
          h("span.t", null, row.item.title),
          h("span.id.mono", null, row.item.id),
          h("span.s", null, actionBadge(actionType(row.item, row.state)), KIND[row.item.kind] || row.item.kind, " ", blockingMark(row.item, row.state, nowFor(row.state))),
        ),
      ),
    ),
  );
}
