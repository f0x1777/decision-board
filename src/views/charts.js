// The template charts of Analytics. Each one has a tooltip on hover, tap and focus, a
// "See the numbers" table, one axis, and says when its data is missing or old.

import { h } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { fmtTick, niceTicks } from "../chartaxis.js";
import { dayRange, mergeDays, MIN_PRS, runsByMember, shiftDay } from "../anstats.js";
import { weekdayOf, zonedParts } from "../analytics.js";
import { dayAxis, dayText, legend, numbers, rove, tc, weekdayName } from "./anparts.js";
import { STATUS } from "./lanetable.js";
import { missing } from "./flow.js";

const num = (v) => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(v);
const show = (v, unit = "") => (v == null ? t("an.ch.gap") : `${num(v)}${unit}`);

/** A floating tooltip for every `[data-tip]` inside `el`. */
function tips(el) {
  const tip = h("div.db-tip", { hidden: true, "aria-hidden": "true" });
  const open = (e) => {
    const mark = e.target.closest?.("[data-tip]");
    if (!mark || !el.contains(mark)) return;
    tip.textContent = mark.dataset.tip;
    tip.hidden = false;
    const box = el.getBoundingClientRect();
    const at = mark.getBoundingClientRect();
    const left = Math.max(0, Math.min(box.width - tip.offsetWidth, at.left - box.left + at.width / 2 - tip.offsetWidth / 2));
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, at.top - box.top - tip.offsetHeight - 4)}px`;
  };
  const close = () => (tip.hidden = true);
  for (const type of ["pointerover", "pointermove", "focusin", "click"]) el.addEventListener(type, open);
  for (const type of ["pointerleave", "focusout"]) el.addEventListener(type, close);
  el.addEventListener("keydown", (e) => e.key === "Escape" && close());
  el.append(tip);
  return el;
}

/** One chart with its heading. `need` replaces the chart when there is nothing to draw. */
function card({ id, title, notes = [], need, body }) {
  return h(
    "section.an-sec.db-card",
    { "aria-labelledby": `ch-${id}`, dataset: { chart: id } },
    h("h2", { id: `ch-${id}` }, title),
    notes.filter(Boolean).map((note) => (typeof note === "string" ? h("p.an-note", null, note) : note)),
    need ? missing(need, id) : body,
  );
}

/** Says so when the newest record is older than yesterday. */
const stale = (last, today) => (last && last < shiftDay(today, -1) ? h("p.an-note.an-wider", { dataset: { stale: "" } }, t("an.ch.stale", { day: dayText(last) })) : null);

/**
 * Days across, one y axis. `kind` "line" draws a gap where a value is null;
 * "stack" piles the series. `values[i]` is {key: number|null} or null.
 */
function timeChart({ label, days, values, series, today, kind, unit = "" }) {
  const n = days.length;
  const at = (i, key) => values[i]?.[key] ?? null;
  const total = (i) => (kind === "stack" ? series.reduce((sum, s) => sum + (at(i, s.key) || 0), 0) : Math.max(0, ...series.map((s) => at(i, s.key) || 0)));
  const axis = niceTicks(Math.max(0, ...days.map((_, i) => total(i))));
  const pct = (v) => (v / axis.top) * 100;
  const cols = days.map((day, i) => {
    const text = `${dayText(day)}. ${series.map((s) => `${s.label}: ${show(at(i, s.key), unit)}`).join(". ")}`;
    return h(
      "span.db-hit",
      { role: "img", "aria-label": text, dataset: { day, tip: text } },
      kind === "stack"
        ? h("span.db-stack", { "aria-hidden": "true" }, series.map((s) => (at(i, s.key) ? h(`i.${s.cls}`, { style: { height: `${pct(at(i, s.key))}%` } }) : null)))
        : series.map((s) => (at(i, s.key) == null ? null : h(`i.db-dot.${s.cls}`, { "aria-hidden": "true", style: { bottom: `${pct(at(i, s.key))}%` } }))),
    );
  });
  rove(cols, n - 1);
  let lines = null;
  if (kind === "line") {
    lines = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    lines.setAttribute("class", "db-lines");
    lines.setAttribute("viewBox", `0 0 ${n * 10} 100`);
    lines.setAttribute("preserveAspectRatio", "none");
    lines.setAttribute("aria-hidden", "true");
    for (const s of series) {
      let d = "";
      let pen = false;
      days.forEach((_, i) => {
        const v = at(i, s.key);
        if (v != null) d += `${pen ? "L" : "M"}${i * 10 + 5} ${100 - pct(v)}`;
        pen = v != null;
      });
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      path.setAttribute("class", s.cls);
      lines.append(path);
    }
  }
  return tips(
    h(
      "div.an-chart.db-time",
      null,
      h(
        "div.an-plot",
        null,
        axis.ticks.map((v) => h("div.an-tick", { style: { bottom: `${pct(v)}%` }, dataset: { tick: String(v) } }, h("span", null, `${fmtTick(v)}${unit}`))),
        lines,
        h("div.db-hits", { role: "group", "aria-label": label }, cols),
      ),
      dayAxis(days, today),
    ),
  );
}

/** A line or stack card with its legend and table. */
function timeCard(open, { id, title, notes, need, days, values, series, today, kind, unit }) {
  return card({
    id,
    title,
    notes,
    need,
    body: need
      ? null
      : [
          timeChart({ label: title, days, values, series, today, kind, unit }),
          series.length > 1 ? legend(series.map((s) => [`.${s.cls}`, s.label])) : null,
          numbers(id, open, title, [t("an.chart.day"), ...series.map((s) => s.label)], days.map((day, i) => [dayText(day), ...series.map((s) => show(values[i]?.[s.key], unit))])),
        ],
  });
}

/** Total against done, and the open tasks by state, from the sprint's snapshots. */
export function progressCharts(flow, { todayIso, laneId, open }) {
  const points = flow.stored.points.filter((p) => p.date <= todayIso);
  const days = points.length ? dayRange(points[0].date, todayIso).slice(-30) : [];
  const byDate = new Map(points.map((p) => [p.date, p]));
  const notes = [laneId ? t("an.make.wholeSprint") : null, points.length && !flow.stored.scoped ? h("p.an-note.an-wider", null, t("an.pace.wider")) : null, stale(points.at(-1)?.date, todayIso)];
  const need = points.length ? "" : t("an.backlog.need");
  return [
    timeCard(open, {
      id: "total",
      title: t("an.ch.total"),
      notes,
      need,
      days,
      today: todayIso,
      kind: "line",
      values: days.map((d) => byDate.get(d) || null),
      series: [{ key: "total", cls: "st-todo", label: t("an.ch.totalSeries") }, { key: "done", cls: "st-done", label: t("an.progress.done") }],
    }),
    timeCard(open, {
      id: "states",
      title: t("an.ch.states"),
      notes: notes.map((note) => (note && typeof note !== "string" ? note.cloneNode(true) : note)),
      need,
      days,
      today: todayIso,
      kind: "stack",
      values: days.map((d) => byDate.get(d)?.byState || null),
      series: ["blocked", "review", "progress", "todo"].map((key) => {
        const [, label, cls] = STATUS.find(([k]) => k === key);
        return { key, cls: `st-${cls}`, label: t(label) };
      }),
    }),
  ];
}

/** When pull requests merge, and how long they took. */
export function mergeCharts(records, { todayIso, tz, open }) {
  const days = dayRange(shiftDay(todayIso, -13), todayIso);
  const rows = mergeDays(records, days, (iso) => zonedParts(iso, tz));
  const last = records.reduce((max, r) => {
    const day = r.mergedAt ? zonedParts(r.mergedAt, tz)?.day : null;
    return day && day > max ? day : max;
  }, "");
  const need = rows.some((r) => r.n) ? "" : t("an.merged.need");
  const hours = (id, title, key, field) => {
    const has = rows.some((r) => r[key] != null);
    return timeCard(open, {
      id,
      title,
      notes: [t("an.ch.median", { n: MIN_PRS }), stale(last, todayIso)],
      need: has ? "" : t("an.ch.needTimes", { field: `\`${field}\``, n: MIN_PRS }),
      days,
      today: todayIso,
      kind: "line",
      unit: " h",
      values: rows,
      series: [{ key, cls: key === "queue" ? "st-review" : "st-doing", label: t(`an.ch.${key}Series`) }],
    });
  };
  return {
    heat: heatCard(rows.slice(-7), { need, last, todayIso, tz, open }),
    toMerge: hours("cycle", t("an.ch.cycle"), "open", "openedAt"),
    inQueue: hours("queue", t("an.ch.queue"), "queue", "queueEnteredAt"),
  };
}

