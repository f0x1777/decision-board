import { append, h } from "../h.js";
import { getLocale, t as tn, tc as plural } from "../i18n.js";
import {
  EMPTY_COPY,
  collectActivity,
  collectUndated,
  filterEvents,
  heatLevel,
  hoursFor,
  zonedParts,
  summarize,
  weekdayOf,
} from "../analytics.js";
import { daysBetween, isoDay, parseDay, sprintProgress, sprintRange } from "../model.js";
import { linkPill, planText, relTimeEl, setActionFilter, sprintBanner } from "./common.js";
import { pageHead } from "../ui.js";
import { planProgress } from "../plan.js";
import { STATUS, breakdown, laneTable, statusBar } from "./lanetable.js";
import { sprintSeg } from "./overview.js";
import { rosterBreakdown, rosterName } from "../stack.js";
import { funnelSection, intakeSection, mergedSection, paceSection, timesSection, todayOf, missing } from "./flow.js";
import { issuesChart, mergeCharts, progressChart, runsChart } from "./charts.js";
import { dayText, disclose, groupTable, legend, moreList, prItem, rangeText, tc, weekdayName } from "./anparts.js";
import { burnup, collectPrRecords, computeFlow, fmtHours } from "../flow.js";
import { CHART_RANGES, CHART_SERIES, averageHours, chartWindow, fmtTick, fmtValue, labelStride, niceTicks, visibleTotal } from "../chartaxis.js";
import { readChartPrefs, writeChartPrefs } from "../prefs.js";

const TYPES = ["both", "pr", "commit", "you"];

export function analyticsView(ctx) {
  const range = sprintRange(ctx.sprint);
  const start = isoDay(range.start);
  const end = isoDay(range.end);

  const type = TYPES.includes(ctx.route.tab) ? ctx.route.tab : "both";
  const laneId = ctx.route.lane && ctx.lane(ctx.route.lane) ? ctx.route.lane : null;
  const ui = ctx.ui.analytics || (ctx.ui.analytics = { day: null, slot: null });
  if (!ui.chart) ui.chart = readChartPrefs();
  if (!ui.open) ui.open = new Set();

  const all = collectActivity(ctx.state, { start, end, tz: ctx.tz });
  const events = filterEvents(all, { type, group: laneId });
  // Linked PRs with no `updated` time still count in the totals.
  const allUndated = collectUndated(ctx.state, ctx.sprint.id, all);
  const undated = filterEvents(allUndated, { type, group: laneId });
  const summary = summarize(events, undated);
  // Pull requests by group ignore the activity type filter, which only scopes the Activity part.
  const prEvents = [...filterEvents(all, { group: laneId }), ...filterEvents(allUndated, { group: laneId })].filter((ev) => ev.type !== "you");
  // Today in the board timezone, the same calendar the bars are bucketed in.
  const todayIso = todayOf(ctx, zonedParts(ctx.now, ctx.tz));
  // The delivery charts can look past the sprint start (last 7 or 14 days).
  const win = chartWindow({ start, end, today: todayIso, range: ui.chart.range });
  const chartEvents = ui.chart.range === "sprint" ? events : filterEvents(collectActivity(ctx.state, { start: win.start, end: win.end, tz: ctx.tz }), { type, group: laneId });
  // The charts show when the sprint or the last 14 days have activity, so an empty sprint still reaches Last 7 days.
  const recentWin = chartWindow({ start, end, today: todayIso, range: "14" });
  const mergedRecent = () => collectPrRecords(ctx.state).some((r) => { const d = r.mergedAt ? zonedParts(r.mergedAt, ctx.tz)?.day : null; return d && recentWin.days.includes(d); });
  const recent = all.length || undated.length || collectActivity(ctx.state, { ...recentWin, tz: ctx.tz }).length || mergedRecent();
  // A date-specific hour selection that the new range no longer shows is dropped.
  if (ui.slot?.day && !win.days.includes(ui.slot.day)) ui.slot = null;
  const chart = { events: chartEvents, byDay: summarize(chartEvents).days, days: win.days, day: selectedDay(ui, win.days, todayIso), prefs: ui.chart, todayIso };
  const maxHeat = Math.max(0, ...summary.heat.flat().map((cell) => cell.total));

  // One definition of progress for the headline, the group table and today's burn-up point.
  const progress = sprintProgress(ctx.sprintItems);
  const live = progress.total ? { date: isoDay(ctx.today), total: progress.total, done: progress.done, byState: progress } : null;
  const flow = computeFlow(ctx.state, { start, end, tz: ctx.tz, lane: laneId, live, sprint: ctx.sprint.id });
  flow.stored = burnup(ctx.state, { start, end, sprint: ctx.sprint.id });
  const prRows = prByGroup(ctx, prEvents, laneId);
  const merges = mergeCharts(flow.records, { todayIso, tz: ctx.tz, open: ui.open });

  const issues = issuesChart(ctx.state, { todayIso, open: ui.open });
  return h(
    "section.view",
    { "aria-label": tn("nav.analytics") },
    pageHead({ id: "h-an", title: tn("nav.analytics"), sub: `${ctx.sprint.name} · ${tn("fx.page.lead")}`, actions: [sprintSeg(ctx, "analytics")] }),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.an",
        null,
        h("div.an-bar-top", null, jumpNav(), groupPicker(ctx, laneId)),
        headSection(ctx, laneId, todayIso),
        h("div.an-two", { id: "an-sprint" }, paceSection(flow, { start, end, todayIso, progress, laneId, open: ui.open }), intakeSection(ctx.state, flow, { todayIso, laneId, open: ui.open, openIssues: issues })),
        progressChart(flow, { todayIso, laneId, open: ui.open }),
        stuckSection(ctx, laneId),
        h("h2.an-part", { id: "an-prs" }, tn("an.part.prs")),
        prSection(ctx, prRows, flow, ui),
        mergedSection(flow, todayIso, prRows.reduce((n, r) => n + r.merged, 0), ui.open, ctx.tz),
        timesSection(flow, merges),
        funnelSection(flow, !ctx.state.project.stages?.length, ui.open),
        h("h2.an-part", { id: "an-activity" }, tn("an.part.activity")),
        typeFilter(ctx, type),
        h("p.an-lead", { id: "an-hot" }, hotCaption(summary.hottest, summary.undated)),
        events.length || undated.length ? kpiRow(ctx, summary.kpis, ui, ctx.readOnly ? rangeText(start, end) : null, summary.undated) : emptyState(all.length, type),
        recent ? [chartControls(ctx, ui.chart), daySection(ctx, chart.byDay, chart.days, chart.day, chart.prefs, chart.todayIso)] : null,
        recent || events.length || undated.length || merges.hasHeat ? whenSection(ctx, { summary, chart, maxHeat, ui, heat: merges.heat }) : null,
        events.length || undated.length || ui.slot?.day ? listSection(ctx, listedEvents(ui, events, chart, undated), ui, type) : null,
        runsChart(ctx.state, { todayIso, open: ui.open, extra: rosterBlock(ctx, ui) }),
      ),
    ),
  );
}

