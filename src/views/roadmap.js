import { h, icon } from "../h.js";
import { t as tn, tc, lazyPair } from "../i18n.js";
import { openDialog, pageHead, emptyState } from "../ui.js";
import { isOpen } from "../counts.js";
import { PROGRESS_ORDER, addDays, daysBetween, dueIn, issueCoverage, parseDay, previewDataset, workCounts, progressOf, safeColor, spanRange, sprintRange } from "../model.js";
import { issueBar, issueDetail, laneDot, prCount, shortDay, sprintBanner, statusPill, workLine } from "./common.js";
import { sprintSeg } from "./overview.js";
import { readRoadmapGroup, readRoadmapScope, writeRoadmapGroup, writeRoadmapScope } from "../prefs.js";
import { pipelineView, roadmapModeSeg } from "./pipeline.js";

const MODES = [
  lazyPair("lane", "s.analytics.lane"),
  lazyPair("agent", "s.inbox.agent"),
  lazyPair("none", "s.inbox.none"),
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
  if (!id) return mode === "agent" ? tn("s.pipeline.noAgent") : tn("s.flow.noLane");
  if (mode === "agent") return ctx.person(id)?.name || id;
  return ctx.lane(id)?.name || id;
}

function groupDot(ctx, mode, id) {
  if (!id) return null;
  if (mode === "lane") return laneDot(ctx.lane(id));
  return h("span.dot", { style: { background: safeColor(ctx.person(id)?.color) }, "aria-hidden": "true" });
}

/** Start order; undated items go last, then by id. */
function byStart(a, b) {
  const ad = Boolean(a.start && a.due);
  const bd = Boolean(b.start && b.due);
  if (ad !== bd) return ad ? -1 : 1;
  return (ad ? a.start.localeCompare(b.start) : 0) || a.id.localeCompare(b.id);
}

/** Horizontal scroll of the timeline per project and scope, kept across redraws. No entry: start at today. */
const timelineScrolls = new Map();

function progressDetail(p) {
  return PROGRESS_ORDER.filter((key) => p.counts[key]).map((key) => tn(`rm.st.${key}`, { n: p.counts[key] })).join(", ");
}

/** A stacked bar by status plus "N% · x/y done". One aria-label carries the numbers. */
function progressBar(items, name) {
  const p = progressOf(items);
  return h(
    "div.rm-prog",
    {
      role: "img",
      "aria-label": tn("rm.progressAria", { name, done: p.done, total: p.total, pct: p.pct, detail: progressDetail(p) }),
      dataset: { pct: String(p.pct), done: String(p.done), total: String(p.total) },
    },
    h(
      "span.rm-pbar",
      { "aria-hidden": "true" },
      PROGRESS_ORDER.filter((key) => p.counts[key]).map((key) => h("i", { dataset: { st: key }, style: { flexGrow: String(p.counts[key]) } })),
    ),
    h("span.rm-ptxt", { "aria-hidden": "true" }, tn("rm.progressText", { pct: p.pct, done: p.done, total: p.total })),
  );
}

