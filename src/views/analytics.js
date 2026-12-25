import { append, h } from "../h.js";
import { t as tn, tc, lazyPair } from "../i18n.js";
import {
  EMPTY_COPY,
  WEEKDAYS,
  collectActivity,
  collectUndated,
  filterEvents,
  heatLevel,
  hoursFor,
  zonedParts,
  slotLabel,
  summarize,
  weekdayOf,
  shareSlices,
} from "../analytics.js";
import { addDays, fmtDay, isoDay, parseDay, groupProgress, safeColor, sprintProgress, sprintRange } from "../model.js";
import { laneDot, linkPill, planLaneText, planText, relTimeEl, sprintBanner, topbar } from "./common.js";
import { lanesWithMoves, planProgress } from "../plan.js";
import { sprintSeg } from "./overview.js";
import { rosterBreakdown, rosterName } from "../stack.js";
import { flowSections } from "./flow.js";
import { collectPrRecords } from "../flow.js";
import { CHART_RANGES, CHART_SERIES, averageHours, chartWindow, fmtTick, fmtValue, labelStride, niceTicks, visibleTotal } from "../chartaxis.js";
import { readChartPrefs, writeChartPrefs } from "../prefs.js";

const TYPES = [
  lazyPair("both", "s.analytics.both"),
  ["pr", "PRs"],
  lazyPair("commit", "s.analytics.commits"),
  lazyPair("you", "s.analytics.yours"),
];

export function analyticsView(ctx) {
  const range = sprintRange(ctx.sprint);
  const start = isoDay(range.start);
  const end = isoDay(range.end);

  const type = TYPES.some(([id]) => id === ctx.route.tab) ? ctx.route.tab : "both";
  const laneId = ctx.route.lane && ctx.lane(ctx.route.lane) ? ctx.route.lane : null;
  const ui = ctx.ui.analytics || (ctx.ui.analytics = { day: null, slot: null });
  if (!ui.chart) ui.chart = readChartPrefs();

  const all = collectActivity(ctx.state, { start, end, tz: ctx.tz });
  const events = filterEvents(all, { type, group: laneId });
  // Linked PRs with no `updated` time still count in the totals.
  const undated = filterEvents(collectUndated(ctx.state, ctx.sprint.id, all), { type, group: laneId });
  const summary = summarize(events, undated);
  // Today in the board timezone, the same calendar the bars are bucketed in.
  const todayIso = zonedParts(ctx.now, ctx.tz)?.day || isoDay(ctx.today);
  // The delivery charts can look past the sprint start (last 7 or 14 days).
  const win = chartWindow({ start, end, today: todayIso, range: ui.chart.range });
  const chartEvents = ui.chart.range === "sprint" ? events : filterEvents(collectActivity(ctx.state, { start: win.start, end: win.end, tz: ctx.tz }), { type, group: laneId });
  // The charts show when the sprint or the last 14 days have activity, so an empty sprint still reaches Last 7 days.
  const recentWin = chartWindow({ start, end, today: todayIso, range: "14" });
  // A merge dated by mergedAt inside the window shows the charts and the lane share even when its `updated` time is elsewhere.
  const mergedRecent = () => collectPrRecords(ctx.state).some((r) => { const d = r.mergedAt ? zonedParts(r.mergedAt, ctx.tz)?.day : null; return d && recentWin.days.includes(d); });
  const recent = all.length || undated.length || collectActivity(ctx.state, { ...recentWin, tz: ctx.tz }).length || mergedRecent();
  // A date-specific hour selection that the new range no longer shows is dropped.
  if (ui.slot?.day && !win.days.includes(ui.slot.day)) ui.slot = null;
  const chart = { events: chartEvents, byDay: summarize(chartEvents).days, days: win.days, day: selectedDay(ui, win.days, todayIso), prefs: ui.chart, todayIso };
  const maxHeat = Math.max(0, ...summary.heat.flat().map((cell) => cell.total));

  const windowLabel = ctx.readOnly ? `${fmtDay(range.start)} – ${fmtDay(range.end)}` : "this sprint";

  return h(
    "section.view",
    { "aria-label": tn("nav.analytics") },
    topbar(tn("nav.analytics"), ctx.sprint.name, sprintSeg(ctx, "analytics")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.ov",
        null,
        // Delivery first (progress, scope, merges, timing), then the activity detail.
        filters(ctx, type, laneId),
        sprintLine(ctx, laneId),
        progressSection(ctx, laneId),
        type === "commit" || type === "you" ? null : flowSections(ctx, { start, end, laneId }),
        h("h2.an-part", { id: "an-activity" }, tn("an.part.activity")),
        h("p.an-lead", { id: "an-hot", "data-tour": "analytics" }, summary.caption),
        events.length || undated.length ? bodyTop(ctx, summary, windowLabel) : emptyState(all.length, type),
        recent ? chartBlock(ctx, chart, { type, laneId }) : null,
        events.length || undated.length
          ? bodyBottom(ctx, { summary, events, chart, maxHeat, ui, type })
          : ui.slot?.day
            ? listSection(ctx, listFor(chart.events, ui.slot), events, ui, type) // an hour picked on the chart lists its events even when the sprint is empty
            : null,
        rosterBlock(ctx),
      ),
    ),
  );
}