/** Three jumps: the page is long, and each part answers one question. */
function jumpNav() {
  const go = (id) => document.getElementById(id)?.scrollIntoView({ block: "start" });
  return h(
    "nav.seg.an-jump",
    { "aria-label": tn("fx.jump.label") },
    [["an-sprint", "fx.jump.sprint"], ["an-prs", "an.part.prs"], ["an-activity", "an.part.activity"]].map(([id, label]) => h("button", { type: "button", onclick: () => go(id) }, tn(label))),
  );
}

/** "When is there activity?": one card, three ways to look at the hours. */
function whenSection(ctx, { summary, chart, maxHeat, ui, heat }) {
  const view = ui.when || "week";
  const panes = { week: () => hotSection(ctx, summary, maxHeat, ui), day: () => hourSection(ctx, chart), merges: () => heat };
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-when", dataset: { when: view } },
    h("h2", { id: "an-when" }, tn("fx.when.title")),
    h("p.an-note", null, tn(`fx.when.${view}.lead`)),
    h(
      "div.seg",
      { role: "group", "aria-label": tn("fx.when.title") },
      Object.keys(panes).map((key) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": view === key ? "true" : "false",
            dataset: { fk: `when-${key}`, when: key },
            onclick: () => {
              ui.when = key;
              ctx.setPendingFocus(`when-${key}`);
              ctx.redraw();
            },
          },
          tn(`fx.when.${key}`),
        ),
      ),
    ),
    panes[view](),
  );
}

function groupPicker(ctx, laneId) {
  const select = h(
    "select",
    {
      dataset: { fk: "an-group" },
      onchange: (e) => {
        ctx.setPendingFocus("an-group");
        location.hash = ctx.href("analytics", null, { lane: e.target.value || null });
      },
    },
    h("option", { value: "" }, tn("an.group.all")),
    ctx.state.lanes.map((lane) => h("option", { value: lane.id }, lane.name)),
  );
  select.value = laneId || "";
  return h("label.an-pick.an-group", null, h("span", null, tn("an.group.label")), select);
}

function typeFilter(ctx, type) {
  return h(
    "div.an-ctl",
    null,
    h(
      "nav.seg",
      { "aria-label": tn("an.type.label") },
      TYPES.map((id) => h("a", { href: ctx.href("analytics", null, { tab: id === "both" ? null : id }), aria: { current: type === id ? "true" : null } }, tn(`an.type.${id}`))),
    ),
  );
}

/** Items of the sprint in view, narrowed to the selected group. */
const scopedItems = (ctx, laneId) => (laneId ? ctx.sprintItems.filter((it) => it.lane === laneId) : ctx.sprintItems);

/** One status count of the headline; above zero it opens the inbox list it counted. */
function statusCount(ctx, laneId, key, label, cls, n) {
  const content = [h(`i.st-${cls}`, { "aria-hidden": "true" }), h("span", null, tn(label)), h("b", null, String(n))];
  return h("li", { dataset: { status: key } }, n ? h("a.count", { href: ctx.href("inbox", null, { lane: laneId, agent: null, rigor: null, tab: key }), onclick: () => setActionFilter(null) }, content) : content);
}

