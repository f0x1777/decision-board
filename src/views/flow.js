// The Analytics sections built on computeFlow: burn-up and forecast, backlog change,
// merged per day, cycle/queue/CI time and the stage funnel.

import { h } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { fmtHours, fmtMinutes, stageOf } from "../flow.js";
import { isoDay, safeColor } from "../model.js";
import { weekdayOf, zonedParts } from "../analytics.js";
import { fmtTick, niceTicks } from "../chartaxis.js";
import { backlogSteps, forecast, recentWindow, shiftDay } from "../anstats.js";
import { dayAxis, dayText, disclose, legend, moreList, numbers, placeTip, prItem, rove, stale, tc, tipRow, weekdayName } from "./anparts.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

/** Text with `field` names set as code. */
const code = (text) => text.split("`").map((part, i) => (i % 2 ? h("code", null, part) : part));

/** Says there is no data for a chart, in plain words, and which published field would fill it. */
export function missing(text, id) {
  return h("div.fl-missing", { dataset: { missing: id } }, h("p.an-note", null, t("fx.noData")), h("p.an-note.fx-field", null, code(t("an.flow.needs", { what: text }))));
}

const rate = (v) => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }).format(v);

function ticks(axis, place) {
  return axis.ticks.map((v) => h("div.an-tick", { style: { bottom: `${place(v)}%` }, dataset: { tick: String(v) } }, h("span", null, fmtTick(v))));
}

/** Seven or fewer columns with their values printed. Each column is read out in full; arrows move between them. */
function dayBars(label, rows, series, max, todayIso, line) {
  const pct = (v) => (Math.max(0, v) / max) * 100;
  const cols = rows.map((row) => {
    const text = series.map((s) => t("an.day.value", { day: dayText(row.date), name: s.label, n: row[s.key] })).join(". ") + (row.note ? `. ${row.note}` : "");
    return h(
      "div.db-col",
      { role: "img", "aria-label": text, title: text, dataset: { day: row.date } },
      h("div.db-plot", { "aria-hidden": "true" }, series.map((s) => h(`i.${s.cls}`, { style: { height: `${pct(row[s.key])}%` } }, h("span", null, String(row[s.key]))))),
      h("span.db-x", { "aria-hidden": "true" }, row.date === todayIso ? t("an.chart.today") : String(Number(row.date.slice(8)))),
    );
  });
  rove(cols, cols.length - 1);
  return h(
    "div.db",
    { role: "group", "aria-label": label },
    line ? h("div.db-line", { dataset: { needed: "" }, style: { "--at": String(Math.min(1, line.value / max)) } }, h("span", null, line.label)) : null,
    cols,
  );
}

/** "Will we make it?": tasks done per day against the pace needed. */
export function paceSection(flow, { start, end, todayIso, progress, laneId, open }) {
  const stored = flow.stored;
  const outlook = progress.total && todayIso >= start ? forecast({ total: progress.total, done: progress.done, today: todayIso, end, points: stored.points }) : null;
  const rows = backlogSteps(stored.points)
    .filter((s) => s.date <= todayIso && s.date > shiftDay(todayIso, -7))
    .map((s) => ({ date: s.date, done: Math.max(0, s.done), note: s.days > 1 ? t("an.day.since", { day: dayText(s.since) }) : "" }));
  const needed = outlook && (outlook.state === "ontrack" || outlook.state === "behind") && outlook.needed != null ? outlook.needed : null;
  const state = outlook?.state || "unknown";
  const facts = [
    needed != null ? t("an.pace.needed", { n: rate(needed) }) : "",
    outlook?.pace != null && needed != null ? tc("an.pace.recent", outlook.recent.days, { pace: rate(outlook.pace) }) : "",
    needed != null && outlook.pace != null ? t("an.pace.holds") : "",
  ].filter(Boolean);
  const old = stale(stored.points.filter((p) => p.date <= todayIso).at(-1)?.date, todayIso);
  const title = state === "unknown" ? t("an.pace.unknown") : t(`an.pace.${state}`, { left: outlook.left, short: outlook.short });
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-pace", dataset: { flow: "pace" } },
    h("h2", { id: "an-pace", dataset: { verdict: state } }, title),
    facts.length ? h("p.an-note", null, facts.join(" ")) : null,
    old,
    laneId ? h("p.an-note", { dataset: { wholeSprint: "" } }, t("an.make.wholeSprint")) : null,
    rows.length && !stored.scoped ? h("p.an-note.an-wider", { dataset: { widerScope: "" } }, t("an.pace.wider")) : null,
    rows.length
      ? [
          dayBars(t("an.pace.chart"), rows, [{ key: "done", cls: "st-done", label: t("an.pace.done") }], Math.max(1, needed || 0, ...rows.map((r) => r.done)), todayIso, needed == null ? null : { value: needed, label: t("an.pace.line", { n: rate(needed) }) }),
          numbers("pace", open, t("an.pace.chart"), [t("an.chart.day"), t("an.pace.done")], rows.map((r) => [dayText(r.date), r.done])),
        ]
      : missing(t("an.backlog.need"), "pace"),
  );
}