function rosterBlock(ctx) {
  const rows = rosterBreakdown(ctx.state);
  if (!rows.length) return null;
  return h(
    "section.an-sec",
    { "aria-label": tn("s.analytics.roster") },
    h("h2", null, tn("s.analytics.roster")),
    h(
      "ul.roster-counts",
      null,
      rows.map((row) => h("li", null, `${rosterName(ctx.state, row.id)} · ${tc("count.item", row.items)} · ${tc("count.prShort", row.prs)}`)),
    ),
  );
}

function filters(ctx, type, laneId) {
  return h(
    "div.an-filters",
    null,
    h(
      "nav.seg",
      { "aria-label": tn("s.analytics.activityType") },
      TYPES.map(([id, label]) =>
        h(
          "a",
          {
            href: ctx.href("analytics", null, { tab: id === "both" ? null : id }),
            aria: { current: type === id ? "true" : null },
          },
          label,
        ),
      ),
    ),
    h(
      "nav.seg",
      { "aria-label": tn("s.analytics.lane") },
      h("a", { href: ctx.href("analytics", null, { lane: null }), aria: { current: laneId ? null : "true" } }, tn("s.register.all")),
      ctx.state.lanes.map((lane) =>
        h(
          "a",
          {
            href: ctx.href("analytics", null, { lane: lane.id }),
            aria: { current: laneId === lane.id ? "true" : null },
          },
          lane.name,
        ),
      ),
    ),
  );
}

function emptyState(total, type) {
  if (total && type === "you") {
    return h(
      "div.empty",
      null,
      h("b", null, tn("s.analytics.noDecisionsFromYouIn")),
      tn("s.analytics.confirmationsAnswersAndChoicesStay"),
    );
  }
  if (total) return h("div.empty", null, h("b", null, tn("s.analytics.nothingMatchesThisFilter")), tn("s.analytics.chooseBothOrAllTo"));
  return h(
    "div.empty",
    null,
    h("b", null, EMPTY_COPY.title),
    EMPTY_COPY.body,
    h("pre.an-ex", null, EMPTY_COPY.example),
  );
}

function bodyTop(ctx, summary, windowLabel) {
  return h("div", null, kpiRow(summary.kpis, windowLabel, summary.undated), groupSection(ctx, summary));
}

function chartBlock(ctx, chart, { type, laneId } = {}) {
  return h(
    "div",
    null,
    chartControls(ctx, chart.prefs),
    daySection(ctx, chart.byDay, chart.days, chart.day, chart.prefs, chart.todayIso),
    type === "commit" || type === "you" || laneId ? null : laneShareSection(ctx, chart),
    hourSection(ctx, chart),
  );
}