/** The answer first: how much is done, how much is left, how long there is. */
function headSection(ctx, laneId, todayIso) {
  const p = sprintProgress(scopedItems(ctx, laneId));
  const plan = planProgress(ctx.state.items, ctx.sprint.id, { lane: laneId || undefined });
  const lane = laneId ? ctx.lane(laneId) : null;
  const range = sprintRange(ctx.sprint);
  const start = isoDay(range.start);
  const end = isoDay(range.end);
  const left = p.total - p.done;
  const days = Math.max(0, daysBetween(parseDay(todayIso), parseDay(end)));
  let title = tn("an.head.empty");
  if (p.total) {
    if (!left) title = tn("an.head.done", { total: p.total });
    else if (todayIso > end) title = tn("an.head.ended", { pct: p.pct, left });
    else if (todayIso < start) title = tn("an.head.upcoming", { total: p.total, day: dayText(start) });
    else title = tn("an.head.running", { pct: p.pct, left: tc("an.head.left", left), days: days ? tc("an.head.days", days) : tn("an.head.lastDay") });
  }
  return h(
    "header.an-status",
    { dataset: { tour: "analytics" } },
    h("h2.an-title", { dataset: { headline: "" } }, lane ? `${lane.name}: ${title}` : title),
    p.total ? h("p.an-herotext", { dataset: { sprintProgress: "", done: p.done, total: p.total } }, tn(lane ? "an.progress.lineLane" : "an.progress.line", { pct: p.pct, done: p.done, total: p.total, lane: lane?.name })) : null,
    p.total
      ? [
          h("div.an-total", { role: "img", "aria-label": breakdown(p) }, statusBar(p, p.total)),
          h("ul.legend.an-counts", null, STATUS.map(([key, label, cls]) => statusCount(ctx, laneId, key, label, cls, p[key]))),
        ]
      : null,
    plan ? h("p.an-note.plan-line", { dataset: { planLine: "" } }, planText(ctx, plan)) : null,
    plan && plan.done > plan.keptDone ? h("p.an-note", { dataset: { planWhy: "" } }, tc("an.status.movedDone", plan.done - plan.keptDone, { moved: plan.moved })) : null,
  );
}

/** Where the work is left, by lane. */
function stuckSection(ctx, laneId) {
  const table = laneTable(ctx, { id: "an", items: scopedItems(ctx, laneId), laneId });
  if (!table) return null;
  return h("section.an-sec", { "aria-labelledby": "an-progress", dataset: { groupProgress: "" } }, h("h2", { id: "an-progress" }, tn("an.stuck.title")), h("p.an-note.an-intro", null, tn("an.progress.note")), table);
}

const PR_SEGMENTS = [
  [(r) => r.merged, "an.prs.merged", "done"],
  [(r) => r.review + r.open, "an.prs.waiting", "doing"],
  [(r) => r.other, "an.prs.other", "todo"],
];
const PR_STATE = [["merged", "an.prs.merged"], ["review", "an.prs.review"], ["open", "an.prs.open"], ["other", "an.prs.other"]];

/** The shared link pill, with its label in the board language. */
function statePill(state) {
  const pill = linkPill(state);
  pill.textContent = tn(`an.state.${state}`);
  return pill;
}

function prByGroup(ctx, events, laneId) {
  const byId = new Map(summarize(events.filter((ev) => !ev.undated), events.filter((ev) => ev.undated)).groups.map((g) => [g.id, g]));
  const lanes = ctx.state.lanes.filter((l) => !laneId || l.id === laneId);
  const rows = lanes.map((lane) => ({ id: lane.id, name: lane.name, prs: 0, open: 0, review: 0, merged: 0, other: 0, commits: 0, ...byId.get(lane.id), events: events.filter((ev) => ev.group === lane.id) }));
  for (const stats of byId.values()) {
    if (!ctx.lane(stats.id)) rows.push({ ...stats, name: stats.id || tn("an.share.noLane"), events: events.filter((ev) => ev.group === stats.id) });
  }
  return rows;
}