function orderGroups(ctx, mode, items) {
  const buckets = new Map();
  for (const item of items) {
    const id = groupId(mode, item);
    if (!buckets.has(id)) buckets.set(id, []);
    buckets.get(id).push(item);
  }
  for (const list of buckets.values()) list.sort(byStart);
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

/**
 * The linked-work summary for a bar and its hover card: the same counts and
 * words as the row and the detail (workLine), and a kind for styling from
 * the PRs (merged, pending) or "issues" when only issues are linked.
 */
function workState(item) {
  const w = workCounts(item);
  const label = workLine(item);
  if (!label) return null;
  const { merged, total } = w.prs;
  // What a narrow bar can hold: the merged (or resolved) share alone.
  const short = total ? `${merged}/${total}` : `${w.issues.resolved}/${w.issues.total}`;
  return { label, short, merged, total, kind: total ? (merged === total ? "merged" : "pending") : "issues" };
}

function cardData(item) {
  const data = previewDataset(item);
  const merge = workState(item);
  if (merge) {
    data.previewMerge = merge.label;
    data.previewMergeKind = merge.kind;
  }
  return data;
}

const isDated = (it) => Boolean(it.start && it.due);
const mondayOf = (day) => addDays(day, -((day.getUTCDay() + 6) % 7));

/** One task in a week or dialog list. */
function taskRow(ctx, it, onPick) {
  const lane = ctx.lane(it.lane);
  const work = workLine(it);
  return h(
    "li.rmx-row",
    { dataset: { item: it.id } },
    h(
      "a",
      { href: ctx.itemHref(it), onclick: onPick || null },
      h(`span.rmx-title${it.status === "cancelled" ? ".is-cancelled" : ""}`, null, it.title),
      h(
        "span.rmx-meta",
        null,
        statusPill(it.status),
        h("span", null, it.due ? tn("rmx.due", { day: shortDay(parseDay(it.due)) }) : tn("rm.noDates")),
        lane ? h("span.rmx-lane", null, laneDot(lane), lane.name) : null,
        h("span.mono", null, it.id),
        work ? h("span", null, work) : null,
      ),
    ),
  );
}

function taskList(ctx, items, onPick) {
  return h("ul.rmx-list", null, items.map((it) => taskRow(ctx, it, onPick)));
}

/** Sort by due date, then id. */
const byDue = (a, b) => (a.due || "").localeCompare(b.due || "") || a.id.localeCompare(b.id);

/**
 * The timeline as a list: late first, then this week and the ones after,
 * then what is finished, then what has no date. A task sits in the week it is due.
 */
function weekList(ctx, items) {
  const thisWeek = mondayOf(ctx.today).getTime();
  const late = items.filter((it) => it.due && isOpen(it) && dueIn(it, ctx.today) < 0).sort(byDue);
  const upcoming = new Map();
  const finished = [];
  for (const it of items.filter((x) => x.due && !late.includes(x)).sort(byDue)) {
    if (!isOpen(it)) finished.push(it);
    else {
      const key = mondayOf(parseDay(it.due)).getTime();
      if (!upcoming.has(key)) upcoming.set(key, []);
      upcoming.get(key).push(it);
    }
  }
  const undated = items.filter((it) => !it.due).sort(byDue);
  const block = (id, title, list, tone) =>
    h(`section.rmx-week${tone ? `.${tone}` : ""}`, { dataset: { week: id } }, h("h2", null, title, " ", h("span.rmx-n", null, String(list.length))), taskList(ctx, list));
  const folded = (id, title, list) =>
    list.length ? h("details.rmx-week", { dataset: { week: id } }, h("summary", null, `${title} (${list.length})`), taskList(ctx, list)) : null;
  const weekTitle = (key) => {
    const from = new Date(key);
    const range = `${shortDay(from)} – ${shortDay(addDays(from, 6))}`;
    const offset = Math.round((key - thisWeek) / (7 * 86400000));
    if (offset === 0) return tn("rmx.week.this", { range });
    if (offset === 1) return tn("rmx.week.next", { range });
    return tn("rmx.week.of", { range });
  };
  return h(
    "div.rmx-weeks",
    null,
    late.length ? block("late", tn("rmx.late"), late, "late") : null,
    [...upcoming.keys()].sort((a, b) => a - b).map((key) => block(shortIso(key), weekTitle(key), upcoming.get(key))),
    !late.length && !upcoming.size ? h("p.rm-note", null, tn("rmx.nothingOpen")) : null,
    folded("done", tn("rmx.finished"), finished),
    folded("undated", tn("rm.noDates"), undated),
  );
}

const shortIso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The answer in numbers: late and due this week. Each opens the tasks it counts. */
function headline(ctx, items) {
  const open = items.filter((it) => it.due && isOpen(it));
  const late = open.filter((it) => dueIn(it, ctx.today) < 0).sort(byDue);
  const monday = mondayOf(ctx.today).getTime();
  const week = open.filter((it) => dueIn(it, ctx.today) >= 0 && mondayOf(parseDay(it.due)).getTime() === monday).sort(byDue);
  const count = (id, text, list, tone) => {
    if (!list.length) return h("span.rmx-stat", { dataset: { stat: id } }, text);
    return h(
      `button.rmx-stat${tone ? `.${tone}` : ""}`,
      {
        type: "button",
        dataset: { stat: id, fk: `rmx-${id}` },
        onclick: () => {
          let dialog = null;
          const body = taskList(ctx, list, () => dialog.close());
          dialog = openDialog({ title: text, closeLabel: tn("rmx.close"), body });
        },
      },
      text,
    );
  };
  return h("div.rmx-head", null, count("late", tc("rmx.nLate", late.length), late, "late"), count("week", tc("rmx.nWeek", week.length), week));
}

function legend() {
  const key = (cls, text) => h("span", null, h(`i.rmx-k.${cls}`, { "aria-hidden": "true" }), text);
  return h("div.rmx-legend", null, key("merged", tn("rmx.key.merged")), key("pending", tn("rmx.key.pending")), key("done", tn("rmx.key.done")), key("today", tn("s.register.today")));
}

/** On a phone the list comes first; view, scope and group sit behind one button. */
function filterToggle(ctx) {
  return h(
    "button.btn.ghost.rmx-filters",
    {
      type: "button",
      "aria-expanded": ctx.ui.rmxFilters ? "true" : "false",
      "aria-controls": "rmx-tools",
      onclick: (event) => {
        ctx.ui.rmxFilters = !ctx.ui.rmxFilters;
        event.currentTarget.setAttribute("aria-expanded", String(ctx.ui.rmxFilters));
        document.getElementById("rmx-tools").classList.toggle("open", ctx.ui.rmxFilters);
      },
    },
    tn("rmx.filters"),
  );
}

export function roadmapView(ctx) {
  if (ctx.route.tab === "pipeline") return pipelineView(ctx);
  const mode = readRoadmapGroup();
  // "sprint": the sprint in view, items with both dates. "all": every item on the board,
  // every sprint, undated items too, over a window that covers all of them.
  const everything = readRoadmapScope() === "all";
  const pool = everything ? ctx.state.items : ctx.sprintItems;
  const shown = everything ? pool.slice() : pool.filter((item) => item.start && item.due);
  const r = (everything && spanRange(ctx.state.sprints, pool)) || sprintRange(ctx.sprint);
  const groups = mode === "none" ? [{ id: "", name: "", items: shown.slice().sort(byStart) }] : orderGroups(ctx, mode, shown);
  const projectId = ctx.state.project.id || "";
  const hidden = hiddenSet(ctx.state.project.id);
  const visible = groups.filter((group) => !hidden.has(group.id));
  const visibleItems = visible.flatMap((group) => group.items);

  const scrollKey = `${projectId}|${everything ? "all" : "sprint"}${everything ? "" : `|${ctx.sprint.id}`}`;
  const todayIdx = daysBetween(r.start, ctx.today);
  const showToday = todayIdx >= 0 && todayIdx < r.days;
  const pctOf = (n) => `calc(100% / ${r.days} * ${n})`;

  const head = [];
  for (let i = 0; i < r.days; i++) {
    const d = addDays(r.start, i);
    head.push(h(`div${i % 7 === 0 ? ".wk" : ""}${showToday && i === todayIdx ? ".now" : ""}`, { title: showToday && i === todayIdx ? tn("s.register.today") : null }, String(d.getUTCDate())));
  }

  const setMode = (next) => {
    writeRoadmapGroup(next);
    hidden.clear();
    ctx.redraw();
  };
  const setScope = (next) => {
    writeRoadmapScope(next);
    timelineScrolls.delete(next === "all" ? `${projectId}|all` : `${projectId}|sprint|${ctx.sprint.id}`);
    if (next === "all") hidden.clear();
    ctx.redraw();
  };
  // A chip isolates its group; tapping the isolated one shows everything again.
  const isolated = (id) => hidden.size > 0 && groups.every((g) => hidden.has(g.id) === (g.id !== id));
  const toggleGroup = (id) => {
    const again = isolated(id);
    hidden.clear();
    if (!again) for (const g of groups) if (g.id !== id) hidden.add(g.id);
    ctx.redraw();
  };

  const cells = [
    h("div"),
    h("div.rm-head", { "aria-hidden": "true", style: { gridTemplateColumns: `repeat(${r.days},1fr)` } }, head),
  ];
  visible.forEach((group, index) => {
    if (mode !== "none") {
      cells.push(h(`div.rm-g${index === 0 ? ".first" : ""}`, null, h("div.rm-gi", null, h("h2", null, groupDot(ctx, mode, group.id), group.name), progressBar(group.items, group.name), issueBar(group.items, group.name))));
    }
    for (const it of group.items.filter(isDated)) {
      const lane = ctx.lane(it.lane);
      const s = Math.max(0, daysBetween(r.start, parseDay(it.start)));
      const e = Math.min(r.days - 1, daysBetween(r.start, parseDay(it.due)));
      const href = ctx.itemHref(it);
      const merge = workState(it);
      const data = cardData(it);
      const barClass = ["bar", it.status === "done" ? "done" : "", merge?.kind === "merged" ? "merged" : "", merge?.kind === "pending" ? "pending" : ""].filter(Boolean).join(".");
      cells.push(
        h("div.rm-l", null, h(`a${it.status === "cancelled" ? ".is-cancelled" : ""}`, { href, tabindex: "-1", dataset: data }, laneDot(lane), h("b", null, it.title)), h("span.mono", null, it.id), h("span.rm-work", null, prCount(it), issueBar(it, it.id, { compact: true }))),
        h(
          "div.rm-r",
          null,
          showToday ? h("div.today-line", { style: { left: pctOf(todayIdx + 0.5) }, "aria-hidden": "true" }) : null,
          e >= s
            ? h(
                `a.${barClass}`,
                {
                  href,
                  // Merged share drawn solid, the rest outlined: merged vs pending reads at a glance.
                  style: { left: pctOf(s), width: pctOf(e - s + 1), "--c": safeColor(lane?.color), ...(merge?.total ? { "--m": `${Math.round((merge.merged / merge.total) * 100)}%` } : {}) },
                  dataset: data,
                  "aria-label": tn("s.roadmap.to", { 0: it.id, 1: it.title, 2: shortDay(parseDay(it.start)), 3: shortDay(parseDay(it.due)), 4: merge ? `, ${merge.label}` : "" }),
                },
                merge
                  ? h("span.bar-m", null, icon(merge.kind === "merged" ? "check" : merge.kind === "issues" ? "issue" : "pr"), h("span.full", null, merge.label), h("span.short", { "aria-hidden": "true" }, merge.short))
                  : null,
              )
            : null,
        ),
      );
    }
  });

  const seg = sprintSeg(ctx, "roadmap");
  if (everything) {
    // No sprint is "current" while every sprint shows; picking one goes back to sprint scope.
    for (const a of seg.querySelectorAll("a")) {
      a.removeAttribute("aria-current");
      a.addEventListener("click", (event) => {
        writeRoadmapScope("sprint");
        // Choosing the sprint the address already names changes no address, so nothing would redraw.
        if (new URL(a.href, location.href).hash === location.hash) {
          event.preventDefault();
          ctx.redraw();
        }
      });
    }
  }
  const scopeLine = h(
    "div.rm-line",
    null,
    h("span.lbl", { id: "rm-scope-lbl" }, tn("rm.scope")),
    h(
      "div.seg",
      { role: "group", "aria-labelledby": "rm-scope-lbl" },
      h("button", { type: "button", "aria-pressed": everything ? "false" : "true", dataset: { fk: "rm-scope-sprint" }, onclick: () => setScope("sprint") }, tn("rm.scope.sprint")),
      h(
        "button",
        { type: "button", "aria-pressed": everything && hidden.size === 0 ? "true" : "false", title: tn("rm.scope.allHint"), dataset: { fk: "rm-scope-all" }, onclick: () => setScope("all") },
        tn("rm.scope.all"),
      ),
    ),
  );
  const visibleIssues = issueBar(visibleItems, tn("rm.all"));
  const issuesLine = visibleIssues
    ? h("div.rm-line.rm-sum.rm-iss", null, h("span.lbl", null, tn("rm.issues")), visibleIssues, h("span.rm-legend", { "aria-hidden": "true" }, issueDetail(issueCoverage(visibleItems))))
    : null;
  const summary = shown.length
    ? h(
        "div.rm-line.rm-sum",
        null,
        h("span.lbl", null, tn("rm.progress")),
        progressBar(visibleItems, tn("rm.all")),
        h("span.rm-legend", { "aria-hidden": "true" }, progressDetail(progressOf(visibleItems))),
        !everything && ctx.sprintItems.length > shown.length ? h("span.rm-dated", { dataset: { datedOnly: "" } }, tn("rm.datedOnly", { dated: shown.length, total: ctx.sprintItems.length })) : null,
      )
    : null;

  // Every task in view that the list shows: the same groups, dated or not.
  const listed = everything ? visibleItems : visibleItems.concat(ctx.sprintItems.filter((it) => !isDated(it) && !hidden.has(groupId(mode, it))));
  const undated = listed.filter((it) => !isDated(it)).sort(byDue);
  const range = `${shortDay(r.start)} – ${shortDay(r.end)}${everything ? ` · ${tn("rm.everythingCrumb")}` : ""}`;

  let wrap = null;
  const view = h(
    "section.view.rmx",
    { "aria-labelledby": "h-rm" },
    pageHead({ id: "h-rm", title: tn("nav.roadmap"), sub: `${range}. ${tn("rmx.sub")}`, actions: [seg] }),
    everything ? null : sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      shown.length || undated.length ? headline(ctx, listed) : null,
      filterToggle(ctx),
      shown.length
        ? h(
            "div.rm-tools",
            { id: "rmx-tools", class: ctx.ui.rmxFilters ? "open" : null },
            roadmapModeSeg(ctx, "timeline"),
            scopeLine,
            h(
              "div.rm-line",
              null,
              h("span.lbl", { id: "rm-group-lbl" }, tn("s.inbox.group")),
              h(
                "div.seg",
                { role: "group", "aria-labelledby": "rm-group-lbl" },
                MODES.map(([id, label]) =>
                  h("button", { type: "button", "aria-pressed": mode === id ? "true" : "false", dataset: { fk: `rm-group-${id}` }, onclick: () => setMode(id) }, label),
                ),
              ),
            ),
            mode === "none"
              ? null
              : h(
                  "div.rm-chips",
                  { role: "group", "aria-label": tn("s.roadmap.showGroups") },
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
                    tn("s.register.all"),
                  ),
                  groups.map((group) =>
                    h(
                      "button.rm-chip",
                      { type: "button", "aria-pressed": isolated(group.id) ? "true" : "false", dataset: { fk: `rm-chip-${group.id || "none"}` }, onclick: () => toggleGroup(group.id) },
                      groupDot(ctx, mode, group.id),
                      group.name,
                    ),
                  ),
                ),
            visible.length ? [summary, ctx.density === "compact" ? null : issuesLine] : h("p.rm-note", null, tn("s.pipeline.nothingInThisFilter")),
            legend(),
          )
        : h("div.rm-tools", { id: "rmx-tools", class: ctx.ui.rmxFilters ? "open" : null }, roadmapModeSeg(ctx, "timeline"), scopeLine),
      shown.length
        ? h(
            "div.rm",
            null,
            (wrap = h(
              "div.rm-wrap",
              {
                tabindex: "0",
                role: "region",
                "aria-label": tn("nav.roadmap"),
                onscroll: (event) => {
                  if (event.currentTarget.isConnected && event.currentTarget.clientWidth) timelineScrolls.set(scrollKey, event.currentTarget.scrollLeft);
                },
              },
              h("div.rm-grid", { style: { "--days": String(r.days), minWidth: `${Math.max(900, 260 + r.days * 22)}px` } }, cells),
            )),
            undated.length
              ? h("details.rmx-undated", { dataset: { undated: "" } }, h("summary", null, tc("rmx.nUndated", undated.length)), taskList(ctx, undated))
              : null,
          )
        : null,
      listed.length ? weekList(ctx, listed) : null,
      shown.length
        ? null
        : everything
          ? emptyState({ title: tn("s.roadmap.noItemsOnThisBoard"), text: tn("s.roadmap.itemsAppearHereOnceThe") })
          : emptyState({ title: tn("s.roadmap.noDatedItemsInThis"), text: tn("s.roadmap.itemsWithBothStartAnd") }),
    ),
  );
  if (wrap) {
    requestAnimationFrame(() => {
      if (!wrap.isConnected || !wrap.clientWidth) return;
      if (timelineScrolls.has(scrollKey)) {
        wrap.scrollLeft = timelineScrolls.get(scrollKey);
        return;
      }
      const line = wrap.querySelector(".today-line");
      const row = line?.parentElement;
      if (line && row) {
        // The label column stays pinned on the left, so centre today in the area to its right.
        const labels = wrap.querySelector(".rm-l")?.offsetWidth || 260;
        wrap.scrollLeft = Math.max(0, row.offsetLeft + line.offsetLeft - (wrap.clientWidth + labels) / 2);
      }
    });
  }
  return view;
}