function heatCard(rows, { need, last, todayIso, tz, open }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.hours));
  const name = (day) => `${weekdayName(weekdayOf(day))} ${Number(day.slice(8))}`;
  const cells = [];
  const grid = rows.map((r) =>
    h(
      "div.db-heatrow",
      null,
      h("span.db-heatday", { "aria-hidden": "true" }, name(r.day)),
      r.hours.map((v, hour) => {
        const text = `${dayText(r.day)}, ${hour}:00. ${tc("an.merged.point", v)}`;
        const cell = h("span.db-cell", { role: "img", "aria-label": text, dataset: { tip: text, n: String(v) }, style: v ? { "--heat": `${Math.round(25 + (75 * v) / max)}%` } : {} });
        cells.push(cell);
        return cell;
      }),
    ),
  );
  rove(cells, cells.length - 24);
  // Up and down move by a whole day.
  cells.forEach((cell, i) =>
    cell.addEventListener("keydown", (e) => {
      const to = cells[i + ({ ArrowUp: -24, ArrowDown: 24 }[e.key] || 0)];
      if (!to || to === cell) return;
      e.preventDefault();
      cell.tabIndex = -1;
      to.tabIndex = 0;
      to.focus();
    }),
  );
  return card({
    id: "heat",
    title: t("an.ch.heat"),
    notes: [t("an.ch.heatNote", { tz }), stale(last, todayIso)],
    need,
    body: [
      tips(h("div.db-heat", { role: "group", "aria-label": t("an.ch.heat") }, grid, h("div.db-heatrow.db-hours", { "aria-hidden": "true" }, h("span.db-heatday"), [0, 6, 12, 18].map((v) => h("span", null, `${v} h`))))),
      numbers("heat", open, t("an.ch.heat"), [t("an.chart.day"), ...[0, 6, 12, 18].map((v) => t("an.ch.span", { a: v, b: v + 6 }))], rows.map((r) => [name(r.day), ...[0, 6, 12, 18].map((v) => r.hours.slice(v, v + 6).reduce((a, b) => a + b, 0))])),
    ],
  });
}

