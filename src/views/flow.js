import { h } from "../h.js";
import { WEEKDAYS, weekdayOf, zonedParts } from "../analytics.js";
import { computeFlow, fmtHours, fmtMinutes } from "../flow.js";
import { fmtDay, isoDay, parseDay, safeColor, sprintProgress } from "../model.js";
import { laneDot, relTimeEl } from "./common.js";
import { fmtAxisDay, labelPlan } from "../chartaxis.js";
import { getLocale, t, tc } from "../i18n.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

/** Says which field is missing. Shown instead of a chart or number. */
function missing(text, id) {
  return h("p.an-note.fl-missing", { dataset: { missing: id } }, t("s.flow.nothingToShowYetNeeds", { 0: text }));
}

/** Merged per day, with the 7-day average as a dot over each column and a dated x axis. */
function mergedSection(flow, todayIso) {
  const { days, total, missing: miss } = flow.merged;
  const max = Math.max(1, ...days.map((d) => Math.max(d.merged, d.avg7)));
  const locale = getLocale();
  const cap = h("p.an-cap", null, miss ? "" : tc("count.mergedSprint", total));
  const todayIdx = days.findIndex((d) => d.day === todayIso);
  const tip = h("div.an-tip.fl-tip", { hidden: true, "aria-hidden": "true" });
  const n = days.length;
  const tipText = (d) => `${WEEKDAYS[weekdayOf(d.day)]} ${fmtAxisDay(d.day, locale)} · ${tc("count.mergedPr", d.merged)} · ${t("s.flow.7DayAverage")} ${d.avg7}`;
  const show = (i) => {
    const d = days[i];
    tip.replaceChildren(h("b", null, String(d.merged)), h("span.when", null, `${WEEKDAYS[weekdayOf(d.day)]} ${fmtAxisDay(d.day, locale)}${d.day === todayIso ? ` · ${t("flow.today")}` : d.day > todayIso ? ` · ${t("flow.noData")}` : ""}`), h("span.row", null, h("i.fl-key"), h("span", null, t("s.flow.7DayAverage")), h("b", null, String(d.avg7))));
    const left = ((i + 0.5) / n) * 100;
    tip.style.left = `${left}%`;
    tip.style.bottom = `calc(${Math.min(100, (Math.max(d.merged, d.avg7) / max) * 100)}% + 8px)`;
    tip.dataset.edge = left < 18 ? "start" : left > 82 ? "end" : "";
    tip.hidden = false;
  };
  const hide = () => {
    tip.hidden = true;
  };
  const cols = days.map((d, i) => {
    const label = tipText(d);
    const future = d.day > todayIso;
    const cls = [d.day === todayIso ? "today" : "", future ? "future" : ""].filter(Boolean).join(".");
    return h(
      `span.an-col.fl-col${cls ? "." + cls : ""}`,
      { role: "img", tabindex: "0", "aria-label": label, title: label, dataset: { day: d.day }, onfocus: () => show(i), onblur: hide, onpointerenter: () => show(i), onpointerleave: hide },
      h("span.an-bar", { style: { height: `${(d.merged / max) * 100}%` }, "aria-hidden": "true" }, d.merged ? h("i.pr", { style: { flex: "1" } }) : null),
      h("i.fl-avg", { style: { bottom: `${(d.avg7 / max) * 100}%` }, "aria-hidden": "true" }),
    );
  });
  const labels = days.map((d, i) => h(`span${i === todayIdx ? ".today" : ""}${d.day > todayIso ? ".future" : ""}`, { dataset: { day: d.day } }, fmtAxisDay(d.day, locale)));
  const xs = h("div.an-x.fl-x", { "aria-hidden": "true" }, labels);
  const fit = () => {
    const plan = labelPlan(n, xs.clientWidth, { must: [todayIdx] });
    labels.forEach((el, i) => {
      el.style.visibility = plan[i] ? "" : "hidden";
    });
  };
  if (!miss) {
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => {
        if (!xs.isConnected) return ro.disconnect();
        fit();
      });
      ro.observe(xs);
    } else requestAnimationFrame(fit);
  }
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-merged", dataset: { flow: "merged" } },
    h("h2", { id: "fl-merged" }, t("s.flow.mergedPerDay")),
    miss
      ? missing(miss, "merged")
      : h(
          "div",
          null,
          cap,
          h("div.fl-chart", null, h("div.fl-plot", null, h("div.an-bars.fl-bars", { role: "group", "aria-label": t("s.flow.pullRequestsMergedPerDay") }, cols), tip), xs),
          h("div.legend", { "aria-hidden": "true" }, h("span", null, h("i", { style: { background: "var(--signal)" } }), t("s.model.merged")), h("span", null, h("i.fl-key", null), t("s.flow.7DayAverage")), todayIdx >= 0 ? h("span", null, h("i.today-key"), t("s.register.today")) : null),
          h(
            "table.sr-only",
            null,
            h("caption", null, t("s.flow.pullRequestsMergedPerDay")),
            h("thead", null, h("tr", null, [t("s.analytics.day"), t("s.model.merged"), t("s.flow.7DayAverage")].map((nm) => h("th", { scope: "col" }, nm)))),
            h("tbody", null, days.map((d) => h("tr", null, h("th", { scope: "row" }, d.day), h("td", null, String(d.merged)), h("td", null, String(d.avg7))))),
          ),
        ),
  );
}

