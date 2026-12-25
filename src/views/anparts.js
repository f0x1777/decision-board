// Small pieces the Analytics sections share: localized text, the day-column chart helpers, the group table.

import { h } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { WEEKDAYS } from "../analytics.js";
import { fmtDay, parseDay } from "../model.js";
import { shiftDay } from "../anstats.js";
import { labelPlan } from "../chartaxis.js";
import { shortDay } from "./common.js";

/** A count phrase: `key.one` or `key.many`, with {n}. */
export const tc = (key, n, vars) => t(`${key}.${n === 1 ? "one" : "many"}`, { ...vars, n });

/** "Dec 7", or "7 dic". */
export const dayText = (iso) => shortDay(parseDay(iso));

/** Says so when the newest record is older than yesterday. */
export const stale = (last, today) => (last && last < shiftDay(today, -1) ? h("p.an-note.an-wider", { dataset: { stale: "" } }, t("an.ch.stale", { day: dayText(last) })) : null);

/** Monday = 0. */
export function weekdayName(index, long = false) {
  if (getLocale() === "en" && !long) return WEEKDAYS[index];
  // 2024-01-01 was a Monday.
  return new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", weekday: long ? "long" : "short" }).format(new Date(Date.UTC(2024, 0, 1 + index))).replace(/\.$/, "");
}

export const rangeText = (from, to) => (getLocale() === "en" ? `${fmtDay(parseDay(from))} – ${fmtDay(parseDay(to))}` : `${dayText(from)} – ${dayText(to)}`);

/** Calls `fit(width)` now and whenever `el` changes size. */
export function onResize(el, fit) {
  if (typeof ResizeObserver !== "function") return requestAnimationFrame(() => fit(el.clientWidth));
  const ro = new ResizeObserver(() => {
    if (!el.isConnected) return ro.disconnect();
    fit(el.clientWidth);
  });
  ro.observe(el);
}

/** Thinned x labels under evenly spaced day columns. `today` always prints. */
export function dayAxis(days, todayIso, cls = "") {
  const todayIdx = days.indexOf(todayIso);
  const labels = days.map((d) => h(`span${d === todayIso ? ".today" : ""}${d > todayIso ? ".future" : ""}`, { dataset: { day: d } }, dayText(d)));
  const xs = h(`div.an-x${cls}`, { "aria-hidden": "true" }, labels);
  onResize(xs, (width) => {
    const plan = labelPlan(days.length, width, { must: [todayIdx], labelPx: 48 });
    labels.forEach((el, i) => {
      el.style.visibility = plan[i] ? "" : "hidden";
    });
  });
  return xs;
}

/** One tab stop for a row of columns; arrows, Home and End move inside it. */
export function rove(cols, start = 0) {
  cols.forEach((col, i) => {
    col.tabIndex = i === start ? 0 : -1;
    col.addEventListener("keydown", (e) => {
      const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: cols.length - 1 }[e.key];
      if (to == null || !cols[to]) return;
      e.preventDefault();
      col.tabIndex = -1;
      cols[to].tabIndex = 0;
      cols[to].focus();
    });
  });
}

/** A tooltip over column `i` of `n`, anchored `bottom` percent up the plot. */
export function placeTip(tip, i, n, bottom, ...content) {
  tip.replaceChildren(...content);
  const left = ((i + 0.5) / n) * 100;
  tip.style.left = `${left}%`;
  tip.style.bottom = `calc(${Math.min(100, bottom)}% + 8px)`;
  tip.dataset.edge = left < 18 ? "start" : left > 82 ? "end" : "";
  tip.hidden = false;
}

export const tipRow = (cls, label, value) => h("span.row", null, h(`i${cls}`), h("span", null, label), h("b", null, String(value)));

/**
 * A table of groups where every bar has the same start, end and scale.
 * `columns` are the numeric headers; each row is {id, name, bar, barLabel, cells, detail}.
 * A row is a disclosure: opening it shows its matching list. `open` keeps state across redraws.
 */
export function groupTable({ id, columns, rows, total, open, headers = [] }) {
  const cells = (values) => values.map((value, i) => h("span.gt-n", { dataset: { col: columns[i].id } }, h("span.sr-only", null, `${columns[i].label} `), value));
  return h(
    "div.gt",
    { style: { "--cols": String(columns.length) } },
    h("div.gt-line.gt-head", { "aria-hidden": "true" }, h("span", null, headers[0] || ""), h("span", null, headers[1] || ""), columns.map((c) => h("span.gt-n", { dataset: { col: c.id } }, c.label))),
    rows.map((row) => {
      const key = `${id}:${row.id}`;
      const el = h(
        "details.an-row",
        { dataset: { lane: row.id } },
        h(
          "summary.gt-line",
          { title: row.barLabel, dataset: { fk: `gt-${key}` } },
          h("span.nm", null, row.name),
          h("span.mix", { role: "img", "aria-label": row.barLabel }, row.bar),
          cells(row.cells),
        ),
      );
      const fill = () => {
        if (el.childElementCount === 1) el.append(h("div.gt-detail", null, row.detail()));
      };
      // The list is in the page from the start, so it is findable; only the open state is remembered.
      fill();
      el.open = open.has(key);
      el.addEventListener("toggle", () => (el.open ? open.add(key) : open.delete(key)));
      return el;
    }),
    total ? h("div.gt-line.gt-total", { dataset: { total: "" } }, h("span.nm", null, total.name), h("span"), cells(total.cells)) : null,
  );
}

export function legend(entries) {
  return h("div.legend", { "aria-hidden": "true" }, entries.map(([cls, label]) => h("span", null, h(`i${cls}`), label)));
}

/** The table behind a chart. `open` remembers which ones the reader opened. */
export function numbers(id, open, caption, head, rows) {
  const el = h(
    "details.db-numbers",
    { dataset: { numbers: id } },
    h("summary", { dataset: { fk: `num-${id}` } }, t("an.ch.numbers")),
    h(
      "div.db-scroll",
      null,
      h(
        "table.db-table",
        null,
        h("caption.sr-only", null, caption),
        h("thead", null, h("tr", null, head.map((name) => h("th", { scope: "col" }, name)))),
        h("tbody", null, rows.map(([first, ...rest]) => h("tr", null, h("th", { scope: "row" }, first), rest.map((v) => h("td", null, String(v)))))),
      ),
    ),
  );
  el.open = open.has(`num:${id}`);
  el.addEventListener("toggle", () => (el.open ? open.add(`num:${id}`) : open.delete(`num:${id}`)));
  return el;
}
