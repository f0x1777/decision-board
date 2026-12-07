import { h, icon } from "../h.js";
import { t as tn } from "../i18n.js";
import { addDays, daysBetween, fmtDay, parseDay, prMergeStatus, previewDataset, safeColor, sprintRange } from "../model.js";
import { laneDot, sprintBanner } from "./common.js";
import { sprintSeg } from "./overview.js";
import { readRoadmapGroup, writeRoadmapGroup } from "../prefs.js";
import { pipelineView, roadmapModeSeg } from "./pipeline.js";

const MODES = [
  ["lane", "Lane"],
  ["agent", "Agent"],
  ["none", "None"],
];

/** Hidden group ids for this visit. Keyed by project. Not written to the board. */
const hiddenByProject = new Map();

function hiddenSet(projectId) {
  if (!hiddenByProject.has(projectId)) hiddenByProject.set(projectId, new Set());
  return hiddenByProject.get(projectId);
}

function groupId(mode, item) {
  if (mode === "agent") return item.agent || "";
  if (mode === "lane") return item.lane || "";
  return "";
}

function groupName(ctx, mode, id) {
  if (!id) return mode === "agent" ? "No agent" : "No lane";
  if (mode === "agent") return ctx.person(id)?.name || id;
  return ctx.lane(id)?.name || id;
}

function groupDot(ctx, mode, id) {
  if (!id) return null;
  if (mode === "lane") return laneDot(ctx.lane(id));
  return h("span.dot", { style: { background: safeColor(ctx.person(id)?.color) }, "aria-hidden": "true" });
}

function orderGroups(ctx, mode, items) {
  const buckets = new Map();
  for (const item of items) {
    const id = groupId(mode, item);
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(item);
  }
  for (const list of buckets.values()) list.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  const rank = new Map();
  if (mode === "lane") ctx.state.lanes.forEach((lane, index) => rank.set(lane.id, index));
  else (ctx.state.people || []).forEach((person, index) => rank.set(person.id, index));
  return [...buckets.keys()]
    .sort((a, b) => {
      if (!a) return 1;
      if (!b) return -1;
      const ar = rank.has(a) ? rank.get(a) : 1000;
      const br = rank.has(b) ? rank.get(b) : 1000;
      return ar - br || groupName(ctx, mode, a).localeCompare(groupName(ctx, mode, b));
    })
    .map((id) => ({ id, name: groupName(ctx, mode, id), items: buckets.get(id) }));
}

function cardData(item) {
  const data = previewDataset(item);
  const merge = prMergeStatus(item);
  if (merge) {
    data.previewMerge = merge.label;
    data.previewMergeKind = merge.kind;
  }
  return data;
}

