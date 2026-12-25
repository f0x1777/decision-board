// Shared components of the design system (styles: src/styles/components.css; docs: docs/design-system.md).
// Callers pass text already translated.

import { h, icon } from "./h.js";

/** The header of a view: title, one sentence under it, actions on the right. */
export function pageHead({ id, title, sub, actions = [] }) {
  return h("div.top", null, h("div.top-t", null, h("h1", { id }, title), sub ? h("p.crumb", null, sub) : null), h("span.sp"), ...actions);
}

/** A titled block without a box. */
export function section({ id, title, lead, actions = [] }, ...children) {
  return h(
    "section.section",
    { "aria-labelledby": id },
    h("div.section-h", null, h("h2", { id }, title), h("span.sp"), ...actions),
    lead ? h("p.section-lead", null, lead) : null,
    ...children,
  );
}

/** A boxed block. `title` is optional. */
export function card({ id, title }, ...children) {
  return h("section.card", title ? { "aria-labelledby": id } : null, title ? h("h3", { id }, title) : null, ...children);
}

/** tone: sig, amb, grn, red, vio or mut. */
export function badge(text, tone = "mut") {
  return h(`span.pill.${tone}`, null, text);
}

/** One number as a headline, the sentence that explains it, and optionally a small graphic. */
export function stat({ value, text, graphic }) {
  return h("div.stat", null, h("b", null, value), text ? h("small", null, text) : null, graphic || null);
}

const MIX = ["done", "in_review", "in_progress", "blocked", "todo"];

/** Stacked status bar. `counts` is {done, in_review, in_progress, blocked, todo}; `labels` names each. */
export function statusMix(counts, labels) {
  const shown = MIX.filter((key) => counts[key]);
  return h(
    "div.statusmix",
    { role: "img", "aria-label": shown.map((key) => `${labels[key]} ${counts[key]}`).join(", ") },
    shown.map((key) => h(`i.${key}`, { style: { flex: String(counts[key]) }, title: `${labels[key]} ${counts[key]}` })),
  );
}

export function emptyState({ title, text, actions = [] }, ...children) {
  return h("div.empty", null, h("b", null, title), text ? h("p", null, text) : null, ...actions, ...children);
}

/** Rows in `sort` order ({id, dir}). Ties keep the given order; missing values go last both ways. */
export function sortRows(rows, columns, sort, locale = "en") {
  const column = columns.find((c) => c.id === sort?.id);
  if (!column) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = column.value(a);
    const y = column.value(b);
    if (x == null || y == null) return (x == null) - (y == null);
    return sign * (typeof x === "string" ? x.localeCompare(y, locale) : x - y);
  });
}

/**
 * A sortable table that redraws itself. Columns: {id, label, num, value(row), render?(row)}.
 * `onSort` lets the caller keep the choice; `sortLabel` names the phone "Sort by" select.
 */
export function sortableTable({ label, sortLabel, columns, rows, sort, locale, onSort }) {
  let current = sort || { id: columns[0].id, dir: columns[0].num ? "desc" : "asc" };
  const wrap = h("div.tbl-wrap");
  const set = (next, focus) => {
    current = next;
    onSort?.(next);
    draw();
    wrap.querySelector(`[data-fk="${focus}"]`)?.focus();
  };
  const arrow = (dir) => (dir === "asc" ? "↑" : "↓");
  const draw = () => {
    const select = h(
      "select",
      { dataset: { fk: "sort-select" }, onchange: (e) => { const [id, dir] = e.target.value.split(":"); set({ id, dir }, "sort-select"); } },
      columns.flatMap((c) => (c.num ? ["desc", "asc"] : ["asc", "desc"]).map((dir) => h("option", { value: `${c.id}:${dir}` }, `${c.label} ${arrow(dir)}`))),
    );
    select.value = `${current.id}:${current.dir}`;
    wrap.replaceChildren(
      h("label.tbl-sort", null, h("span", null, sortLabel), select),
      h(
        "table.tbl",
        { "aria-label": label },
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            columns.map((c) => {
              const active = current.id === c.id;
              const first = c.num ? "desc" : "asc";
              const dir = active ? (current.dir === "asc" ? "desc" : "asc") : first;
              return h(
                c.num ? "th.num" : "th",
                { scope: "col", aria: { sort: active ? (current.dir === "asc" ? "ascending" : "descending") : "none" } },
                h("button", { type: "button", dataset: { fk: `sort-${c.id}` }, onclick: () => set({ id: c.id, dir }, `sort-${c.id}`) }, c.label, active ? ` ${arrow(current.dir)}` : ""),
              );
            }),
          ),
        ),
        h(
          "tbody",
          null,
          sortRows(rows, columns, current, locale).map((row) => h("tr", null, columns.map((c) => h(c.num ? "td.num" : "td", { dataset: { label: c.label } }, h("span", null, c.render ? c.render(row) : c.value(row) ?? "–"))))),
        ),
      ),
    );
  };
  draw();
  return wrap;
}

/**
 * A modal dialog. Focus stays inside, Esc closes, and focus returns to what had it.
 * `actions` are buttons; call the returned `close` from them.
 */
export function openDialog({ title, closeLabel, body, actions = [] }) {
  const back = document.activeElement;
  const titleId = `dlg-${Math.random().toString(36).slice(2, 8)}`;
  const el = h(
    "dialog.dlg",
    { "aria-labelledby": titleId },
    h("div.dlg-h", null, h("h2", { id: titleId }, title), h("button.btn.ghost", { type: "button", "aria-label": closeLabel, onclick: () => el.close() }, icon("close"))),
    h("div.dlg-b", null, body),
    actions.length ? h("div.dlg-f", null, actions) : null,
  );
  el.addEventListener("close", () => {
    el.remove();
    if (back?.isConnected) back.focus();
  });
  // Page shortcuts stay quiet while the dialog is open.
  el.addEventListener("keydown", (e) => e.stopPropagation());
  document.body.append(el);
  el.showModal();
  return { el, close: () => el.close() };
}