/** Pull requests by group, on one shared scale. A row opens its pull requests and commits. */
function prSection(ctx, all, flow, ui) {
  const active = all.filter((r) => r.prs || r.commits).sort((a, b) => b.merged - a.merged || b.prs - a.prs || a.name.localeCompare(b.name));
  const quiet = all.filter((r) => !r.prs && !r.commits);
  const max = Math.max(1, ...active.map((r) => r.prs));
  const cycle = new Map(flow.throughput.lanes.map((r) => [r.lane, r.cycleMedian]));
  const keys = ["merged", "review", "open", "commits"];
  const sum = (key) => active.reduce((n, r) => n + r[key], 0);
  const breakdownPr = (r) => PR_STATE.filter(([key]) => r[key]).map(([key, label]) => `${tn(label)} ${r[key]}`).join(" · ") || tn("an.prs.none");
  const list = (events) => {
    const rows = events.filter((ev) => ev.type === "pr" || ev.type === "commit");
    return rows.length
      ? moreList(rows, (ev) => h("li", null, h("span.k", null, ev.type === "commit" ? tn("an.chart.commit") : ev.state ? statePill(ev.state) : tn("an.prs.one")), ev.url ? h("a", { href: ev.url, target: "_blank", rel: "noopener noreferrer" }, ev.title) : h("span", null, ev.title)))
      : null;
  };
  const detail = (r) => () => [
    h("p.an-note", null, [breakdownPr(r), tc("an.prs.commitCount", r.commits), cycle.get(r.id) != null ? tn("an.prs.cycle", { v: fmtHours(cycle.get(r.id)) }) : null].filter(Boolean).join(" · ")),
    list(r.events),
  ];
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-groups", dataset: { flow: "lanes" } },
    h("h2", { id: "an-groups" }, tn("an.prs.title")),
    h("p.an-note.an-intro", null, tn("an.deliveries.note")),
    active.length
      ? [
          groupTable({
            id: "prs",
            open: ui.open,
            sort: ui.prSort || (ui.prSort = {}),
            headers: [tn("an.col.group")],
            columns: keys.map((key) => ({ id: key, label: tn(`an.prs.${key}`) })),
            rows: active.map((r) => ({
              id: r.id,
              name: r.name,
              bar: PR_SEGMENTS.map(([count, , cls]) => (count(r) ? h(`i.st-${cls}`, { style: { width: `${(count(r) / max) * 100}%` } }) : null)),
              barLabel: `${r.name}: ${breakdownPr(r)}`,
              cells: keys.map((key) => String(r[key])),
              detail: detail(r),
            })),
            total: active.length > 1 ? { name: tn("an.group.all"), cells: keys.map((key) => String(sum(key))), detail: () => list(active.flatMap((r) => r.events)) } : null,
          }),
          legend(PR_SEGMENTS.map(([, label, cls]) => [`.st-${cls}`, tn(label)])),
        ]
      : missing(tn("an.prs.need"), "lanes"),
    quiet.length && active.length ? h("p.an-note", null, tn("an.prs.quiet", { names: quiet.map((r) => r.name).join(", ") })) : null,
  );
}

/** Tasks and pull requests per model, inside the runs card. A row opens the tasks it counted. */
function rosterBlock(ctx, ui) {
  const rows = rosterBreakdown(ctx.state);
  if (!rows.length) return null;
  return disclose(
    "roster",
    tn("an.roster.title"),
    ui.open,
    h(
      "ul.an-roster",
      null,
      rows.map((row) => {
        const items = ctx.state.items.filter((it) => (Array.isArray(it.by) ? it.by : [it.by]).includes(row.id));
        return h(
          "li",
          null,
          disclose(
            `roster-${row.id}`,
            [h("span", null, rosterName(ctx.state, row.id)), h("b", null, `${plural("count.item", row.items)} · ${plural("count.pr", row.prs)}`)],
            ui.open,
            moreList(items, (it) => h("li", null, h("a", { href: ctx.itemHref(it) }, it.title), h("span.k", null, it.id))),
          ),
        );
      }),
    ),
  );
}

function emptyState(total, type) {
  if (total && type === "you") return h("div.empty", null, h("b", null, tn("an.empty.youTitle")), tn("an.empty.youBody"));
  if (total) return h("div.empty", null, h("b", null, tn("an.empty.filterTitle")), tn("an.empty.filterBody"));
  return h("div.empty", null, h("b", null, tn("an.empty.title")), tn("an.empty.body"), h("pre.an-ex", null, EMPTY_COPY.example));
}

function hotCaption(hot, undated) {
  if (!hot?.total) return undated > 0 ? tc("an.hot.undated", undated) : tn("an.hot.none");
  return tn("an.hot.caption", { day: weekdayName(hot.weekday), hour: String(hot.hour).padStart(2, "0"), events: tc("an.events", hot.total) });
}

const KINDS = {
  open: ["an.kpi.open", (ev) => ev.type === "pr" && ev.state === "open"],
  merged: ["an.kpi.merged", (ev) => ev.type === "pr" && ev.state === "merged"],
  review: ["an.kpi.review", (ev) => ev.type === "pr" && ev.state === "review"],
  commits: ["an.kpi.commits", (ev) => ev.type === "commit"],
};

/** The sprint's counts. Each one above zero shows exactly its events in the list below. */
function kpiRow(ctx, kpis, ui, pastRange, undated = 0) {
  const tiles = Object.entries(KINDS).map(([key, [label]]) => {
    const n = kpis[key];
    const content = [h("b", null, String(n)), h("span", null, tn(label))];
    if (!n) return h("div.kpi", null, content);
    return h(
      "button.kpi",
      {
        type: "button",
        "aria-pressed": ui.kind === key ? "true" : "false",
        dataset: { fk: `kpi-${key}` },
        onclick: () => {
          ui.kind = ui.kind === key ? null : key;
          ui.slot = null;
          ctx.setPendingFocus(`kpi-${key}`);
          ctx.redraw();
          if (ui.kind) document.getElementById("an-list")?.scrollIntoView({ block: "start" });
        },
      },
      content,
    );
  });
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-kpi" },
    h("h2", { id: "an-kpi" }, tn("an.kpi.title"), pastRange ? h("span", null, pastRange) : null),
    h("div.kpis.an-kpis", null, tiles),
    kpis.yours ? h("p.an-note", null, tc("an.kpi.yours", kpis.yours)) : null,
    undated ? h("p.an-note", { id: "an-undated" }, tc("an.kpi.undated", undated)) : null,
  );
}

