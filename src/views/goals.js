import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { goalProgress, goalTarget, goalTargetText, goalTrend, goalValueText } from "../panels.js";
import { GOAL_ORDER, progressBar } from "./panels.js";
import { laneDot, relTimeEl } from "./common.js";

const STATUS_PILL = { on_track: "grn", at_risk: "amb", behind: "red", achieved: "sig" };
const STATUSES = ["behind", "at_risk", "on_track", "achieved"];

/** Riskiest first: behind, at risk, on track, no status, achieved; then the least progress. */
export function goalsByRisk(goals) {
  const rank = (g) => (g.status ? GOAL_ORDER[g.status] : 2.5);
  const pct = (g) => goalProgress(g)?.pct ?? 101;
  return goals
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.g) - rank(b.g) || pct(a.g) - pct(b.g) || a.i - b.i)
    .map((x) => x.g);
}

function trendChip(goal) {
  const tr = goalTrend(goal);
  if (!tr) return null;
  const sign = tr.delta > 0 ? "+" : "";
  const text = tr.delta === 0 ? tn("goal.trend.flat") : `${tr.delta > 0 ? "▲" : "▼"} ${sign}${goalValueText(tr.delta, goal.unit)}`;
  const since = tr.at ? ` ${tn("goal.trend.since", { at: tr.at })}` : "";
  // better is null when baseline equals target: a change, but neither better nor worse.
  const trend = tr.delta === 0 ? "flat" : tr.better == null ? "change" : tr.better ? "better" : "worse";
  const cls = { better: ".up", worse: ".down" }[trend] || "";
  return h(`span.gtrend${cls}`, { dataset: { trend } }, text, h("span.sub", null, since));
}

/** A value longer than a short figure reads as a sentence: no monospace. */
const prose = (text) => String(text).length > 28;

function goalRow(ctx, g) {
  const lane = g.lane ? ctx.lane(g.lane) : null;
  const numeric = goalProgress(g);
  const target = goalTarget(g);
  return h(
    "article.goal",
    { dataset: { goal: g.id, status: g.status || "none" } },
    h(
      "header.goal-h",
      null,
      g.status ? h(`span.pill.${STATUS_PILL[g.status]}`, null, tn(`goal.${g.status}`)) : h("span.pill", null, tn("goal.none")),
      h("h2.goal-t", null, g.label),
      lane ? h("span.goal-lane", null, laneDot(lane), lane.name) : null,
    ),
    h(
      "div.goal-nums",
      null,
      h(`div.goal-cur${prose(goalValueText(g.current, g.unit)) ? ".prose" : ""}`, null, h("span.sub", null, tn("goal.current")), h("b", null, goalValueText(g.current, g.unit))),
      h(`div.goal-tgt${prose(goalTargetText(g)) ? ".prose" : ""}`, null, h("span.sub", null, tn("goal.target")), h("span", null, goalTargetText(g))),
      trendChip(g),
      g.updatedAt ? h("span.sub.goal-upd", null, tn("goal.updated"), " ", relTimeEl(g.updatedAt, ctx) || g.updatedAt) : null,
    ),
    numeric
      ? h(
          "div.goal-scale",
          null,
          progressBar(g),
          h("div.goal-ends.sub", null, h("span", null, `${tn("goal.baseline")} ${goalValueText(g.baseline, g.unit)}`), h("span", null, `${tn("goal.target")} ${goalValueText(target, g.unit)}`)),
        )
      : h(
          "div.goal-noscale.sub",
          null,
          // A qualitative baseline is still worth reading when there is no scale.
          g.baseline != null ? h("span", null, `${tn("goal.baseline")}: ${goalValueText(g.baseline, g.unit)}`) : null,
          h("span", null, typeof g.baseline === "number" && typeof target === "number" && g.baseline === target ? tn("goal.sameEnds") : tn("goal.noScale")),
        ),
    g.note ? h("details.goal-note", null, h("summary", null, tn("goal.notes")), h("p", null, g.note)) : null,
  );
}

export function goalsView(ctx) {
  const goals = ctx.state.goals || [];
  const counts = Object.fromEntries(STATUSES.map((s) => [s, goals.filter((g) => g.status === s).length]));
  return h(
    "section.view",
    { "aria-labelledby": "h-goals" },
    h("div.top", null, h("h1", { id: "h-goals" }, tn("nav.goals")), h("span.crumb", null, `· ${tn("goal.tracked", { n: goals.length })}`)),
    h(
      "div.scroll",
      null,
      goals.length
        ? h(
            "div.ov.goals-v",
            null,
            h(
              "div.goal-sum",
              { dataset: { goalSummary: "" } },
              STATUSES.map((s) => h(`span.gs.gs-${s}`, { dataset: { status: s } }, h("b", null, String(counts[s])), tn(`goal.${s}`))),
            ),
            h("div.goal-list", null, goalsByRisk(goals).map((g) => goalRow(ctx, g))),
          )
        : h("div.empty", null, h("b", null, tn("goal.empty.title")), tn("goal.empty.body")),
    ),
  );
}