/** "Is the backlog growing?": issues opened against closed per day, only when the board carries them. */
export function intakeSection(state, flow, { todayIso, laneId, open: opened_, openIssues = null }) {
  const known = (Array.isArray(state.issueDays) ? state.issueDays : [])
    .filter((d) => d && d.date <= todayIso && Number.isFinite(d.opened) && Number.isFinite(d.closed))
    .sort((a, b) => a.date.localeCompare(b.date));
  const rows = known.filter((d) => d.date > shiftDay(todayIso, -7));
  const old = stale((known.length ? known : flow.stored.points.filter((p) => p.date <= todayIso)).at(-1)?.date, todayIso);
  const section = (title, verdict, ...body) =>
    h("section.an-sec", { "aria-labelledby": "an-backlog", dataset: { flow: "backlog" } }, h("h2", { id: "an-backlog", dataset: { backlog: verdict } }, title), ...body, openIssues);
  if (!rows.length) {
    // No tracker data: say what the sprint's own tasks did, and name the missing field. Nothing is invented.
    const w = recentWindow(flow.stored.points);
    const verdict = !w ? "unknown" : w.open > 0 ? "grew" : w.open < 0 ? "shrank" : "flat";
    return section(
      t("an.intake.title"),
      verdict,
      w ? h("p.an-note", null, t(`an.backlog.${verdict}`, { n: Math.abs(w.open), from: dayText(w.from), to: dayText(w.to) }), " ", t(w.removed ? "an.backlog.sumRemoved" : "an.backlog.sum", { added: w.added, done: w.done, removed: w.removed })) : null,
      w && !flow.stored.scoped ? h("p.an-note.an-wider", null, t("an.pace.wider")) : null,
      laneId ? h("p.an-note", null, t("an.make.wholeSprint")) : null,
      old,
      known.length ? null : missing(t("an.intake.need"), "issues"),
    );
  }
  const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
  const opened = sum("opened");
  const closed = sum("closed");
  const verdict = opened > closed ? "grew" : opened < closed ? "shrank" : "flat";
  const open = rows[rows.length - 1].open;
  return section(
    t(`an.intake.${verdict}`),
    verdict,
    h(
      "p.an-note",
      null,
      h("i.sw.st-doing", { "aria-hidden": "true" }),
      t("an.intake.opened", { n: opened }),
      " ",
      h("i.sw.st-done", { "aria-hidden": "true" }),
      tc("an.intake.closed", rows.length, { closed }),
      Number.isFinite(open) ? ` ${t("an.intake.open", { n: new Intl.NumberFormat(getLocale()).format(open) })}` : "",
    ),
    old,
    laneId ? h("p.an-note", null, t("an.intake.allGroups")) : null,
    dayBars(t("an.intake.chart"), rows, [{ key: "opened", cls: "st-doing", label: t("an.backlog.added") }, { key: "closed", cls: "st-done", label: t("an.backlog.done") }], Math.max(1, ...rows.map((r) => Math.max(r.opened, r.closed))), todayIso),
    numbers("intake", opened_, t("an.intake.chart"), [t("an.chart.day"), t("an.backlog.added"), t("an.backlog.done")], rows.map((r) => [dayText(r.date), r.opened, r.closed])),
  );
}

/** Pull requests merged inside the days the chart covers, newest first. */
function mergedRecords(flow, todayIso, tz) {
  const days = new Set(flow.merged.days.map((d) => d.day));
  return flow.records
    .map((r) => ({ ...r, day: r.mergedAt ? zonedParts(r.mergedAt, tz)?.day : null }))
    .filter((r) => r.day && days.has(r.day))
    .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
}