/** What the event list shows: an hour picked on a chart, a count picked above, else everything. */
function listedEvents(ui, events, chart, undated) {
  // A date-specific selection comes from the hour chart, whose window can reach before the sprint.
  if (ui.slot) return listFor(ui.slot.day ? chart.events : events, ui.slot);
  return ui.kind ? [...events, ...undated].filter(KINDS[ui.kind][1]) : events;
}

// ---------- delivery charts (by day, by hour) ----------

const SERIES = [
  ["pr", "prs", "an.chart.pr"],
  ["commit", "commits", "an.chart.commit"],
  ["you", "yours", "an.chart.you"],
];

function savePrefs(ctx, patch, focus) {
  const next = writeChartPrefs({ ...ctx.ui.analytics.chart, ...patch });
  ctx.ui.analytics.chart = next;
  if (focus) ctx.setPendingFocus(focus);
  ctx.redraw();
}

/** One row above both charts: range, the series (also the legend), and the table view. */
function chartControls(ctx, prefs) {
  return h(
    "div.an-ctl",
    { dataset: { chartControls: "" } },
    h(
      "div.seg",
      { role: "group", "aria-label": tn("an.chart.range") },
      CHART_RANGES.map((id) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": prefs.range === id ? "true" : "false",
            dataset: { fk: `range-${id}`, range: id },
            onclick: () => savePrefs(ctx, { range: id }, `range-${id}`),
          },
          tn(`an.chart.range.${id}`),
        ),
      ),
    ),
    h(
      "div.an-keys",
      { role: "group", "aria-label": tn("an.chart.series") },
      SERIES.map(([id, , label]) =>
        h(
          "button.an-key",
          {
            type: "button",
            "aria-pressed": prefs.series[id] ? "true" : "false",
            dataset: { fk: `series-${id}`, series: id },
            onclick: () => {
              const series = { ...prefs.series, [id]: !prefs.series[id] };
              if (!CHART_SERIES.some((k) => series[k])) return;
              savePrefs(ctx, { series }, `series-${id}`);
            },
          },
          h(`i.${id}`, { "aria-hidden": "true" }),
          tn(label),
        ),
      ),
    ),
    h(
      "button.an-key.an-tbl",
      {
        type: "button",
        "aria-pressed": prefs.table ? "true" : "false",
        dataset: { fk: "chart-table" },
        onclick: () => savePrefs(ctx, { table: !prefs.table }, "chart-table"),
      },
      tn("an.chart.table"),
    ),
  );
}


/**
 * A stacked column chart with a y axis (round ticks and hairline grid), x
 * labels thinned to fit, a tooltip on hover and keyboard focus, and the max
 * value printed on its column. Every string goes in as text.
 */
function barChart({ id, slots, series, integer = true, yTitle, xTitle, groupLabel, labelPx, steps, onShow, onHide }) {
  const totals = slots.map((s) => visibleTotal(s.cell, series));
  const max = Math.max(0, ...totals);
  const axis = niceTicks(max, { integer });
  const maxIdx = max > 0 ? totals.indexOf(max) : -1;
  const n = slots.length;
  const tip = h("div.an-tip", { hidden: true, "aria-hidden": "true" });

  const show = (i) => {
    const s = slots[i];
    const total = totals[i];
    tip.replaceChildren();
    append(tip, [
      h("b", null, fmtValue(total)),
      h("span.when", null, s.tipTitle),
      SERIES.filter(([key]) => series[key]).map(([key, field, label]) => h("span.row", null, h(`i.${key}`), h("span", null, tn(label)), h("b", null, fmtValue(s.cell[field])))),
    ]);
    const left = ((i + 0.5) / n) * 100;
    tip.style.left = `${left}%`;
    tip.style.bottom = `calc(${Math.min(100, (total / axis.top) * 100)}% + 8px)`;
    tip.dataset.edge = left < 18 ? "start" : left > 82 ? "end" : "";
    tip.hidden = false;
    onShow?.(s.aria);
  };
  const hide = () => {
    tip.hidden = true;
    onHide?.();
  };

  const bars = slots.map((s, i) => {
    const pct = axis.top ? (totals[i] / axis.top) * 100 : 0;
    const cls = ["", s.today ? "today" : "", s.off ? "off" : "", s.future ? "future" : ""].filter(Boolean).join(".");
    return h(
      // A bar with no action is a focusable mark, not a button that does nothing.
      `${s.onclick ? "button" : "span"}.an-col${cls ? "." + cls : ""}`,
      {
        type: s.onclick ? "button" : null,
        role: s.onclick ? null : "img",
        tabindex: s.onclick ? null : "0",
        "aria-label": s.aria,
        "aria-pressed": s.pressed == null ? null : s.pressed ? "true" : "false",
        dataset: { fk: s.fk, slot: s.key },
        onclick: s.onclick || null,
        onfocus: () => show(i),
        onblur: hide,
        onpointerenter: () => show(i),
        onpointerleave: hide,
      },
      h(
        "span.an-bar",
        { style: { height: `${pct}%` }, "aria-hidden": "true" },
        SERIES.map(([key, field]) => (series[key] && s.cell[field] ? h(`i.${key === "commit" ? "cm" : key}`, { style: { flex: String(s.cell[field]) } }) : null)),
      ),
      i === maxIdx ? h("span.an-val", { style: { bottom: `${pct}%` }, "aria-hidden": "true" }, fmtValue(max)) : null,
    );
  });

  const labels = slots.map((s) => h(`span${s.today ? ".today" : ""}${s.off ? ".off" : ""}`, null, s.xLabel));
  const xs = h("div.an-x", { "aria-hidden": "true" }, labels);
  const todayIdx = slots.findIndex((s) => s.today);
  const fit = () => {
    const width = xs.clientWidth;
    const stride = labelStride(n, width, labelPx, steps);
    // Slots a label needs so it does not touch today's label, which always shows.
    const gap = width > 0 ? Math.ceil(labelPx / (width / n)) : stride;
    labels.forEach((el, i) => {
      const near = todayIdx >= 0 && i !== todayIdx && Math.abs(i - todayIdx) < gap;
      el.style.visibility = i === todayIdx || (i % stride === 0 && !near) ? "" : "hidden";
    });
  };
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => {
      if (!xs.isConnected) return ro.disconnect();
      fit();
    });
    ro.observe(xs);
  } else requestAnimationFrame(fit);

  return h(
    "div.an-chart",
    { dataset: { chart: id } },
    h("p.an-ytitle", null, yTitle),
    h(
      "div.an-plot",
      null,
      axis.ticks.map((v) => h("div.an-tick", { style: { bottom: `${(v / axis.top) * 100}%` }, dataset: { tick: String(v) } }, h("span", null, fmtTick(v)))),
      h("div.an-bars", { role: "group", "aria-label": groupLabel }, bars),
      tip,
    ),
    xs,
    xTitle ? h("p.an-xtitle", null, xTitle) : null,
  );
}

