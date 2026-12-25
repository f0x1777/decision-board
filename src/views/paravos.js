import { h } from "../h.js";
import { t, getLocale } from "../i18n.js";
import { absTime } from "../reltime.js";
import { deadlineText, confirmOf, paraVos, respondidos } from "../confirmbtn.js";
import { goalProgress, goalTargetText, goalValueText } from "../panels.js";
import { confirmButton } from "./confirm.js";
import { actionOf } from "../action.js";
import { previewDataset } from "../model.js";
import { nestedOrder } from "../nested.js";

const CLAMP_AT = 150;

/** Two lines by default and a "see more" that opens the rest. Plain text only; a short text has no button. */
export function expandable(text, { at = CLAMP_AT } = {}) {
  const body = String(text ?? "").trim();
  if (!body) return null;
  const p = h("p.sub.clamp2", { dataset: { clamp: "" } }, body);
  if (body.length <= at) return h("p.sub", null, body);
  const btn = h("button.linkbtn", { type: "button", "aria-expanded": "false", dataset: { more: "" } }, t("more.see"));
  btn.addEventListener("click", () => {
    const open = p.classList.toggle("clamp2");
    btn.setAttribute("aria-expanded", String(!open));
    btn.textContent = open ? t("more.see") : t("more.less");
  });
  return h("div.expandable", null, p, btn);
}

function row(ctx, it, nested = false) {
  const a = actionOf(it);
  const dl = deadlineText(it, ctx.now);
  const control = confirmOf(it) ? confirmButton(it, ctx) : h("a.btn", { href: ctx.itemHref(it) }, t("pv.open"));
  const detail = h(
    "div.pv-detail",
    { hidden: true, id: `pv-${it.id}` },
    expandable(it.lede || it.summary),
    a && a.text !== it.title ? h("p.sub", null, a.text) : null,
    h("a.more", { href: ctx.itemHref(it) }, t("pv.open")),
  );
  const toggle = h("button.linkbtn", { type: "button", "aria-expanded": "false", "aria-controls": `pv-${it.id}`, dataset: { pvToggle: it.id } }, t("pv.expand"));
  toggle.addEventListener("click", () => {
    const open = detail.hidden;
    detail.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? t("pv.collapse") : t("pv.expand");
  });
  return h(
    nested ? "div.pv-row.qrow.pv-child" : "div.pv-row.qrow",
    { dataset: { pvRow: it.id, ...(it.parent ? { pvParent: it.parent } : {}), ...previewDataset(it) } },
    h(
      "div.pv-main",
      null,
      h("b.pv-title", null, h("span.mono", null, it.id), " ", it.title, it.exclusive ? h("span.pill.mut.pv-excl", { dataset: { pvExclusive: "" }, title: t("pv.exclusive") }, it.exclusive) : null),
      h("span.sub.pv-act", null, a ? a.text : it.summary || ""),
      h("span.sub.pv-dl", { dataset: { pvDeadline: "" } }, `${t("pv.deadline")}: ${dl || t("pv.noDeadline")}`),
    ),
    h("div.pv-ctl", null, control, toggle),
    detail,
  );
}

/** The strip at the top: only cards waiting on the operator, soonest deadline first. */
export function paraVosCard(ctx) {
  // Children sit under their parent when the parent is in the strip too; otherwise they show on their own.
  const rows = nestedOrder(paraVos(ctx.sprintItems, ctx.now));
  const shown = new Set(rows.map((r) => r.id));
  return h(
    rows.length ? "section.card.c-hero.pv" : "section.card.c-hero.c-w.slim.pv",
    { "aria-labelledby": "h-needs", dataset: { paraVos: String(rows.length) } },
    h("h3", { id: "h-needs" }, t("pv.title"), h("span.more", null, t("pv.count", { n: rows.length }))),
    rows.length ? rows.map((it) => row(ctx, it, Boolean(it.parent && shown.has(it.parent)))) : h("p.empty-card", null, t("pv.empty")),
  );
}

/** One compact row of sprint goals: current, milestone, %, status colour, measured time in ART. */
export function goalsStrip(ctx) {
  const goals = ctx.state.goals || [];
  if (!goals.length) return null;
  const pill = { on_track: "grn", at_risk: "amb", behind: "red", achieved: "sig" };
  return h(
    "section.card.gs",
    { "aria-label": t("gs.title"), dataset: { goalsStrip: "" } },
    goals.map((g) => {
      const p = goalProgress(g);
      const cur = typeof g.current === "number" ? goalValueText(g.current, g.unit) : t("gs.noValue");
      const target = goalTargetText(g);
      return h(
        "div.gs-cell",
        { dataset: { goal: g.id, status: g.status || "" } },
        h("span.gs-label", { title: g.label }, g.label),
        h(`span.pill.${pill[g.status] || "mut"}`, null, g.status ? t(`goal.${g.status}`) : "—"),
        h("span.mono", null, `${cur}${target ? ` → ${target}` : ""}`, p ? ` · ${p.pct}%` : ""),
        g.updatedAt ? h("span.sub", null, t("gs.measured", { time: absTime(g.updatedAt, ctx.tz, "es").replace(/ ART$/, "") })) : null,
      );
    }),
  );
}

const fmtRate = (n) => (typeof n === "number" ? (Math.round(n * 10) / 10).toLocaleString(getLocale() === "es" ? "es-AR" : "en-US") : "—");

/** Merge queue: size now, merges per hour over 1 h, 6 h, 24 h and 7 d, last blocking cause. Always shown. */
export function queuePanel(ctx) {
  const q = ctx.state.queueStats;
  if (!q || typeof q !== "object") return h("section.card.mq", { dataset: { queuePanel: "none" }, "aria-label": t("q.title") }, h("h3", null, t("q.title")), h("p.sub", null, t("q.none")));
  const rates = q.perHour || {};
  const block = q.lastBlock;
  return h(
    "section.card.mq",
    { "aria-label": t("q.title"), dataset: { queuePanel: "" } },
    h("h3", null, t("q.title"), q.computedAt ? h("span.more", null, t("q.at", { time: absTime(q.computedAt, ctx.tz, "es").replace(/ ART$/, "") })) : null),
    h(
      "div.mq-row",
      null,
      h("b.mq-size", { dataset: { queueSize: "" } }, typeof q.size === "number" ? t("q.size", { n: q.size }) : "—"),
      ["1h", "6h", "24h", "7d"].map((w) => h("span.mq-rate", { dataset: { window: w } }, h("span.sub", null, w), " ", h("b.mono", null, t("q.rate", { n: fmtRate(rates[w]) })))),
    ),
    h("p.sub", { dataset: { queueBlock: "" } }, `${t("q.blocker")}: `, block ? `${block.text}${block.at ? ` · ${absTime(block.at, ctx.tz, "es")}` : ""}` : t("q.noBlocker")),
  );
}

/** Answered cards leave the active view and wait here, collapsed. */
export function respondidoSection(ctx) {
  const rows = respondidos(ctx.state.items);
  if (!rows.length) return null;
  return h(
    "details.card.ans",
    { dataset: { respondido: String(rows.length) } },
    h("summary", null, t("ans.title"), h("span.more", null, t("ans.count", { n: rows.length }))),
    rows.map((it) =>
      h(
        "div.ans-row",
        { dataset: { ansRow: it.id } },
        h("b", null, h("span.mono", null, it.id), " ", it.title),
        expandable(it.lastAnswer.text),
        h("span.sub", null, t("ans.at", { time: absTime(it.lastAnswer.at, ctx.tz, "es").replace(/ ART$/, "") })),
      ),
    ),
  );
}