const SVG_NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const kid of kids) if (kid) el.append(kid);
  return el;
};

/**
 * Merged pull requests by lane for the chart's range: a donut of at most six
 * lanes plus Other, and a legend that names every slice with its count and
 * share (the legend is also the table view). Colors follow the lane, never the rank.
 */
function laneShareSection(ctx, chart) {
  const from = chart.days[0];
  const to = chart.days[chart.days.length - 1];
  // The merge chart's records and merge dates (collectPrRecords: mergedAt, else the pr_merged event, else a merged link's updated).
  const counts = new Map();
  for (const r of collectPrRecords(ctx.state)) {
    const day = r.mergedAt ? zonedParts(r.mergedAt, ctx.tz)?.day : null;
    if (!day || day < from || day > to) continue;
    const key = ctx.lane(r.lane) ? r.lane : "";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const { total, slices } = shareSlices(counts);
  const range = from && to ? `${fmtDay(parseDay(from))} – ${fmtDay(parseDay(to))}` : "";
  const head = h("h2", null, tn("an.share.title"), h("span", null, range));
  if (!total) return h("section.an-sec.an-share", { "aria-label": tn("an.share.title"), dataset: { share: "" } }, head, h("p.an-note", null, tn("an.share.empty")));
  const name = (s) => (s.other ? tn("an.share.other") : s.key ? ctx.lane(s.key)?.name || s.key : tn("an.share.noLane"));
  // No lane and Other are both neutral, in two distinct steps; lanes keep their own color.
  const color = (s) => (s.other ? "color-mix(in srgb,var(--ink) 28%,var(--panel))" : !s.key ? "color-mix(in srgb,var(--ink) 55%,var(--panel))" : safeColor(ctx.lane(s.key)?.color));
  const R = 52;
  const r = 34;
  const C = 60;
  let angle = -Math.PI / 2;
  const point = (rad, a) => `${(C + rad * Math.cos(a)).toFixed(3)} ${(C + rad * Math.sin(a)).toFixed(3)}`;
  const tip = (sl) => svgEl("title", {}, document.createTextNode(`${name(sl)}: ${sl.count} (${sl.pct}%)`));
  const arcs = slices.length === 1
    // One lane is the whole ring: a stroked circle, not an arc whose ends meet.
    ? [svgEl("circle", { cx: C, cy: C, r: (R + r) / 2, fill: "none", stroke: color(slices[0]), "stroke-width": R - r, class: "ring", "data-slice": slices[0].key || "none" }, tip(slices[0]))]
    : slices.map((sl) => {
        const sweep = (sl.count / total) * Math.PI * 2;
        // A thin surface gap between slices, never more than a third of a small slice.
        const gap = Math.min(0.025, sweep / 3);
        const a0 = angle + gap / 2;
        const a1 = angle + sweep - gap / 2;
        angle += sweep;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const d = `M ${point(R, a0)} A ${R} ${R} 0 ${large} 1 ${point(R, a1)} L ${point(r, a1)} A ${r} ${r} 0 ${large} 0 ${point(r, a0)} Z`;
        return svgEl("path", { d, fill: color(sl), "data-slice": sl.other ? "other" : sl.key || "none" }, tip(sl));
      });
  const donut = svgEl(
    "svg",
    { viewBox: "0 0 120 120", class: "an-donut", role: "img", "aria-label": `${tn("an.share.title")}: ${slices.map((sl) => `${name(sl)} ${sl.count} (${sl.pct}%)`).join(", ")}` },
    ...arcs,
    svgEl("text", { x: C, y: C - 2, "text-anchor": "middle", class: "an-donut-n" }, document.createTextNode(String(total))),
    svgEl("text", { x: C, y: C + 12, "text-anchor": "middle", class: "an-donut-l" }, document.createTextNode(tn("an.share.merged"))),
  );
  return h(
    "section.an-sec.an-share",
    { "aria-label": tn("an.share.title"), dataset: { share: "" } },
    head,
    h(
      "div.an-share-body",
      null,
      donut,
      h(
        "table.an-share-tbl",
        null,
        h("thead.sr-only", null, h("tr", null, h("th", { scope: "col" }, tn("an.share.lane")), h("th", { scope: "col" }, tn("an.share.merged")), h("th", { scope: "col" }, "%"))),
        h(
          "tbody",
          null,
          slices.map((s) =>
            h(
              "tr",
              { dataset: { slice: s.other ? "other" : s.key || "none" } },
              h("th", { scope: "row" }, h("i.sw", { style: { background: color(s) }, "aria-hidden": "true" }), name(s)),
              h("td.num", null, String(s.count)),
              h("td.num.sub", null, `${s.pct}%`),
            ),
          ),
        ),
      ),
    ),
  );
}

function bodyBottom(ctx, { summary, events, chart, maxHeat, ui, type }) {
  // A date-specific selection comes from the hour chart, whose window can reach before the sprint.
  const listed = listFor(ui.slot?.day ? chart.events : events, ui.slot);
  return h(
    "div",
    null,
    hotSection(ctx, summary, maxHeat, ui),
    listSection(ctx, listed, events, ui, type),
  );
}

function kpiRow(kpis, windowLabel, undated = 0) {
  const tiles = [
    [kpis.open, tn("kpi.open")],
    [kpis.merged, tn("kpi.merged")],
    [kpis.review, tn("kpi.review")],
    [kpis.commits, tn("kpi.commits")],
  ];
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-kpi" },
    h("h2", { id: "an-kpi" }, tn("s.analytics.thisSprint"), windowLabel === "this sprint" ? null : h("span", null, windowLabel)),
    h(
      "div.kpis.an-kpis",
      null,
      tiles.map(([n, label]) => h("div.kpi", null, h("b", null, String(n)), h("span", null, label))),
    ),
    kpis.yours ? h("p.an-note", null, tn("an.yoursKept", { list: tc("count.decision", kpis.yours) })) : null,
    undated
      ? h(
          "p.an-note",
          { id: "an-undated" },
          tc("count.undated", undated),
        )
      : null,
  );
}