function offDays(ctx) {
  return new Set(Array.isArray(ctx.sprint?.offDays) ? ctx.sprint.offDays : []);
}

function chartLegend() {
  return h(
    "div.legend.an-legend",
    { "aria-hidden": "true" },
    h("span", null, h("i.off-key"), tn("an.chart.off")),
    h("span", null, h("i.today-key"), tn("an.chart.today")),
  );
}

function daySection(ctx, byDay, days, day, prefs, todayIso) {
  const infos = days.map((d) => byDay.get(d) || { day: d, weekday: weekdayOf(d), prs: 0, commits: 0, yours: 0, total: 0 });
  const current = infos.find((info) => info.day === day) || infos[0];
  const fallback = dayCaption(current, prefs.series);
  const cap = h("p.an-cap", { id: "an-day-cap" }, fallback);
  const off = offDays(ctx);
  const slots = infos.map((info) => {
    const flags = [info.day === todayIso ? tn("an.chart.today") : "", info.day > todayIso ? tn("an.chart.upcoming") : "", off.has(info.day) || info.weekday >= 5 ? tn("an.chart.off") : ""].filter(Boolean);
    const caption = dayCaption(info, prefs.series);
    return {
      key: info.day,
      cell: info,
      xLabel: dayText(info.day),
      tipTitle: `${weekdayName(info.weekday)} ${dayText(info.day)}${flags.length ? ` · ${flags.join(" · ")}` : ""}`.trim(),
      aria: flags.length ? `${caption} · ${flags.join(" · ")}` : caption,
      today: info.day === todayIso,
      off: off.has(info.day) || info.weekday >= 5,
      future: info.day > todayIso,
      pressed: info.day === day,
      fk: `day-${info.day}`,
      onclick: () => {
        ctx.ui.analytics.day = info.day;
        ctx.ui.analytics.slot = null;
        ctx.setPendingFocus(`day-${info.day}`);
        ctx.redraw();
      },
    };
  });
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-days" },
    h("h2", { id: "an-days" }, tn("an.deliveries.day"), h("span", null, rangeText(days[0], days.at(-1)))),
    cap,
    barChart({
      id: "day",
      slots,
      series: prefs.series,
      yTitle: tn("an.chart.yDay"),
      groupLabel: tn("an.table.byDay"),
      labelPx: 46,
      steps: [1, 2, 3, 7, 14],
      onShow: (text) => (cap.textContent = text),
      onHide: () => (cap.textContent = fallback),
    }),
    chartLegend(),
    dayTable(infos, prefs.table),
  );
}

const ALL_SERIES = { pr: true, commit: true, you: true };

/** The counts of the visible series only, so an accessible name matches the plotted bar. */
function seriesPhrase(cell, series = ALL_SERIES) {
  const parts = [];
  if (series.pr) parts.push(tc("an.count.pr", cell.prs));
  if (series.commit) parts.push(tc("an.count.commit", cell.commits));
  // With only decisions visible a zero still gets its count, so the name never ends in a bare separator.
  if (series.you && (cell.yours || (!series.pr && !series.commit))) parts.push(tc("an.count.decision", cell.yours));
  return parts.join(" · ");
}

