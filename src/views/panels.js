import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { fmtDay, parseDay } from "../model.js";
import { relTimeEl } from "./common.js";
import { goalProgress, goalTargetText, goalValueText, inlineParts, panelsFor, textBlocks } from "../panels.js";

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

/** Values longer than a short figure read as prose: no monospace, normal wrapping. */
function valueCell(text, cls = "") {
  const value = text || "—";
  return h(`td${value.length > 24 ? ".prose" : ".mono"}${cls}`, null, value);
}

/** A goal's note can be long: show three lines and let the reader open the rest. */
function goalNote(note) {
  const el = h("div.sub.gnote", null, note);
  if (note.length < 180) return el;
  el.classList.add("clamped");
  const btn = h("button.textbtn.gmore", { type: "button", "aria-expanded": "false", onclick: () => {
    const open = el.classList.toggle("clamped") === false;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    btn.textContent = open ? tn("ov.goals.less") : tn("ov.goals.more");
  } }, tn("ov.goals.more"));
  return [el, btn];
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
        const target = goalTargetText(g);
        const short = (v) => (v && v.length <= 28 ? v : "");
        // "36421 items → 40000 items" reads as "36421 → 40000 items".
        const unit = typeof g.unit === "string" && g.unit ? ` ${g.unit}` : "";
        const curShort = unit && cur.endsWith(unit) && target.endsWith(unit) ? cur.slice(0, -unit.length) : cur;
        const nowText = [short(curShort), short(target)].filter(Boolean).join(" → ");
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
            h("th", { scope: "row" }, h("div.gl", null, g.label), g.status ? h(`span.pill.${STATUS_PILL[g.status]}`, null, tn(`goal.${g.status}`)) : null, g.note ? goalNote(g.note) : null),
            valueCell(goalValueText(g.baseline, g.unit)),
            valueCell(goalTargetText(g)),
            valueCell(goalValueText(g.current, g.unit), ".cur"),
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
    h("div.scroll", null, goals.length ? h("div.ov", null, h("section.card", { "aria-label": "Results against goals" }, h("h3", null, "Results against goals"), goalsTable([...goals].sort((a, b) => (GOAL_ORDER[a.status] ?? 2) - (GOAL_ORDER[b.status] ?? 2)), ctx))) : h("div.empty", null, h("b", null, "No goals yet"), "Agents publish goals with a baseline, a target and the current value.")),
  );
}
