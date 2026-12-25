// The lane table of Overview and Analytics: one row per lane, the same columns, sortable,
// and a row opens its tasks in place.

import { h } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { sprintProgress } from "../model.js";
import { lanesWithMoves, plannedOf, planProgress } from "../plan.js";
import { LANE_SORTS, nextLaneSort, sortLanes } from "../lanesort.js";
import { readLaneSort, writeLaneSort } from "../prefs.js";
import { sprintShortName } from "../sprints.js";
import { planLaneText, setActionFilter } from "./common.js";

export const STATUS = [
  ["done", "an.progress.done", "done"],
  ["review", "an.progress.review", "review"],
  ["progress", "an.progress.doing", "doing"],
  ["blocked", "an.progress.blocked", "blocked"],
  ["todo", "an.progress.todo", "todo"],
];

/** Segments of a status bar. Widths are shares of `scale`. */
export const statusBar = (p, scale) => STATUS.map(([key, , cls]) => (p[key] ? h(`i.st-${cls}`, { style: { width: `${(p[key] / scale) * 100}%` } }) : null));
export const breakdown = (p) => STATUS.filter(([key]) => p[key]).map(([key, label]) => `${t(label)} ${p[key]}`).join(" · ");
export const statusLegend = () => h("div.legend", { "aria-hidden": "true" }, STATUS.map(([, label, cls]) => h("span", null, h(`i.st-${cls}`), t(label))));

const REST = STATUS.filter(([key]) => key === "review" || key === "progress" || key === "todo");
const ORDER = { blocked: 0, in_review: 1, in_progress: 2, todo: 3 };
const ITEM_STATUS = { blocked: ["an.progress.blocked", "blocked"], in_review: ["an.progress.review", "review"], in_progress: ["an.progress.doing", "doing"], todo: ["an.progress.todo", "todo"] };
const OPEN_PR = new Set(["open", "draft", "review", "queued"]);
const LABELS = { name: "an.col.group", done: "an.progress.done", left: "an.col.left", blocked: "an.progress.blocked", pct: "an.col.pct" };

const row = (id, name, list) => {
  const p = sprintProgress(list);
  return { id, name, list, ...p, left: p.total - p.done };
};

function itemList(ctx, entries) {
  return h(
    "ul.gt-list.gt-items",
    null,
    entries.map(([it, cls, note]) => h("li", null, h(`i.st-${cls}`, { "aria-hidden": "true" }), h("a", { href: ctx.itemHref(it) }, it.title, h("span.iid", null, ` ${it.id}`)), h("span.k", null, note))),
  );
}

function detail(ctx, r) {
  const open = r.list
    .filter((it) => it.status !== "done" && it.status !== "cancelled")
    .map((it) => [it, it.status in ORDER ? it.status : "todo"])
    .sort((a, b) => ORDER[a[1]] - ORDER[b[1]])
    .map(([it, status]) => [it, ITEM_STATUS[status][1], t(ITEM_STATUS[status][0])]);
  const links = r.list.flatMap((it) => (Array.isArray(it.links) ? it.links : []));
  const issues = links.filter((l) => l?.type === "issue" && l.state === "open").length;
  const prs = links.filter((l) => l?.type === "pr" && OPEN_PR.has(l.state)).length;
  const known = ctx.lane(r.id);
  const moved = ctx.state.items.filter((it) => it.status !== "cancelled" && (it.lane || "") === r.id && plannedOf(it) === ctx.sprint.id && it.sprint !== ctx.sprint.id);
  const plan = known ? planLaneText(planProgress(ctx.state.items, ctx.sprint.id, { lane: r.id })) : null;
  const movedTo = (it) => sprintShortName(ctx.state.sprints.find((s) => s.id === it.sprint), getLocale()) || it.sprint;
  return [
    h(
      "p.an-note",
      null,
      [
        t("an.progress.row", { done: r.done, total: r.total, pct: r.pct }),
        breakdown(r),
        t(issues === 1 ? "an.progress.openIssue" : "an.progress.openIssues", { n: issues }),
        t(prs === 1 ? "an.progress.openPr" : "an.progress.openPrs", { n: prs }),
      ].filter(Boolean).join(" · "),
      known ? [" ", h("a.lt-inbox", { href: ctx.href("inbox", null, { lane: r.id, tab: null }) }, t("an.col.inbox"))] : null,
    ),
    open.length ? itemList(ctx, open) : h("p.an-note", null, t("an.stuck.none")),
    plan ? h("p.an-note.plan-lane", { dataset: { planLane: r.id } }, plan) : null,
    moved.length ? itemList(ctx, moved.map((it) => [it, "todo", t("an.col.movedTo", { name: movedTo(it) })])) : null,
  ];
}