function dayCaption(info, series = ALL_SERIES) {
  const when = `${weekdayName(info.weekday)} ${dayText(info.day)}`;
  const counts = seriesPhrase(info, series);
  return counts ? `${when} · ${counts}` : when;
}

const activityHead = (first) => h("thead", null, h("tr", null, [first, tn("an.col.prs"), tn("an.kpi.commitsHead"), tn("an.col.decisions")].map((name) => h("th", { scope: "col" }, name))));

function dayTable(infos, visible) {
  return h(
    visible ? "table.an-table" : "table.sr-only",
    null,
    h("caption", null, tn("an.table.byDay")),
    activityHead(tn("an.chart.day")),
    h(
      "tbody",
      null,
      infos.map((info) =>
        h("tr", null, h("th", { scope: "row" }, info.day), h("td", null, String(info.prs)), h("td", null, String(info.commits)), h("td", null, String(info.yours))),
      ),
    ),
  );
}

function hourSection(ctx, { events, days, day, prefs, todayIso }) {
  const elapsed = days.filter((d) => d <= todayIso);
  const avg = prefs.avg;
  const hours = avg ? averageHours(events, elapsed) : hoursFor(events, day);
  const sum = (field) => hours.reduce((n, slot) => n + slot[field], 0);
  const info = { day, weekday: weekdayOf(day), prs: sum("prs"), commits: sum("commits"), yours: sum("yours"), total: sum("total") };
  const fallback = avg ? tn("an.chart.avgOver", { n: elapsed.length }) : dayCaption(info, prefs.series);
  const cap = h("p.an-cap", { id: "an-hour-cap" }, fallback);
  const hh = (hour) => String(hour).padStart(2, "0");
  const slots = hours.map((slot) => {
    const label = `${hh(slot.hour)}:00 · ${avg ? `${fmtValue(visibleTotal(slot, prefs.series))} ${tn("an.chart.perDayAvg")}` : seriesPhrase(slot, prefs.series)}`;
    const pressed = !avg && Boolean(ctx.ui.analytics.slot && ctx.ui.analytics.slot.hour === slot.hour && (ctx.ui.analytics.slot.day ? ctx.ui.analytics.slot.day === day : weekdayOf(day) === ctx.ui.analytics.slot.weekday));
    return {
      key: String(slot.hour),
      cell: slot,
      xLabel: hh(slot.hour),
      tipTitle: avg ? `${hh(slot.hour)}:00 · ${tn("an.chart.avgOver", { n: elapsed.length })}` : `${hh(slot.hour)}:00 · ${dayText(day)}`,
      aria: label,
      pressed: avg ? null : pressed,
      fk: `hour-${day}-${slot.hour}`,
      onclick: avg
        ? null
        : () => {
            ctx.ui.analytics.day = day;
            ctx.ui.analytics.slot = { weekday: weekdayOf(day), hour: slot.hour, day };
            ctx.setPendingFocus(`hour-${day}-${slot.hour}`);
            ctx.redraw();
          },
    };
  });
  const tz = ctx.tz || "UTC";
  return h(
    "div.an-pane",
    { role: "group", "aria-labelledby": "an-hours" },
    h("h3", { id: "an-hours" }, tn("an.deliveries.hour"), h("span", null, avg ? tn("an.chart.avgOver", { n: elapsed.length }) : dayText(day))),
    h(
      "div.an-ctl",
      { dataset: { hourControls: "" } },
      h(
        "div.seg",
        { role: "group", "aria-label": tn("an.chart.hourMode") },
        [
          [false, "an.chart.oneDay"],
          [true, "an.chart.average"],
        ].map(([value, label]) =>
          h(
            "button",
            {
              type: "button",
              "aria-pressed": avg === value ? "true" : "false",
              dataset: { fk: `hour-mode-${value}` },
              onclick: () => savePrefs(ctx, { avg: value }, `hour-mode-${value}`),
            },
            tn(label),
          ),
        ),
      ),
      h(
        "label.an-pick",
        null,
        h("span", null, tn("an.chart.day")),
        h(
          "select",
          {
            disabled: avg,
            dataset: { fk: "hour-day" },
            onchange: (e) => {
              ctx.ui.analytics.day = e.target.value;
              ctx.ui.analytics.slot = null;
              ctx.setPendingFocus("hour-day");
              ctx.redraw();
            },
          },
          days.map((d) => {
            const opt = h("option", { value: d }, `${weekdayName(weekdayOf(d))} ${dayText(d)}${d === todayIso ? ` · ${tn("an.chart.today")}` : ""}`);
            opt.selected = d === day;
            return opt;
          }),
        ),
      ),
    ),
    cap,
    barChart({
      id: "hour",
      slots,
      series: prefs.series,
      integer: !avg,
      yTitle: tn(avg ? "an.chart.yAvg" : "an.chart.yHour"),
      xTitle: tn("an.chart.xHour", { tz }),
      groupLabel: avg ? tn("an.table.avgByHour") : tn("an.table.byHour", { day: dayText(day) }),
      labelPx: 24,
      steps: [1, 2, 3, 4, 6, 12],
      onShow: (text) => (cap.textContent = text),
      onHide: () => (cap.textContent = fallback),
    }),
    h(
      prefs.table ? "table.an-table" : "table.sr-only",
      null,
      h("caption", null, avg ? tn("an.table.avgByHour") : tn("an.table.byHour", { day: dayText(day) })),
      activityHead(tn("an.col.hour")),
      h(
        "tbody",
        null,
        hours.map((slot) =>
          h("tr", null, h("th", { scope: "row" }, `${hh(slot.hour)}:00`), h("td", null, fmtValue(slot.prs)), h("td", null, fmtValue(slot.commits)), h("td", null, fmtValue(slot.yours))),
        ),
      ),
    ),
  );
}

