import { h } from "../h.js";
import { getLocale, t as tn, tc } from "../i18n.js";
import { goalProgress, goalTarget } from "../panels.js";
import { isCounted, isDone } from "../counts.js";
import { parseDay } from "../model.js";
import { formatNumber } from "../num.js";
import { emptyState, pageHead, sortableTable } from "../ui.js";
import { progressBar, GOAL_ORDER } from "./panels.js";
import { laneDot, relTimeEl, shortDay } from "./common.js";

const STATUS_PILL = { on_track: "grn", at_risk: "amb", behind: "red", achieved: "sig", none: "mut" };
const STATUSES = ["behind", "at_risk", "on_track", "achieved", "none"];
const OLD_AFTER_DAYS = 7;

/** A figure with its unit: "42%", "1,200 items". A string value is shown as written. */
function valueText(value, unit) {
  if (value == null) return tn("goalx.notMeasured");
  if (typeof value !== "number") return String(value);
  const shown = formatNumber(value);
  if (!unit) return shown;
  return unit === "%" ? `${shown}%` : `${shown} ${unit}`;
}

/** "milestone → final", or the single target. */
function targetText(g) {
  if (g.milestone != null && g.final != null) return `${valueText(g.milestone, g.unit)} → ${valueText(g.final, g.unit)}`;
  return goalTarget(g) == null ? tn("goalx.noTarget") : valueText(goalTarget(g), g.unit);
}

const lowerIsBetter = (g) => typeof g.baseline === "number" && typeof goalTarget(g) === "number" && goalTarget(g) < g.baseline;

/** The agent's status; without one, a measured value that reached the target is achieved. */
export function goalStatus(g) {
  if (g.status) return g.status;
  return goalProgress(g)?.pct === 100 ? "achieved" : "none";
}

/** The optional `due` day of a goal that has passed without reaching it. */
export function goalOverdue(g, today) {
  if (!g.due || goalStatus(g) === "achieved") return null;
  const day = parseDay(g.due);
  return !Number.isNaN(day.getTime()) && day < today ? day : null;
}

/** Riskiest first: overdue, behind, at risk, on track, no status, achieved; then the least progress. */
export function goalsByRisk(goals, today = new Date(0)) {
  const rank = (g) => (goalOverdue(g, today) ? -1 : GOAL_ORDER[goalStatus(g)] ?? 2.5);
  const pct = (g) => goalProgress(g)?.pct ?? 101;
  return goals
    .map((g, i) => ({ g, i }))
    .sort((a, b) => rank(a.g) - rank(b.g) || pct(a.g) - pct(b.g) || a.i - b.i)
    .map((x) => x.g);
}

const statusLabel = (status) => (status === "none" ? tn("goal.none") : tn(`goal.${status}`));

function trendChip(g) {
  const cur = g.current;
  const prev = g.previous?.value;
  if (typeof cur !== "number" || typeof prev !== "number") return null;
  const delta = Math.round((cur - prev) * 1000) / 1000;
  const target = goalTarget(g);
  const noScale = typeof target === "number" && target === g.baseline;
  const better = noScale ? null : lowerIsBetter(g) ? delta < 0 : delta > 0;
  // better is null when baseline equals target: a change, but neither better nor worse.
  const trend = delta === 0 ? "flat" : better == null ? "change" : better ? "better" : "worse";
  const text = delta === 0 ? tn("goal.trend.flat") : `${delta > 0 ? "▲ +" : "▼ "}${valueText(delta, g.unit)}`;
  const at = g.previous.at ? parseDay(g.previous.at.slice(0, 10)) : null;
  const since = at && !Number.isNaN(at.getTime()) ? ` ${tn("goal.trend.since", { at: shortDay(at) })}` : "";
  const cls = { better: ".up", worse: ".down" }[trend] || "";
  return h(`span.gtrend${cls}`, { dataset: { trend } }, text, since);
}

/** Where the goal stands, in one sentence. */
function sentence(g) {
  const p = goalProgress(g);
  if (!p) {
    if (g.current == null) return tn("goalx.say.unmeasured");
    if (typeof g.baseline === "number" && g.baseline === goalTarget(g)) return tn("goal.sameEnds");
    return tn("goalx.say.noScale");
  }
  const vars = { pct: p.pct, from: valueText(g.baseline, g.unit), to: valueText(goalTarget(g), g.unit) };
  if (p.pct === 100) return tn("goalx.say.reached", vars);
  return tn(lowerIsBetter(g) ? "goalx.say.down" : "goalx.say.up", vars);
}

/** The lane's tasks on this board, computed here so a note cannot disagree with the lists. */
function laneCounts(ctx, lane) {
  const items = ctx.sprintItems.filter((it) => it.lane === lane.id && isCounted(it));
  if (!items.length) return null;
  const to = (tab) => ctx.href("inbox", null, { lane: lane.id, tab, agent: null, rigor: null });
  const done = items.filter(isDone).length;
  const count = (tab, n, text) => (n ? h("a", { href: to(tab), dataset: { goalLane: tab } }, text) : h("span", { dataset: { goalLane: tab } }, text));
  return h(
    "p.goalx-lane",
    null,
    count("done", done, tc("goalx.lane.done", done)),
    " · ",
    count("all", items.length, tc("goalx.lane.all", items.length)),
  );
}