const PROGRESS_SEGS = [
  ["done", "an.progress.done", "--green"],
  ["review", "an.progress.review", "--violet"],
  ["progress", "an.progress.doing", "--blue"],
  ["blocked", "an.progress.blocked", "--red"],
  ["todo", "an.progress.todo", "--ink"],
];
const segColor = (token) => (token === "--ink" ? "color-mix(in srgb, var(--ink) 35%, var(--panel))" : `var(${token})`);

/** Items of the sprint in view, narrowed to the selected lane. */
const scopedItems = (ctx, laneId) => (laneId ? ctx.sprintItems.filter((it) => it.lane === laneId) : ctx.sprintItems);

/** The sprint's item progress, the same count as the Overview. Shown even when there is no PR or commit activity. */
function sprintLine(ctx, laneId) {
  const progress = sprintProgress(scopedItems(ctx, laneId));
  const plan = planText(ctx, planProgress(ctx.state.items, ctx.sprint.id, { lane: laneId || undefined }));
  const planNote = plan ? h("p.an-note.plan-line", { dataset: { planLine: "" } }, plan) : null;
  if (!progress.total) return planNote;
  const vars = { pct: progress.pct, done: progress.done, total: progress.total };
  const lane = laneId ? ctx.lane(laneId) : null;
  const note = h("p.an-note", { dataset: { sprintProgress: "" } }, lane ? tn("an.progress.lineLane", { ...vars, lane: lane.name }) : tn("an.progress.line", vars));
  return planNote ? [note, planNote] : note;
}