export function roadmapView(ctx) {
  if (ctx.route.tab === "pipeline") return pipelineView(ctx);
  const mode = readRoadmapGroup();
  const r = sprintRange(ctx.sprint);
  const dated = ctx.sprintItems.filter((item) => item.start && item.due);
  const groups = mode === "none" ? [{ id: "", name: "", items: dated.slice().sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id)) }] : orderGroups(ctx, mode, dated);
  const hidden = hiddenSet(ctx.state.project.id);
  const visible = groups.filter((group) => !hidden.has(group.id));

  const todayIdx = daysBetween(r.start, ctx.today);
  const showToday = todayIdx >= 0 && todayIdx < r.days;
  const pctOf = (n) => `calc(100% / ${r.days} * ${n})`;

  const head = [];
  for (let i = 0; i < r.days; i++) {
    const d = addDays(r.start, i);
    head.push(h(`div${i % 7 === 0 ? ".wk" : ""}${showToday && i === todayIdx ? ".now" : ""}`, { title: showToday && i === todayIdx ? "Today" : null }, String(d.getUTCDate())));
  }

  const setMode = (next) => {
    writeRoadmapGroup(next);
    hidden.clear();
    ctx.redraw();
  };
  const toggleGroup = (id) => {
    if (hidden.has(id)) hidden.delete(id);
    else hidden.add(id);
    ctx.redraw();
  };

  const cells = [
    h("div"),
    h("div.rm-head", { "aria-hidden": "true", style: { gridTemplateColumns: `repeat(${r.days},1fr)` } }, head),
  ];
  for (const group of visible) {
    if (mode !== "none") {
      cells.push(h("h2.rm-g", null, groupDot(ctx, mode, group.id), group.name));
    }
    for (const it of group.items) {
      const lane = ctx.lane(it.lane);
      const s = Math.max(0, daysBetween(r.start, parseDay(it.start)));
      const e = Math.min(r.days - 1, daysBetween(r.start, parseDay(it.due)));
      const href = ctx.itemHref(it);
      const merge = prMergeStatus(it);
      const data = cardData(it);
      const barClass = ["bar", it.status === "done" ? "done" : "", merge?.kind === "merged" ? "merged" : ""].filter(Boolean).join(".");
      cells.push(
        h("div.rm-l", null, h("a", { href, tabindex: "-1", dataset: data }, laneDot(lane), h("b", null, it.title)), h("span.mono", null, it.id)),
        h(
          "div.rm-r",
          null,
          showToday ? h("div.today-line", { style: { left: pctOf(todayIdx + 0.5) }, "aria-hidden": "true" }) : null,
          e >= s
            ? h(
                `a.${barClass}`,
                {
                  href,
                  style: { left: pctOf(s), width: pctOf(e - s + 1), "--c": safeColor(lane?.color) },
                  dataset: data,
                  "aria-label": `${it.id} ${it.title}, ${fmtDay(parseDay(it.start))} to ${fmtDay(parseDay(it.due))}${merge ? `, ${merge.label}` : ""}`,
                },
                h("span.bar-t", null, it.summary || it.title),
                merge
                  ? h("span.bar-m", null, merge.kind === "merged" ? icon("check") : null, merge.label)
                  : null,
              )
            : null,
        ),
      );
    }
  }

  return h(
    "section.view",
    { "aria-labelledby": "h-rm" },
    h("div.top", null, h("h1", { id: "h-rm" }, tn("nav.roadmap")), h("span.crumb", null, `· ${fmtDay(r.start)} – ${fmtDay(r.end)}`), h("span.sp"), sprintSeg(ctx, "roadmap")),
    sprintBanner(ctx),
    dated.length
      ? h(
          "div.rm-tools",
          null,
          roadmapModeSeg(ctx, "timeline"),
          h(
            "div.rm-line",
            null,
            h("span.lbl", { id: "rm-group-lbl" }, "Group"),
            h(
              "div.seg",
              { role: "group", "aria-labelledby": "rm-group-lbl" },
              MODES.map(([id, label]) =>
                h(
                  "button",
                  {
                    type: "button",
                    "aria-pressed": mode === id ? "true" : "false",
                    dataset: { fk: `rm-group-${id}` },
                    onclick: () => setMode(id),
                  },
                  label,
                ),
              ),
            ),
          ),
          mode === "none"
            ? null
            : h(
                "div.rm-chips",
                { role: "group", "aria-label": "Show groups" },
                h(
                  "button.rm-chip",
                  {
                    type: "button",
                    "aria-pressed": hidden.size === 0 ? "true" : "false",
                    dataset: { fk: "rm-chip-all" },
                    onclick: () => {
                      hidden.clear();
                      ctx.redraw();
                    },
                  },
                  "All",
                ),
                groups.map((group) =>
                  h(
                    "button.rm-chip",
                    {
                      type: "button",
                      "aria-pressed": hidden.has(group.id) ? "false" : "true",
                      dataset: { fk: `rm-chip-${group.id || "none"}` },
                      onclick: () => toggleGroup(group.id),
                    },
                    groupDot(ctx, mode, group.id),
                    group.name,
                  ),
                ),
              ),
          visible.length ? null : h("p.rm-note", null, "Nothing in this filter."),
        )
      : h("div.rm-tools", null, roadmapModeSeg(ctx, "timeline")),
    h(
      "div.scroll",
      null,
      dated.length
        ? h(
            "div.rm",
            null,
            h(
              "div.rm-wrap",
              null,
              h("div.rm-grid", { style: { "--days": String(r.days), minWidth: `${Math.max(900, 220 + r.days * 22)}px` } }, cells),
            ),
          )
        : h("div.set", null, h("div.empty", null, h("b", null, "No dated items in this sprint"), "Items with both start and due dates appear here as bars.")),
    ),
  );
}
