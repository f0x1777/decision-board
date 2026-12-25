// "More context": a collapsed block on a decision or confirmation card.
import { h } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { CONFIRM_OPTION_IDS, contextFor } from "../context.js";

const num = (v, options) => new Intl.NumberFormat(getLocale(), options).format(v);
const STEP_MARK = { done: "✓", now: "●", todo: "○" };

function graphic(g) {
  let body;
  if (g.kind === "steps") {
    body = h(
      "ol.ctx-steps",
      null,
      g.steps.map((s) =>
        h(
          `li.${s.state}`,
          { aria: { current: s.state === "now" ? "step" : null } },
          h("span", { "aria-hidden": "true" }, `${STEP_MARK[s.state]} `),
          s.label,
          h("span.sr-only", null, ` (${t(`ctx.step.${s.state}`)})`),
        ),
      ),
    );
  } else if (g.kind === "bars") {
    const max = Math.max(...g.rows.map((r) => r.value)) || 1;
    body = h(
      "ul.ctx-bars",
      null,
      g.rows.map((r) =>
        h(
          "li",
          { title: `${r.label}: ${num(r.value)}` },
          h("span", null, r.label),
          h("span.ctx-track", { "aria-hidden": "true" }, h("i", { style: { width: `${(100 * r.value) / max}%` } })),
          h("b", null, num(r.value)),
        ),
      ),
    );
  } else {
    // Segments and legend share a number, so colour is never the only key.
    const total = g.rows.reduce((n, r) => n + r.value, 0);
    const share = (r) => num(r.value / total, { style: "percent", maximumFractionDigits: 0 });
    body = [
      h(
        "div.ctx-parts",
        { "aria-hidden": "true" },
        g.rows.map((r, i) => (r.value ? h(`i.c${i}`, { style: { flexGrow: String(r.value / total) }, title: `${r.label}: ${num(r.value)}` }, String(i + 1)) : null)),
      ),
      h(
        "ul.ctx-legend",
        null,
        g.rows.map((r, i) => h("li", null, h(`span.ctx-key.c${i}`, { "aria-hidden": "true" }, String(i + 1)), `${r.label}: `, h("b", null, num(r.value)), ` (${share(r)})`)),
      ),
    ];
  }
  return [h("h4", null, g.title), body, g.note ? h("p.ctx-note", null, g.note) : null];
}

/** The block, or null. The open state is shared so it survives moving between cards. */
export function contextBlock(ctx, item, opts = {}) {
  const c = contextFor(item, opts);
  if (!c) return null;
  const options = opts.question
    ? (opts.question.options || []).map((o) => ({ id: o.id, label: `${o.id}. ${o.label}` }))
    : CONFIRM_OPTION_IDS.map((id) => ({ id, label: t(`ctx.option.${id}`) }));
  const rows = [
    ...options.filter((o) => c.options[o.id]).map((o) => ({ label: o.label, text: c.options[o.id] })),
    ...c.derived.map((d) => ({ label: t(d.key), text: d.text })),
  ];
  return h(
    "details.ctx",
    {
      open: Boolean(ctx.ui.contextOpen),
      dataset: { context: "" },
      // A card being replaced must not overwrite the choice.
      ontoggle: (e) => e.target.isConnected && (ctx.ui.contextOpen = e.target.open),
    },
    h("summary", null, t("ctx.more")),
    h(
      "div.ctx-body",
      null,
      c.why ? [h("h4", null, t(c.whyKey || "ctx.why")), h("p", null, c.why)] : null,
      c.graphic ? graphic(c.graphic) : null,
      rows.length ? [h("h4", null, t("ctx.options")), h("dl", null, rows.map((r) => [h("dt", null, r.label), h("dd", null, r.text)]))] : null,
      c.ifNoAnswer ? [h("h4", null, t("ctx.noAnswer")), h("p", null, c.ifNoAnswer)] : null,
    ),
  );
}