/** " · Plan 12/40 · 8 moved · 10/32 (31%)" for a lane that had cards move out of the sprint. */
function planMeta(ctx, laneId) {
  const text = planLaneText(planProgress(ctx.state.items, ctx.sprint.id, { lane: laneId }));
  return text ? h("span.plan-lane", { dataset: { planLane: laneId } }, ` · ${text}`) : null;
}

/** Item progress per group: the same sprintProgress the Overview uses, plus linked work still open. */
function progressSection(ctx, laneId) {
  const rows = groupProgress(scopedItems(ctx, laneId), ctx.state.lanes);
  // A lane whose cards all moved to another sprint still reports its original plan.
  const moved = laneId ? new Set() : lanesWithMoves(ctx.state.items, ctx.sprint.id);
  for (const lane of ctx.state.lanes) {
    if (moved.has(lane.id) && !rows.some((r) => r.lane.id === lane.id)) rows.push({ lane, total: 0, done: 0, pct: 0, openIssues: 0, openPrs: 0 });
  }
  if (!rows.length) return null;
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-progress", dataset: { groupProgress: "" } },
    h("h2", { id: "an-progress" }, tn("an.progress.title")),
    h("p.an-note", null, tn("an.progress.note")),
    h(
      "div",
      null,
      rows.map((r) =>
        h(
          "div.an-row",
          { dataset: { lane: r.lane.id } },
          h("span.nm", null, r.lane.color ? laneDot(r.lane) : null, r.lane.name),
          h(
            "span.mix",
            { role: "img", "aria-label": tn("an.progress.row", { done: r.done, total: r.total, pct: r.pct }) },
            PROGRESS_SEGS.map(([key, , token]) => (r[key] ? h("i", { style: { width: `${(r[key] / r.total) * 100}%`, background: segColor(token) } }) : null)),
          ),
          h("span.meta", null, `${tn("an.progress.row", { done: r.done, total: r.total, pct: r.pct })} · ${tn(r.openIssues === 1 ? "an.progress.openIssue" : "an.progress.openIssues", { n: r.openIssues })} · ${tn(r.openPrs === 1 ? "an.progress.openPr" : "an.progress.openPrs", { n: r.openPrs })}`, planMeta(ctx, r.lane.id)),
        ),
      ),
    ),
    h("div.legend", { "aria-hidden": "true" }, PROGRESS_SEGS.map(([, label, token]) => h("span", null, h("i", { style: { background: segColor(token) } }), tn(label)))),
  );
}

function groupSection(ctx, summary) {
  const byId = new Map(summary.groups.map((g) => [g.id, g]));
  const rows = ctx.state.lanes.map((lane) => ({ lane, stats: byId.get(lane.id) || blankGroup(lane.id) }));
  for (const stats of summary.groups) {
    if (!ctx.lane(stats.id)) rows.push({ lane: { id: stats.id, name: stats.id || tn("s.model.other"), color: "" }, stats });
  }
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-groups" },
    h("h2", { id: "an-groups" }, tn("an.deliveries.title")),
    h("p.an-note", null, tn("an.deliveries.note")),
    h(
      "div",
      null,
      rows.map(({ lane, stats }) => groupRow(lane, stats)),
    ),
    h(
      "div.legend",
      { "aria-hidden": "true" },
      [
        [tn("s.model.merged"), "--green"],
        [tn("s.model.inReview"), "--violet"],
        [tn("s.app.open2"), "--blue"],
        [tn("s.model.other"), "--ink"],
      ].map(([label, token]) => h("span", null, h("i", { style: { background: token === "--ink" ? "color-mix(in srgb, var(--ink) 35%, var(--panel))" : `var(${token})` } }), label)),
    ),
  );
}

function blankGroup(id) {
  return { id, open: 0, merged: 0, review: 0, other: 0, prs: 0, commits: 0, yours: 0, total: 0 };
}

