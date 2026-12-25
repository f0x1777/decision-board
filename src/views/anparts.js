// Small pieces the Analytics sections share: localized text, the day-column chart helpers, the group table.

import { h } from "../h.js";
import { sortRows, sortableTable } from "../ui.js";
import { explicitUrl } from "../model.js";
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
 * A table of groups where every bar has the same start, end and scale, sortable by name or any number.
 * `columns` are the numeric headers; each row is {id, name, bar, barLabel, cells, detail}; `total` may
 * carry its own `detail`. A row is a disclosure: opening it shows its matching list. `open` keeps state
 * across redraws and `sort` ({id, dir}) keeps the order.
 */
export function groupTable({ id, columns, rows, total, open, sort = {}, headers = [] }) {
  const cells = (values) => values.map((value, i) => h("span.gt-n", { dataset: { col: columns[i].id } }, h("span.sr-only", null, `${columns[i].label} `), value));
  const line = (row, cls, key) => {
    const summary = [h("span.nm", null, row.name), row.bar ? h("span.mix", { role: "img", "aria-label": row.barLabel }, row.bar) : h("span"), cells(row.cells)];
    if (!row.detail) return h(`div.gt-line.${cls}`, { dataset: { total: "" } }, summary);
    const el = h(
      `details.${cls}`,
      { dataset: cls === "an-row" ? { lane: row.id } : { total: "" } },
      h("summary.gt-line", { title: row.barLabel || null, dataset: { fk: `gt-${key}` } }, summary),
    );
    // The list is in the page from the start, so it is findable; only the open state is remembered.
    el.append(h("div.gt-detail", null, row.detail()));
    el.open = open.has(key);
    el.addEventListener("toggle", () => (el.open ? open.add(key) : open.delete(key)));
    return el;
  };
  const items = rows.map((row) => ({ row, el: line(row, "an-row", `${id}:${row.id}`) }));
  const options = [{ id: "name", label: headers[0] || t("an.col.group"), num: false, value: (x) => x.row.name }, ...columns.map((c, i) => ({ id: c.id, label: c.label, num: true, value: (x) => Number(x.row.cells[i]) }))];
  const body = h("div.gt-body");
  const marks = new Map();
  const select = h(
    "select",
    { dataset: { fk: `${id}-sortby` }, onchange: (e) => { const [key, dir] = e.target.value.split(":"); apply(key, dir); } },
    options.flatMap((c) => (c.num ? ["desc", "asc"] : ["asc", "desc"]).map((dir) => h("option", { value: `${c.id}:${dir}` }, `${c.label} ${dir === "asc" ? "↑" : "↓"}`))),
  );
  const apply = (key, dir) => {
    if (key) Object.assign(sort, { id: key, dir });
    for (const { el } of sortRows(items, options, sort.id ? sort : null, getLocale())) body.append(el);
    for (const [name, button] of marks) {
      const active = sort.id === name;
      button.setAttribute("aria-pressed", String(active));
      button.lastChild.textContent = active ? (sort.dir === "asc" ? " ↑" : " ↓") : "";
    }
    if (sort.id) select.value = `${sort.id}:${sort.dir}`;
  };
  const head = (column) => {
    const first = column.num ? "desc" : "asc";
    const button = h(
      "button",
      { type: "button", "aria-pressed": "false", dataset: { fk: `${id}-sort-${column.id}` }, onclick: () => apply(column.id, sort.id === column.id ? (sort.dir === "asc" ? "desc" : "asc") : first) },
      column.label,
      h("i", { "aria-hidden": "true" }, ""),
    );
    marks.set(column.id, button);
    return button;
  };
  const el = h(
    "div.gt",
    { style: { "--cols": String(columns.length) } },
    h("label.an-pick.gt-sortby", null, h("span", null, t("fx.groups.order")), select),
    h("div.gt-line.gt-head", null, head(options[0]), h("span"), options.slice(1).map((c) => h("span.gt-n", { dataset: { col: c.id } }, head(c)))),
    body,
    total ? line(total, "gt-total", `${id}:all`) : null,
  );
  apply();
  return el;
}

/** A list that shows the first `step` entries and reveals the rest on request, so every count can be read in full. */
export function moreList(entries, render, { step = 40, tag = "ul.gt-list", attrs = null } = {}) {
  const list = h(tag, attrs);
  let shown = 0;
  const button = h("button.btn.ghost.an-more", { type: "button", onclick: () => add() });
  const add = () => {
    for (const entry of entries.slice(shown, shown + step)) list.append(render(entry));
    shown = Math.min(entries.length, shown + step);
    const left = entries.length - shown;
    button.hidden = left <= 0;
    button.textContent = t("fx.more", { n: left });
  };
  add();
  return [list, button];
}

/** One pull request in a list: number and title, linked when it has an address, with a short note. */
export function prItem(record, note) {
  const url = explicitUrl(record.url);
  const name = [Number.isInteger(record.number) ? `#${record.number}` : "", record.title].filter(Boolean).join(" ") || "PR";
  return h("li", null, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, name) : h("span", null, name), note ? h("span.k", null, note) : null);
}

/** A closed disclosure that says what it counts and holds the list. `open` remembers it. */
export function disclose(id, summary, open, ...body) {
  const el = h("details.an-open", { dataset: { open: id } }, h("summary", { dataset: { fk: `open-${id}` } }, summary), ...body);
  el.open = open.has(`open:${id}`);
  el.addEventListener("toggle", () => (el.open ? open.add(`open:${id}`) : open.delete(`open:${id}`)));
  return el;
}

export function legend(entries) {
  return h("div.legend", { "aria-hidden": "true" }, entries.map(([cls, label]) => h("span", null, h(`i${cls}`), label)));
}

/** The table behind a chart, sortable. The first column keeps the order given unless `byName`. `open` remembers which ones the reader opened. */
export function numbers(id, open, caption, head, rows, { byName = false } = {}) {
  const columns = head.map((label, i) => ({
    id: `c${i}`,
    label,
    num: i > 0,
    value: (row) => (i === 0 ? (byName ? String(row.cells[0]) : row.index) : Number.isFinite(parseFloat(row.cells[i])) ? parseFloat(row.cells[i]) : null),
    render: (row) => String(row.cells[i]),
  }));
  const el = h(
    "details.db-numbers",
    { dataset: { numbers: id } },
    h("summary", { dataset: { fk: `num-${id}` } }, t("an.ch.numbers")),
    h("div.db-scroll", null, sortableTable({ label: caption, sortLabel: t("fx.numbers.order"), columns, rows: rows.map((cells, index) => ({ cells, index })), sort: { id: "c0", dir: "asc" }, locale: getLocale() })),
  );
  el.open = open.has(`num:${id}`);
  el.addEventListener("toggle", () => (el.open ? open.add(`num:${id}`) : open.delete(`num:${id}`)));
  return el;
}