function hotSection(ctx, summary, maxHeat, ui) {
  const hours = [0, 6, 12, 18];
  return h(
    "div.an-pane",
    { role: "group", "aria-labelledby": "an-heat" },
    h("h3", { id: "an-heat" }, tn("an.heat.title")),
    h(
      "div.an-hot",
      null,
        h(
          "table.heat",
          null,
          h("caption", { class: "sr-only" }, tn("an.heat.caption")),
          h("colgroup", null, h("col.day"), h("col.hr", { span: "24" })),
        h(
          "thead",
          { "aria-hidden": "true" },
          h(
            "tr",
            null,
            h("th", null, ""),
            Array.from({ length: 24 }, (_, hour) => h("th.hr", { scope: "col" }, hours.includes(hour) ? String(hour) : "")),
          ),
        ),
        h(
          "tbody",
          null,
          Array.from({ length: 7 }, (_, weekday) =>
            h(
              "tr",
              null,
              h("th", { scope: "row" }, weekdayName(weekday)),
              summary.heat[weekday].map((cell, hour) =>
                h(
                  "td",
                  null,
                  h("button", {
                    type: "button",
                    "data-lv": String(heatLevel(cell.total, maxHeat)),
                    "aria-label": slotName(weekday, hour, cell),
                    "aria-pressed": ui.slot && ui.slot.weekday === weekday && ui.slot.hour === hour ? "true" : "false",
                    dataset: { fk: `slot-${weekday}-${hour}` },
                    onclick: () => {
                      ctx.ui.analytics.slot = { weekday, hour };
                      ctx.setPendingFocus(`slot-${weekday}-${hour}`);
                      ctx.redraw();
                    },
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        "ol.an-top",
        null,
        summary.top.length
          ? summary.top.map((row) => h("li", null, h("span", null, `${weekdayName(row.weekday)} ${String(row.hour).padStart(2, "0")}:00`), h("b", null, tc("an.events", row.total))))
          : h("li", null, tn("an.hot.none")),
      ),
    ),
  );
}

function slotName(weekday, hour, cell) {
  const bits = [tc("an.count.commit", cell.commits), tc("an.count.pr", cell.prs)];
  if (cell.yours) bits.push(tc("an.count.decision", cell.yours));
  return `${weekdayName(weekday, true)} ${String(hour).padStart(2, "0")}:00, ${bits.join(", ")}`;
}

function listFor(events, slot) {
  if (!slot) return events;
  return events.filter((ev) => ev.weekday === slot.weekday && ev.hour === slot.hour && (slot.day == null || ev.day === slot.day));
}

function listSection(ctx, listed, ui, type) {
  const slot = ui.slot;
  const kind = !slot && ui.kind;
  const heading = slot
    ? `${slot.day ? dayText(slot.day) : weekdayName(slot.weekday)} ${String(slot.hour).padStart(2, "0")}:00`
    : kind ? tn(KINDS[kind][0]) : tn("an.list.title");
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-list" },
    h(
      "h2",
      { id: "an-list" },
      heading,
      h("span", null, String(listed.length)),
      slot || kind
        ? h(
            "button.an-clear",
            {
              type: "button",
              onclick: () => {
                ui.slot = null;
                ui.kind = null;
                ctx.redraw();
              },
            },
            tn("an.list.all"),
          )
        : null,
    ),
    listed.length
      ? moreList(listed, (ev) => eventRow(ctx, ev), { step: 12, tag: "div.an-list", attrs: { role: "list" } })
      : h("p.an-note", null, tn(type === "you" ? "an.list.noDecisions" : "an.list.none")),
  );
}

function eventRow(ctx, ev) {
  const lane = ctx.lane(ev.group);
  const kind = ev.type === "pr" ? "PR" : ev.type === "commit" ? "Commit" : tn("an.type.youOne");
  return h(
    "div.an-ev",
    { role: "listitem" },
    h("span.k", null, kind),
    h("span.g", null, lane?.name || ev.group || "—"),
    h("span.tt", null, ev.title),
    ev.state ? statePill(ev.state) : null,
    ev.at ? relTimeEl(ev.at, ctx) : null,
    ev.url ? h("a.ext", { href: ev.url, target: "_blank", rel: "noopener noreferrer", "aria-label": tn("an.list.openAria", { title: ev.title }) }, tn("an.list.open")) : null,
  );
}

/** The day the hour chart shows: the one picked, else today, else the window's last day. */
function selectedDay(ui, days, today) {
  if (ui.day && days.includes(ui.day)) return ui.day;
  if (days.includes(today)) return today;
  return days.filter((day) => day <= today).at(-1) || days.at(-1) || today;
}