function statTile(id, label, stat, fmt, extra) {
  return h(
    "div.kpi.fl-stat",
    { dataset: { stat: id } },
    stat.missing
      ? h("span.fl-need", null, t("s.flow.needs", { 0: stat.missing }))
      : h("b", null, fmt(stat.median), h("small", null, t("s.flow.medianP90", { 0: fmt(stat.p90) }))),
    h("span", null, stat.missing ? label : `${label} · ${tc("count.pr", stat.n)}${extra ? ` · ${extra}` : ""}`),
  );
}

function timesSection(flow) {
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-times", dataset: { flow: "times" } },
    h("h2", { id: "fl-times" }, t("s.flow.cycleQueueAndCiTime")),
    h(
      "div.kpis.fl-stats",
      null,
      statTile("cycle", t("s.flow.cycleTimeOpenToMerge"), flow.cycle, fmtHours),
      statTile("queue", t("s.flow.queueTime"), flow.queue, fmtHours),
      statTile("ci", t("s.flow.ciTimePerPullRequest"), flow.ci, fmtMinutes, t("flow.total", { time: fmtMinutes(flow.ci.total) })),
    ),
  );
}

function laneSection(ctx, flow) {
  const rows = flow.throughput.lanes;
  const max = Math.max(1, ...rows.map((r) => r.merged));
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-lanes", dataset: { flow: "lanes" } },
    h("h2", { id: "fl-lanes" }, t("s.flow.throughputByLane"), h("span", null, t("s.flow.mergedInThisSprint"))),
    rows.length
      ? h(
          "div",
          null,
          rows.map((r) => {
            const lane = ctx.lane(r.lane);
            return h(
              "div.an-row",
              null,
              h("span.nm", null, lane?.color ? laneDot(lane) : null, lane?.name || r.lane || t("s.flow.noLane")),
              h("span.mix", { "aria-hidden": "true" }, h("i", { style: { width: `${(r.merged / max) * 100}%`, background: "var(--green)" } })),
              h("span.meta", null, `${t("flow.nMerged", { n: r.merged })}${r.cycleMedian != null ? t("s.flow.medianCycle", { 0: fmtHours(r.cycleMedian) }) : ""}`),
            );
          }),
        )
      : missing(flow.throughput.missing, "lanes"),
  );
}

