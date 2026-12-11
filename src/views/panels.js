import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { fmtDay, parseDay } from "../model.js";
import { relTimeEl } from "./common.js";
import { GOAL_STATUS_LABEL, goalProgress, goalTargetText, goalValueText, inlineParts, panelsFor, textBlocks } from "../panels.js";

const STATUS_PILL = { on_track: "grn", at_risk: "amb", behind: "red", achieved: "sig" };

/** One line of agent text: plain, with **bold** and `code`. Always text nodes. */
export function inline(text) {
  return inlineParts(text).map((part) => (part.type === "bold" ? h("strong", null, part.text) : part.type === "code" ? h("code", null, part.text) : part.text));
}

function tableBody(panel) {
  return h(
    "div.tbl-wrap",
    { tabindex: "0", role: "region", "aria-label": `${panel.title} table` },
    h(
      "table.tbl",
      null,
      h("thead", null, h("tr", null, panel.columns.map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", null, panel.rows.map((row) => h("tr", null, panel.columns.map((_, i) => h(i === 0 ? "th" : "td", i === 0 ? { scope: "row" } : null, inline(row[i] ?? "")))))),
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
    ctx && panel.updatedAt ? h("p.sub.pupd", null, "Updated ", relTimeEl(panel.updatedAt, ctx)) : null,
    BODY[panel.kind](panel),
  );
}

export function referenceView(ctx) {
  const panels = panelsFor(ctx.state);
  return h(
    "section.view",
    { "aria-labelledby": "h-ref" },
    h("div.top", null, h("h1", { id: "h-ref" }, tn("nav.reference")), h("span.crumb", null, `· ${panels.length} section${panels.length === 1 ? "" : "s"}`)),
    h(
      "div.scroll",
      null,
      panels.length
        ? h("div.ov", null, h("div.bento", { dataset: { reference: "true" } }, panels.map((p) => panelCard(p, { ctx }))))
        : h("div.empty", null, h("b", null, "No reference sections"), "Agents publish titled sections in panels: tables, lists, text and cards."),
    ),
  );
}

// ---------- goals ----------

function stamp(value) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return fmtDay(parseDay(value));
  const t = Date.parse(value);
  return Number.isNaN(t) ? value : fmtDay(new Date(t));
}

function progressBar(goal) {
  const p = goalProgress(goal);
  if (!p) return h("span.sub", null, "—");
  return h(
    "div.gbar",
    { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(p.pct), "aria-label": `${goal.label}: ${p.pct}% of the way to target` },
    h("i", { style: { width: `${p.pct}%` } }),
    p.mark != null ? h("b.gmark", { style: { left: `${p.mark}%` }, title: goal.milestoneLabel || "Milestone" }) : null,
    h("span.gpct", null, `${p.pct}%`),
  );
}

export function goalsTable(goals, ctx = null) {
  return h(
    "div.tbl-wrap",
    { tabindex: "0", role: "region", "aria-label": "Goals table" },
    h(
      "table.tbl.goals",
      { dataset: { goals: "true" } },
      h("thead", null, h("tr", null, ["Goal", "Baseline", "Target", "Current", "Progress", "Updated"].map((c) => h("th", { scope: "col" }, c)))),
      h(
        "tbody",
        null,
        goals.map((g) =>
          h(
            "tr",
            { dataset: { goal: g.id } },
            h("th", { scope: "row" }, h("div.gl", null, g.label), g.status ? h(`span.pill.${STATUS_PILL[g.status]}`, null, GOAL_STATUS_LABEL[g.status]) : null, g.note ? h("div.sub.gnote", null, g.note) : null),
            h("td.mono", null, goalValueText(g.baseline, g.unit)),
            h("td.mono", null, goalTargetText(g)),
            h("td.mono.cur", null, goalValueText(g.current, g.unit)),
            h("td", null, progressBar(g)),
            h("td.mono.sub", null, ctx && g.updatedAt ? relTimeEl(g.updatedAt, ctx) : stamp(g.updatedAt) || "—"),
          ),
        ),
      ),
    ),
  );
}

export function goalsView(ctx) {
  const goals = ctx.state.goals || [];
  return h(
    "section.view",
    { "aria-labelledby": "h-goals" },
    h("div.top", null, h("h1", { id: "h-goals" }, tn("nav.goals")), h("span.crumb", null, `· ${goals.length} tracked`)),
    h("div.scroll", null, goals.length ? h("div.ov", null, h("section.card", { "aria-label": "Results against goals" }, h("h3", null, "Results against goals"), goalsTable(goals, ctx))) : h("div.empty", null, h("b", null, "No goals yet"), "Agents publish goals with a baseline, a target and the current value.")),
  );
}