/**
 * `items` are the sprint's items in view. With `laneId` only that lane is listed and there is no total.
 * `id` keeps the Overview and Analytics open rows and focus keys apart.
 */
export function laneTable(ctx, { id, items, laneId = null }) {
  const sort = readLaneSort();
  const open = ctx.ui.laneOpen || (ctx.ui.laneOpen = new Set());
  const moved = lanesWithMoves(ctx.state.items, ctx.sprint.id);
  const lanes = ctx.state.lanes.filter((lane) => !laneId || lane.id === laneId);
  const rows = lanes.map((lane) => row(lane.id, lane.name, items.filter((it) => it.lane === lane.id)));
  const stray = items.filter((it) => !ctx.lane(it.lane));
  if (stray.length && !laneId) rows.push(row("", t("an.share.noLane"), stray));
  if (!rows.some((r) => r.total) && !rows.some((r) => moved.has(r.id))) return null;

  const resort = (next, fk) => {
    writeLaneSort(next);
    ctx.setPendingFocus(fk);
    ctx.redraw();
  };
  const head = (key, cls = "") => {
    const active = sort.key === key;
    const fk = `${id}-sort-${key}`;
    return h(
      `th${cls}`,
      { scope: "col", role: "columnheader", dataset: { col: key }, aria: { sort: active ? (sort.dir === "asc" ? "ascending" : "descending") : "none" } },
      h("button.lt-sort", { type: "button", dataset: { fk }, onclick: () => resort(nextLaneSort(sort, key), fk) }, h("span", null, t(LABELS[key])), h("i.lt-arrow", { "aria-hidden": "true" }, active ? (sort.dir === "asc" ? "↑" : "↓") : "")),
    );
  };
  const number = (col, value, cls = "", extra = null) => h(`td.lt-n${cls}`, { role: "cell", dataset: { col } }, h("span.sr-only", null, `${t(LABELS[col])} `), h("span.lt-v", null, value), extra);
  // A count opens the inbox list of exactly what it counted. The row without a lane has no such list.
  const listHref = (r, tab) => ctx.href("inbox", null, { lane: r.id === "all" ? null : r.id, agent: null, rigor: null, tab });
  const countLink = (r, n, tab, text = String(n), name = `${r.name}: ${n} ${t(tab === "work" ? "counts.set.work" : `counts.status.${tab}`)}`) =>
    n && r.id ? h("a.count", { href: listHref(r, tab), "aria-label": name, onclick: () => setActionFilter(null), dataset: { fk: `${id}-${r.id}-${tab}` } }, text) : text;
  const yours = (r) => (r.id ? r.list.filter((it) => ctx.turn(it) === "you").length : 0);
  // When every task left is yours the count itself carries the "for you" mark, so the number shows once.
  const left = (r) => {
    const n = yours(r);
    if (!n || n !== r.left) return [countLink(r, r.left, "work"), forYou(r)];
    return [h("a.count.foryou.mono", { href: listHref(r, "work"), title: t("counts.forYou"), "aria-label": `${r.name}, ${t("counts.forYou.n", { n })}`, onclick: () => setActionFilter(null), dataset: { fk: `${id}-${r.id}-work` } }, String(n)), null];
  };
  const forYou = (r) => {
    const n = yours(r);
    return n ? h("a.foryou.mono", { href: listHref(r, null), title: t("counts.forYou"), "aria-label": `${r.name}, ${t("counts.forYou.n", { n })}`, onclick: () => setActionFilter(null) }, String(n)) : null;
  };
  // The statuses without a column of their own, each with a count that opens its list.
  const rest = (r) =>
    REST.filter(([key]) => r[key]).map(([key, label]) => h("span", null, countLink(r, r[key], key, `${t(label)} ${r[key]}`)));
  const cells = (r) => [
    h("td.lt-bar", { role: "cell" }, r.total ? [h("span.mix", { role: "img", "aria-label": `${r.name}: ${breakdown(r)}` }, statusBar(r, r.total)), h("span.lt-rest", null, rest(r))] : h("span.lt-none", null, t("an.col.noTasks"))),
    number("done", r.total ? countLink(r, r.done, "done", t("an.col.of", { done: r.done, total: r.total })) : "–"),
    number("left", left(r)[0], ".lt-left", left(r)[1]),
    number("blocked", r.blocked ? countLink(r, r.blocked, "blocked") : "–", r.blocked ? ".bad" : ""),
    number("pct", r.total ? `${r.pct}%` : "–", ".lt-pct"),
  ];

  const body = sortLanes(rows, sort, getLocale()).map((r, index) => {
    const key = `${id}:${r.id}`;
    const panel = `lt-${id}-${index}`;
    const isOpen = open.has(key);
    const more = h("tr.lt-detail", { role: "row", id: panel, hidden: !isOpen }, h("td", { role: "cell", colspan: "6" }, h("div.gt-detail", null, detail(ctx, r))));
    const button = h("button.lt-name", { type: "button", dataset: { fk: `${id}-row-${r.id}` }, aria: { expanded: String(isOpen), controls: panel } }, r.name);
    const line = h(
      "tr.an-row.lt-row",
      {
        role: "row",
        dataset: { lane: r.id },
        title: r.total ? `${r.name}: ${breakdown(r)}` : r.name,
        onclick: (e) => {
          if (e.target.closest("a")) return;
          const next = more.hidden;
          more.hidden = !next;
          button.setAttribute("aria-expanded", String(next));
          if (next) open.add(key);
          else open.delete(key);
        },
      },
      h("th", { scope: "row", role: "rowheader" }, button),
      cells(r),
    );
    return [line, more];
  });

  const all = row("all", t("an.group.all"), items);
  const options = Object.entries(LANE_SORTS).flatMap(([key, first]) => [first, first === "asc" ? "desc" : "asc"].map((dir) => [`${key}:${dir}`, `${t(LABELS[key])} ${dir === "asc" ? "↑" : "↓"}`]));
  const select = h(
    "select",
    { dataset: { fk: `${id}-sortby` }, onchange: (e) => { const [key, dir] = e.target.value.split(":"); resort({ key, dir }, `${id}-sortby`); } },
    options.map(([value, label]) => h("option", { value }, label)),
  );
  select.value = `${sort.key}:${sort.dir}`;

  return h(
    "div.lt-wrap",
    null,
    h("label.an-pick.lt-sortby", null, h("span", null, t("an.col.sortBy")), select),
    h(
      "table.lt",
      { role: "table", "aria-label": t("an.stuck.title") },
      h("colgroup", null, ["name", "bar", "done", "left", "blocked", "pct"].map((c) => h(`col.lt-c-${c}`))),
      h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, head("name"), h("th.lt-bar", { scope: "col", role: "columnheader" }, t("an.col.status")), head("done", ".lt-n"), head("left", ".lt-n"), head("blocked", ".lt-n"), head("pct", ".lt-n"))),
      h("tbody", { role: "rowgroup" }, body),
      laneId ? null : h("tfoot", { role: "rowgroup" }, h("tr.lt-total", { role: "row", dataset: { total: "" } }, h("th", { scope: "row", role: "rowheader" }, all.name), cells(all))),
    ),
    statusLegend(),
  );
}