function funnelSection(flow) {
  const { rows, total, missing: miss } = flow.funnel;
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-funnel", dataset: { flow: "funnel" } },
    h("h2", { id: "fl-funnel" }, t("s.flow.stageFunnel"), total ? h("span", null, tc("count.pr", total)) : null),
    miss
      ? missing(miss, "funnel")
      : h(
          "div",
          null,
          h("div.fn", { "aria-hidden": "true" }, rows.map((r) => (r.count ? h("i", { style: { flex: String(r.count), background: safeColor(r.color) } }) : null))),
          h(
            "ul.fn-list",
            null,
            rows.map((r) => h("li", { dataset: { stage: r.id } }, h("i.stg-dot", { style: { background: safeColor(r.color) }, "aria-hidden": "true" }), h("span", null, r.label), h("b", null, String(r.count)))),
          ),
        ),
  );
}

/** Done vs total over time, from `snapshots`. Drawn as two lines in SVG. */
function burnupSection(ctx, flow) {
  const { points, max, missing: miss } = flow.burnup;
  let chart = null;
  if (!miss) {
    const W = 600;
    const H = 160;
    const pad = 8;
    const x = (i) => pad + points[i].t * (W - pad * 2);
    const y = (v) => H - pad - (v / max) * (H - pad * 2);
    const line = (key) => points.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
    const last = points[points.length - 1];
    chart = svg(
      "svg",
      { class: "fl-burn", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": t("s.flow.burnUpOfDoneOn", { 0: last.done, 1: last.total, 2: last.date }), preserveAspectRatio: "none" },
      svg("line", { class: "ax", x1: pad, y1: H - pad, x2: W - pad, y2: H - pad }),
      svg("polyline", { class: "total", points: line("total"), fill: "none" }),
      svg("polyline", { class: "done", points: line("done"), fill: "none" }),
      ...points.map((p, i) => svg("circle", { class: "done-dot", cx: x(i).toFixed(1), cy: y(p.done).toFixed(1), r: 2.5 })),
    );
  }
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-burn", dataset: { flow: "burnup" } },
    h("h2", { id: "fl-burn" }, t("s.flow.burnUp"), points.length ? h("span", null, `${fmtDay(parseDay(points[0].date))} – ${fmtDay(parseDay(points[points.length - 1].date))}`) : null),
    miss
      ? missing(miss, "burnup")
      : h(
          "div",
          null,
          (() => {
            const last = points[points.length - 1];
            return last.live
              ? h("p.an-cap", null, t("s.flow.ofDoneNowLiveCount", { 0: last.done, 1: last.total, 2: fmtDay(parseDay(last.date)) }))
              : h("p.an-cap", null, t("s.flow.ofDoneOnSnapshot", { 0: last.done, 1: last.total, 2: fmtDay(parseDay(last.date)) }), relTimeEl(last.at || last.date, ctx), ".");
          })(),
          h("div.fl-burn-w", null, chart),
          h("div.legend", { "aria-hidden": "true" }, h("span", null, h("i.fl-total-key")), h("span", null, t("s.flow.totalScope"))),
          h("div.legend", { "aria-hidden": "true" }, h("span", null, h("i", { style: { background: "var(--green)" } }), t("s.model.done"))),
          h(
            "table.sr-only",
            null,
            h("caption", null, t("s.flow.burnUpByDay")),
            h("thead", null, h("tr", null, [t("s.flow.date"), t("s.model.done"), t("s.flow.total")].map((n) => h("th", { scope: "col" }, n)))),
            h("tbody", null, points.map((p) => h("tr", null, h("th", { scope: "row" }, p.date), h("td", null, String(p.done)), h("td", null, String(p.total))))),
          ),
        ),
  );
}

/** Flow sections for Analytics. `range` is {start, end} in YYYY-MM-DD. */
export function flowSections(ctx, { start, end, laneId }) {
  const progress = sprintProgress(ctx.sprintItems);
  const live = progress.total ? { date: isoDay(ctx.today), total: progress.total, done: progress.done } : null;
  const flow = computeFlow(ctx.state, { start, end, tz: ctx.tz, lane: laneId, live });
  return h("div.fl", { dataset: { flowRoot: "" } }, burnupSection(ctx, flow), mergedSection(flow, zonedParts(ctx.now, ctx.tz)?.day || isoDay(ctx.today)), timesSection(flow), laneSection(ctx, flow), funnelSection(flow));
}