function groupRow(lane, stats) {
  const meta = `${tn("an.openMerged", { open: stats.open, merged: stats.merged })} · ${tc("count.commit", stats.commits)}${stats.yours ? ` · ${tc("count.decision", stats.yours)}` : ""}`;
  const segs = [
    [stats.merged, "var(--green)"],
    [stats.review, "var(--violet)"],
    [stats.open, "var(--blue)"],
    [stats.other, "color-mix(in srgb, var(--ink) 35%, var(--panel))"],
  ];
  return h(
    "div.an-row",
    null,
    h("span.nm", null, lane.color ? laneDot(lane) : null, lane.name),
    h(
      "span.mix",
      { "aria-hidden": "true" },
      stats.prs
        ? segs.map(([n, color]) => (n ? h("i", { style: { width: `${(n / stats.prs) * 100}%`, background: color } }) : null))
        : null,
    ),
    h("span.meta", null, meta),
  );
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
      xLabel: fmtDay(parseDay(info.day)),
      tipTitle: `${WEEKDAYS[info.weekday] || ""} ${fmtDay(parseDay(info.day))}${flags.length ? ` · ${flags.join(" · ")}` : ""}`.trim(),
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
    h("h2", { id: "an-days" }, tn("an.deliveries.day"), h("span", null, `${fmtDay(parseDay(days[0]))} – ${fmtDay(parseDay(days.at(-1)))}`)),
    cap,
    barChart({
      id: "day",
      slots,
      series: prefs.series,
      yTitle: tn("an.chart.yDay"),
      groupLabel: tn("s.analytics.eventsByDay"),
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
  if (series.pr) parts.push(tc("count.pr", cell.prs));
  if (series.commit) parts.push(tc("count.commit", cell.commits));
  // With only decisions visible a zero still gets its count, so the name never ends in a bare separator.
  if (series.you && (cell.yours || (!series.pr && !series.commit))) parts.push(tc("count.decision", cell.yours));
  return parts.join(" · ");
}

function dayCaption(info, series = ALL_SERIES) {
  const when = `${WEEKDAYS[info.weekday] || ""} ${fmtDay(parseDay(info.day))}`.replace(/\s+/g, " ").trim();
  const counts = seriesPhrase(info, series);
  return counts ? `${when} · ${counts}` : when;
}

function dayTable(infos, visible) {
  return h(
    visible ? "table.an-table" : "table.sr-only",
    null,
    h("caption", null, tn("s.analytics.eventsByDay")),
    h("thead", null, h("tr", null, [tn("s.analytics.day"), tn("s.analytics.pullRequests"), tn("s.analytics.commits"), tn("an.decisions")].map((name) => h("th", { scope: "col" }, name)))),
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
      tipTitle: avg ? `${hh(slot.hour)}:00 · ${tn("an.chart.avgOver", { n: elapsed.length })}` : `${hh(slot.hour)}:00 · ${fmtDay(parseDay(day))}`,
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
    "section.an-sec",
    { "aria-labelledby": "an-hours" },
    h("h2", { id: "an-hours" }, tn("an.deliveries.hour"), h("span", null, avg ? tn("an.chart.avgOver", { n: elapsed.length }) : fmtDay(parseDay(day)))),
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
            const opt = h("option", { value: d }, `${WEEKDAYS[weekdayOf(d)]} ${fmtDay(parseDay(d))}${d === todayIso ? ` · ${tn("an.chart.today")}` : ""}`);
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
      groupLabel: avg ? tn("s.analytics.averageEventsByHour") : tn("s.analytics.eventsByHourOn", { 0: day }),
      labelPx: 24,
      steps: [1, 2, 3, 4, 6, 12],
      onShow: (text) => (cap.textContent = text),
      onHide: () => (cap.textContent = fallback),
    }),
    h(
      prefs.table ? "table.an-table" : "table.sr-only",
      null,
      h("caption", null, avg ? tn("s.analytics.averageEventsByHour") : tn("s.analytics.eventsByHourOn", { 0: day })),
      h("thead", null, h("tr", null, [tn("s.analytics.hour"), tn("s.analytics.pullRequests"), tn("s.analytics.commits"), tn("an.decisions")].map((name) => h("th", { scope: "col" }, name)))),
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
    "section.an-sec",
    { "aria-labelledby": "an-heat" },
    h("h2", { id: "an-heat" }, tn("s.analytics.hotDaysAndHours")),
    h(
      "div.an-hot",
      null,
        h(
          "table.heat",
          null,
          h("caption", { class: "sr-only" }, tn("s.analytics.eventsByWeekdayAndHour")),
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
          WEEKDAYS.map((name, weekday) =>
            h(
              "tr",
              null,
              h("th", { scope: "row" }, name),
              summary.heat[weekday].map((cell, hour) =>
                h(
                  "td",
                  null,
                  h("button", {
                    type: "button",
                    "data-lv": String(heatLevel(cell.total, maxHeat)),
                    "aria-label": slotLabel(weekday, hour, cell),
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
          ? summary.top.map((row) => h("li", null, `${WEEKDAYS[row.weekday]} ${String(row.hour).padStart(2, "0")}:00 · ${tc("count.event", row.total)}`))
          : h("li", null, tn("s.analytics.noEventsInThisSprint")),
      ),
    ),
  );
}

function listFor(events, slot) {
  if (!slot) return events;
  return events.filter((ev) => ev.weekday === slot.weekday && ev.hour === slot.hour && (slot.day == null || ev.day === slot.day));
}

function listSection(ctx, listed, events, ui, type) {
  const slot = ui.slot;
  const capped = listed.slice(0, 40);
  const more = listed.length - capped.length;
  const heading = slot
    ? `${slot.day ? fmtDay(parseDay(slot.day)) : WEEKDAYS[slot.weekday]} ${String(slot.hour).padStart(2, "0")}:00`
    : tn("s.analytics.events");
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-list" },
    h(
      "h2",
      { id: "an-list" },
      heading,
      h("span", null, String(listed.length)),
      slot
        ? h(
            "button.an-clear",
            {
              type: "button",
              onclick: () => {
                ctx.ui.analytics.slot = null;
                ctx.redraw();
              },
            },
            tn("s.analytics.showAll"),
          )
        : null,
    ),
    capped.length
      ? h(
          "div.an-list",
          { role: "list" },
          capped.map((ev) => eventRow(ctx, ev)),
        )
      : h("p.an-note", null, type === "you" ? tn("s.analytics.noDecisionsInThisHour") : tn("s.analytics.noEventsInThisHour")),
    more > 0 ? h("p.an-note", null, tn("s.analytics.andMore", { 0: more })) : null,
  );
}

function eventRow(ctx, ev) {
  const lane = ctx.lane(ev.group);
  const kind = ev.type === "pr" ? "PR" : ev.type === "commit" ? tn("s.analytics.commit") : tn("s.lite.you");
  return h(
    "div.an-ev",
    { role: "listitem" },
    h("span.k", null, kind),
    h("span.g", null, lane?.name || ev.group || "—"),
    h("span.tt", null, ev.title),
    ev.state ? linkPill(ev.state) : null,
    relTimeEl(ev.at, ctx),
    ev.url ? h("a.ext", { href: ev.url, target: "_blank", rel: "noopener noreferrer", "aria-label": tn("s.analytics.open", { 0: ev.title }) }, tn("s.app.open2")) : null,
  );
}

/** The day the hour chart shows: the one picked, else today, else the window's last day. */
function selectedDay(ui, days, today) {
  if (ui.day && days.includes(ui.day)) return ui.day;
  if (days.includes(today)) return today;
  return days.filter((day) => day <= today).at(-1) || days.at(-1) || today;
}
