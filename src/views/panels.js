import { h } from "../h.js";
import { getLocale, t as tn, tc } from "../i18n.js";
import { pageHead } from "../ui.js";
import { relTimeEl } from "./common.js";
import { goalProgress, goalTargetText, goalValueText, inlineParts, panelsFor, textBlocks } from "../panels.js";

const STATUS_PILL = { on_track: "grn", at_risk: "amb", behind: "red", achieved: "sig" };

/** One line of agent text: plain, with **bold** and `code`. Always text nodes. */
export function inline(text) {
  return inlineParts(text).map((part) => (part.type === "bold" ? h("strong", null, part.text) : part.type === "code" ? h("code", null, part.text) : part.text));
}

/** Sorts the body by one column; a second press on it reverses the order. */
function sortBy(table, index, button) {
  const th = button.closest("th");
  const dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
  for (const other of table.querySelectorAll("thead th")) other.setAttribute("aria-sort", "none");
  th.setAttribute("aria-sort", dir);
  const body = table.tBodies[0];
  const text = (row) => row.cells[index]?.textContent.trim() || "";
  const sign = dir === "ascending" ? 1 : -1;
  body.append(...[...body.rows].sort((a, b) => sign * text(a).localeCompare(text(b), getLocale(), { numeric: true })));
}

function tableBody(panel) {
  return h(
    "div.tbl-wrap",
    { tabindex: "0", role: "region", "aria-label": tn("s.panels.table", { 0: panel.title }) },
    h(
      "table.tbl",
      null,
      h(
        "thead",
        null,
        h("tr", null, panel.columns.map((c, i) => h("th", { scope: "col", aria: { sort: "none" } }, h("button.pn-sort", { type: "button", onclick: (e) => sortBy(e.currentTarget.closest("table"), i, e.currentTarget) }, c)))),
      ),
      h("tbody", null, panel.rows.map((row) => h("tr", null, panel.columns.map((_, i) => h(i === 0 ? "th" : "td", i === 0 ? { scope: "row" } : { dataset: { label: panel.columns[i] } }, h("span", null, inline(row[i] ?? ""))))))),
    ),
  );
}

function listBody(panel) {
  return h("ul.plist", null, panel.items.map((text) => h("li", null, inline(text))));
}

function textBody(panel) {
  return h(
    "div.ptext",
    null,
    textBlocks(panel.text).map((b) => (b.type === "ul" ? h("ul.plist", null, b.items.map((t) => h("li", null, inline(t)))) : h("p", null, inline(b.text)))),
  );
}

function cardsBody(panel) {
  return h(
    "div.pcards",
    null,
    panel.cards.map((card) =>
      h(
        "div.pcard",
        null,
        h("h4", null, card.title),
        card.subtitle ? h("p.sub", null, card.subtitle) : null,
        card.bullets ? h("ul.plist", null, card.bullets.map((t) => h("li", null, inline(t)))) : null,
      ),
    ),
  );
}

const BODY = { table: tableBody, list: listBody, text: textBody, cards: cardsBody };

/** A titled reference section. `wide` makes it span the whole row on the home grid. */
export function panelCard(panel, { wide = false, ctx = null } = {}) {
  const headId = `pn-${panel.id}`;
  return h(
    `section.card.panel${wide || panel.kind === "table" ? ".c-w" : ".c-h"}`,
    { "aria-labelledby": headId, dataset: { panel: panel.id, kind: panel.kind } },
    h("h3", { id: headId }, panel.title),
    panel.description ? h("p.sub.pdesc", null, panel.description) : null,
    ctx && panel.updatedAt ? h("p.sub.pupd", null, `${tn("s.inbox.updated")} `, relTimeEl(panel.updatedAt, ctx)) : null,
    BODY[panel.kind](panel),
  );
}

export function referenceView(ctx) {
  const panels = panelsFor(ctx.state);
  return h(
    "section.view",
    { "aria-labelledby": "h-ref" },
    pageHead({ id: "h-ref", title: tn("nav.reference"), sub: tn("ref.sub"), actions: [h("span.crumb", null, tc("count.section", panels.length))] }),
    h(
      "div.scroll",
      null,
      panels.length
        ? h("div.ov", null, h("div.bento", { dataset: { reference: "true" } }, panels.map((p) => panelCard(p, { ctx }))))
        : h("div.empty", null, h("b", null, tn("s.panels.noReferenceSections")), tn("s.panels.agentsPublishTitledSectionsIn")),
    ),
  );
}

// ---------- goals ----------

export function progressBar(goal) {
  const p = goalProgress(goal);
  if (!p) return h("span.sub", null, "—");
  return h(
    "div.gbar",
    { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(p.pct), "aria-label": tn("goal.barAria", { label: goal.label, pct: p.pct }) },
    h("i", { style: { width: `${p.pct}%` } }),
    p.mark != null ? h("b.gmark", { style: { left: `${p.mark}%` }, title: goal.milestoneLabel || tn("s.inbox.milestone") }) : null,
    h("span.gpct", null, `${p.pct}%`),
  );
}

/** The home summary: goal and status, where it is against the target, and the bar. No notes. */
export function goalsCompact(goals) {
  return h(
    "table.tbl.goals.compact",
    { dataset: { goals: "true" } },
    h("thead", null, h("tr", null, h("th", { scope: "col" }, tn("ov.goals.goal")), h("th", { scope: "col" }, tn("ov.goals.now")), h("th", { scope: "col" }, tn("ov.goals.progress")))),
    h(
      "tbody",
      null,
      goals.map((g) => {
        const cur = goalValueText(g.current, g.unit);
        const lower = typeof g.baseline === "number" && typeof g.target === "number" && g.target < g.baseline;
        const target = goalTargetText(g);
        const short = (v) => (v && v.length <= 28 ? v : "");
        // "36421 items → 40000 items" reads as "36421 → 40000 items".
        const unit = typeof g.unit === "string" && g.unit ? ` ${g.unit}` : "";
        const curShort = unit && cur.endsWith(unit) && target.endsWith(unit) ? cur.slice(0, -unit.length) : cur;
        const nowText = [short(curShort), short(target) && `${lower ? "≤ " : ""}${target}`].filter(Boolean).join(" → ");
        return h(
          "tr",
          { dataset: { goal: g.id } },
          h("th", { scope: "row" }, h("div.gl", { title: g.label }, g.label), g.status ? h(`span.pill.${STATUS_PILL[g.status]}`, null, tn(`goal.${g.status}`)) : null),
          h("td.mono.sub", null, nowText || "—"),
          h("td", null, progressBar(g)),
        );
      }),
    ),
  );
}

/** Behind and at-risk goals lead; achieved ones go last. Stable for equal status. */
export const GOAL_ORDER = { behind: 0, at_risk: 1, on_track: 2, achieved: 3 };