function measured(ctx, g) {
  if (!g.updatedAt) return h("span.goalx-old", null, tn("goalx.noDate"));
  const at = Date.parse(g.updatedAt);
  const old = !Number.isNaN(at) && Number(ctx.now) - at > OLD_AFTER_DAYS * 86400000;
  return h(`span${old ? ".goalx-old" : ""}`, null, tn("goal.updated"), " ", relTimeEl(g.updatedAt, ctx, { abs: false }) || g.updatedAt, old ? ` · ${tn("goalx.old")}` : "");
}

function goalRow(ctx, g) {
  const lane = g.lane ? ctx.lane(g.lane) : null;
  const status = goalStatus(g);
  const late = goalOverdue(g, ctx.today);
  const numeric = goalProgress(g);
  const long = (text) => (String(text).length > 28 ? ".prose" : "");
  const current = valueText(g.current, g.unit);
  const target = targetText(g);
  return h(
    "article.goal",
    { dataset: { goal: g.id, status } },
    h(
      "header.goal-h",
      null,
      h(`span.pill.${STATUS_PILL[status]}`, null, statusLabel(status)),
      late ? h("span.pill.red", { dataset: { overdue: "" } }, tn("goalx.overdue", { at: shortDay(late) })) : null,
      lane ? h("span.goal-lane", null, laneDot(lane), lane.name) : null,
    ),
    h("h2.goal-t", null, g.label),
    h(
      "div.goal-nums",
      null,
      h(`div.goal-cur${long(current)}`, null, h("span.sub", null, tn("goal.current")), h("b", null, current)),
      h(`div.goal-tgt${long(target)}`, null, h("span.sub", null, tn(lowerIsBetter(g) ? "goalx.targetLower" : "goal.target")), h("span", null, target)),
      trendChip(g),
    ),
    numeric ? progressBar(g) : null,
    h("p.goalx-say", null, sentence(g)),
    !numeric && g.baseline != null ? h("p.goalx-say", null, `${tn("goal.baseline")}: ${valueText(g.baseline, g.unit)}`) : null,
    lane ? laneCounts(ctx, lane) : null,
    h("p.goalx-when", null, measured(ctx, g)),
    g.note ? h("details.goal-note", null, h("summary", null, tn("goal.notes")), h("p", null, g.note)) : null,
  );
}

/** "See the numbers": the same goals as a sortable table. */
function numbersTable(ctx, goals) {
  return h(
    "details.goalx-numbers",
    { open: ctx.ui.goalNumbers === true, ontoggle: (e) => { ctx.ui.goalNumbers = e.currentTarget.open; } },
    h("summary", null, tn("goalx.numbers")),
    sortableTable({
      label: tn("goalx.numbers"),
      sortLabel: tn("goalx.sortBy"),
      locale: getLocale(),
      sort: ctx.ui.goalSort,
      onSort: (next) => { ctx.ui.goalSort = next; },
      rows: goals,
      columns: [
        { id: "goal", label: tn("ov.goals.goal"), value: (g) => g.label },
        { id: "now", label: tn("goal.current"), num: true, value: (g) => (typeof g.current === "number" ? g.current : null), render: (g) => valueText(g.current, g.unit) },
        { id: "target", label: tn("goal.target"), num: true, value: (g) => (typeof goalTarget(g) === "number" ? goalTarget(g) : null), render: targetText },
        { id: "progress", label: tn("ov.goals.progress"), num: true, value: (g) => goalProgress(g)?.pct ?? null, render: (g) => (goalProgress(g) ? `${goalProgress(g).pct}%` : "–") },
        { id: "status", label: tn("goalx.status"), value: (g) => statusLabel(goalStatus(g)) },
        { id: "measured", label: tn("goal.updated"), num: true, value: (g) => (g.updatedAt ? Date.parse(g.updatedAt) : null), render: (g) => (g.updatedAt ? shortDay(new Date(g.updatedAt)) : "–") },
      ],
    }),
  );
}

export function goalsView(ctx) {
  const goals = ctx.state.goals || [];
  const tab = STATUSES.includes(ctx.route.tab) ? ctx.route.tab : null;
  const counts = Object.fromEntries(STATUSES.map((s) => [s, goals.filter((g) => goalStatus(g) === s).length]));
  const shown = goalsByRisk(goals, ctx.today).filter((g) => !tab || goalStatus(g) === tab);
  const chip = (id, n, label) =>
    h(
      n ? `a.gchip.gchip-${id || "all"}` : `span.gchip.gchip-${id || "all"}`,
      { href: n ? ctx.href("goals", null, { tab: id }) : null, dataset: { status: id || "all" }, aria: { current: n && tab === id ? "true" : null } },
      h("b", null, formatNumber(n)),
      " ",
      label,
    );
  return h(
    "section.view",
    { "aria-labelledby": "h-goals" },
    pageHead({ id: "h-goals", title: tn("nav.goals"), sub: tn("goalx.sub") }),
    h(
      "div.scroll",
      null,
      goals.length
        ? h(
            "div.goals-v",
            null,
            h(
              "nav.goal-sum",
              { dataset: { goalSummary: "" }, "aria-label": tn("goalx.filter") },
              chip(null, goals.length, tn("goalx.all")),
              STATUSES.filter((s) => s !== "none" || counts.none).map((s) => chip(s, counts[s], statusLabel(s))),
            ),
            h("div.goal-list", null, shown.map((g) => goalRow(ctx, g))),
            numbersTable(ctx, shown),
          )
        : emptyState({ title: tn("goal.empty.title"), text: tn("goal.empty.body") }),
    ),
  );
}