/** Merged per day, with the 7-day average as a dot over each column and a dated x axis. */
export function mergedSection(flow, todayIso, tableMerged, open, tz) {
  const { days, total, missing: miss } = flow.merged;
  const axis = niceTicks(Math.max(0, ...days.map((d) => Math.max(d.merged, d.avg7))));
  const tip = h("div.an-tip.fl-tip", { hidden: true, "aria-hidden": "true" });
  const n = days.length;
  const when = (d) => `${weekdayName(weekdayOf(d.day))} ${dayText(d.day)}`;
  const cols = days.map((d, i) => {
    const label = `${when(d)} · ${tc("an.merged.point", d.merged)} · ${t("an.merged.avg", { n: rate(d.avg7) })}`;
    const future = d.day > todayIso;
    const cls = [d.day === todayIso ? "today" : "", future ? "future" : ""].filter(Boolean).join(".");
    const show = () =>
      placeTip(tip, i, n, (Math.max(d.merged, d.avg7) / axis.top) * 100, h("b", null, String(d.merged)), h("span.when", null, `${when(d)}${d.day === todayIso ? ` · ${t("an.chart.today")}` : future ? ` · ${t("an.chart.upcoming")}` : ""}`), tipRow(".fl-key", t("an.merged.avgName"), rate(d.avg7)));
    const hide = () => (tip.hidden = true);
    return h(
      `span.an-col.fl-col${cls ? "." + cls : ""}`,
      { role: "img", "aria-label": label, dataset: { day: d.day }, onfocus: show, onblur: hide, onpointerenter: show, onpointerleave: hide },
      h("span.an-bar", { style: { height: `${(d.merged / axis.top) * 100}%` }, "aria-hidden": "true" }, d.merged ? h("i.pr", { style: { flex: "1" } }) : null),
      h("i.fl-avg", { style: { bottom: `${(d.avg7 / axis.top) * 100}%`, visibility: future ? "hidden" : null }, "aria-hidden": "true" }),
    );
  });
  const todayIdx = days.findIndex((d) => d.day === todayIso);
  rove(cols, Math.max(0, todayIdx));
  const undated = tableMerged - total;
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-merged", dataset: { flow: "merged" } },
    h("h2", { id: "fl-merged" }, t("an.merged.title")),
    miss
      ? missing(t("an.merged.need"), "merged")
      : h(
          "div",
          null,
          h("p.an-cap", null, tc("an.merged.cap", total)),
          total ? disclose("merged", t("fx.whichPrs"), open, moreList(mergedRecords(flow, todayIso, tz), (r) => prItem(r, dayText(r.day)))) : null,
          undated > 0 ? h("p.an-note", null, tc("an.merged.undated", undated)) : null,
          h(
            "div.an-chart",
            null,
            h("div.an-plot", null, ticks(axis, (v) => (v / axis.top) * 100), h("div.an-bars.fl-bars", { role: "group", "aria-label": t("an.merged.title") }, cols), tip),
            dayAxis(days.map((d) => d.day), todayIso, ".fl-x"),
          ),
          legend([[".k-merged", t("an.merged.name")], [".fl-key", t("an.merged.avgName")]]),
          numbers("merged", open, t("an.merged.title"), [t("an.chart.day"), t("an.merged.name"), t("an.merged.avgName")], days.filter((d) => d.day <= todayIso).map((d) => [dayText(d.day), d.merged, rate(d.avg7)])),
        ),
  );
}

export function statTile(id, label, stat, fmt, need, extra) {
  return h(
    "div.kpi.fl-stat",
    { dataset: { stat: id } },
    stat.missing ? h("span.fl-need", null, code(t("an.flow.needsShort", { what: need }))) : h("b", null, fmt(stat.median), h("small", null, ` ${t("an.times.p90", { v: fmt(stat.p90) })}`)),
    h("span", null, stat.missing ? label : `${label} · ${tc("an.times.prs", stat.n)}${extra ? ` · ${extra}` : ""}`),
  );
}

/** "How long does a pull request take?": each median sits on its own chart over days. */
export function timesSection(flow, { toMerge, inQueue }) {
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-times", dataset: { flow: "times" } },
    h("h2", { id: "fl-times" }, t("fx.times.title")),
    h("p.an-note", null, t("fx.times.lead")),
    h(
      "div.an-two",
      null,
      h("div", null, statTile("cycle", t("an.times.cycle"), flow.cycle, fmtHours, "`openedAt` + `mergedAt`"), toMerge),
      h("div", null, statTile("queue", t("an.times.queue"), flow.queue, fmtHours, "`queueEnteredAt` + `mergedAt`"), inQueue),
    ),
    statTile("ci", t("an.times.ci"), flow.ci, fmtMinutes, "`ciMinutes`", t("an.times.total", { v: fmtMinutes(flow.ci.total) })),
  );
}

/** "Where is each pull request now?": each stage opens its own list. */
export function funnelSection(flow, defaultStages, open) {
  const { rows, total, missing: miss } = flow.funnel;
  const label = (r) => (defaultStages && r.id ? t(`an.stage.${r.id}`) : r.label);
  const line = (r) => [h("i.stg-dot", { style: { background: safeColor(r.color) }, "aria-hidden": "true" }), h("span", null, label(r)), h("b", null, String(r.count))];
  return h(
    "section.an-sec",
    { "aria-labelledby": "fl-funnel", dataset: { flow: "funnel" } },
    h("h2", { id: "fl-funnel" }, t("an.funnel.title"), total ? h("span", null, tc("an.times.prs", total)) : null),
    h("p.an-note", null, t("fx.funnel.lead")),
    miss
      ? missing(t("an.funnel.need"), "funnel")
      : h(
          "div",
          null,
          h("div.fn", { "aria-hidden": "true" }, rows.map((r) => (r.count ? h("i", { style: { flex: String(r.count), background: safeColor(r.color) } }) : null))),
          h(
            "ul.fn-list",
            null,
            rows.map((r) =>
              h(
                "li",
                { dataset: { stage: r.id } },
                r.count ? disclose(`stage-${r.id}`, line(r), open, moreList(flow.records.filter((rec) => stageOf(rec, flow.stages) === r.id), (rec) => prItem(rec))) : h("div.fn-none", null, line(r)),
              ),
            ),
          ),
        ),
  );
}

/** Today in the sprint's own terms. */
export const todayOf = (ctx, parts) => parts?.day || isoDay(ctx.today);