/** Open issues at the end of each day, only as published: nothing is reconstructed. */
export function issuesChart(state, { todayIso, open }) {
  const rows = (Array.isArray(state.issueDays) ? state.issueDays : []).filter((d) => d && d.date <= todayIso && Number.isFinite(d.open)).sort((a, b) => a.date.localeCompare(b.date));
  const days = rows.length ? dayRange(rows[0].date, todayIso).slice(-30) : [];
  const byDate = new Map(rows.map((r) => [r.date, r]));
  return timeCard(open, {
    id: "issues-open",
    title: t("an.ch.issues"),
    notes: [stale(rows.at(-1)?.date, todayIso)],
    need: rows.length ? "" : t("an.ch.needIssues"),
    days,
    today: todayIso,
    kind: "line",
    values: days.map((d) => byDate.get(d) || null),
    series: [{ key: "open", cls: "st-doing", label: t("an.ch.issuesSeries") }],
  });
}

/** Runs per roster member over the last 7 days. */
export function runsChart(state, { todayIso, open }) {
  const usage = Array.isArray(state.usage) ? state.usage : [];
  const from = shiftDay(todayIso, -6);
  const all = runsByMember(usage, from, todayIso);
  const names = new Map((state.roster || []).map((m) => [m.id, m.name]));
  const rows = all.slice(0, 7).map((r) => ({ name: names.get(r.member) || r.member, runs: r.runs }));
  if (all.length > 7) rows.push({ name: t("an.ch.others"), runs: all.slice(7).reduce((n, r) => n + r.runs, 0) });
  const total = rows.reduce((n, r) => n + r.runs, 0);
  const max = Math.max(1, ...rows.map((r) => r.runs));
  const last = usage.reduce((m, u) => (u.date > m && u.date <= todayIso ? u.date : m), "");
  return card({
    id: "runs",
    title: t("an.ch.runs"),
    notes: [t("an.ch.runsRange", { from: dayText(from), to: dayText(todayIso) }), stale(last, todayIso)],
    need: rows.length ? "" : t("an.ch.needRuns"),
    body: rows.length
      ? [
          tips(
            h(
              "div.db-hbars",
              null,
              h(
                "ul",
                null,
                rows.map((r) =>
                  h(
                    "li",
                    { tabIndex: 0, dataset: { tip: `${r.name}: ${tc("an.ch.run", r.runs)} (${Math.round((r.runs / total) * 100)}%)` } },
                    h("span.nm", null, r.name),
                    h("span.db-hbar", { "aria-hidden": "true" }, h("i.st-doing", { style: { width: `${(r.runs / max) * 100}%` } })),
                    h("b", null, num(r.runs)),
                  ),
                ),
              ),
            ),
          ),
          numbers("runs", open, t("an.ch.runs"), [t("an.ch.model"), t("an.ch.runsCol")], rows.map((r) => [r.name, r.runs])),
        ]
      : null,
  });
}
