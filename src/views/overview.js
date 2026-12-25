import { h } from "../h.js";
import { getLocale, t as tn, tc } from "../i18n.js";
import { actionType, addDays, sprintProgress, confirmation, daysBetween, dueIn, fmtDay, isoDay, parseDay, previewDataset, questionFor, sprintRange, subline, waitingOnOf, waitKind } from "../model.js";
import { inSet, isOpen, movement, underAgent } from "../counts.js";
import { auditEntries } from "../audit.js";
import { blockImpact, comparePending } from "../decide.js";
import { itemStaleAfterHours, staleItems } from "../evidence.js";
import { blockingMark } from "./signals.js";
import { checklistItems, readChecklist, writeChecklist } from "../prefs.js";
import { panelsFor } from "../panels.js";
import { prTotals, zonedParts } from "../analytics.js";
import { burnup, collectPrRecords } from "../flow.js";
import { deadlineMs } from "../confirmbtn.js";
import { paraVosCard, queuePanel, respondidoSection } from "./paravos.js";
import { GOAL_ORDER, goalsCompact, panelCard } from "./panels.js";
import { hasModels, modelsSummary } from "../providers.js";
import { usageWindow } from "./models.js";
import { sprintSwitch } from "./sprintswitch.js";
import { sprintRole } from "../sprints.js";
import { absTime } from "../reltime.js";
import { statusMix } from "../ui.js";
import { actionBadge, setActionFilter, agoTime, relTimeEl, avatar, dueLabel, kindIcon, laneDot, planText, sprintBanner, statusIcon, topbar } from "./common.js";
import { whoName } from "./log.js";
import { planProgress } from "../plan.js";
import { laneTable } from "./lanetable.js";

const SVG_NS = "http://www.w3.org/2000/svg";

/** The header sprint switcher (src/views/sprintswitch.js). Kept under this name for the views that import it. */
export function sprintSeg(ctx, view) {
  return sprintSwitch(ctx, view);
}

/** "Dec 14" in English, "14 dic" in Spanish. Days are calendar days (UTC). */
function dayLabel(d) {
  if (getLocale() === "en") return fmtDay(d);
  try {
    return new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", day: "numeric", month: "short" }).format(d).replace(/\.$/, "");
  } catch {
    return fmtDay(d);
  }
}

/** Board numbers in the board's locale. */
const nf = (n) => new Intl.NumberFormat(getLocale() === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 1 }).format(n);

/**
 * The daily record behind "are we on time" and "what moved". A snapshot without a sprint counts the whole
 * board, so it is only compared with today's live sprint count when the board has a single sprint.
 */
function record(ctx, items) {
  const range = sprintRange(ctx.sprint);
  const today = isoDay(ctx.today);
  const win = { start: isoDay(range.start), sprint: ctx.sprint.id };
  const sp = sprintProgress(items);
  const stored = burnup(ctx.state, { ...win, end: today });
  const wholeBoard = !stored.scoped && ctx.state.sprints.length > 1;
  const live = !wholeBoard && sp.total ? { date: today, total: sp.total, done: sp.done } : null;
  const series = live ? burnup(ctx.state, { ...win, end: today, live }).points : stored.points;
  return { range, today, sp, stored: stored.points, series, live, wholeBoard };
}

/** Tasks closed per day over the last week against what is needed to finish. Null when the record cannot say. */
function pace(ctx, rec) {
  const left = rec.sp.total - rec.sp.done;
  const daysLeft = Math.max(0, daysBetween(ctx.today, rec.range.end));
  const need = left / Math.max(1, daysLeft);
  const out = { left, daysLeft, need, rate: null, days: 0 };
  if (rec.wholeBoard) return out;
  const day = (p) => parseDay(p.date);
  const latest = rec.series.at(-1);
  if (!latest || daysBetween(day(latest), ctx.today) > 1) return out;
  const base = rec.series.find((p) => daysBetween(day(p), ctx.today) <= 7 && daysBetween(day(p), day(latest)) >= 2);
  if (!base) return out;
  out.days = daysBetween(day(base), day(latest));
  out.rate = Math.max(0, latest.done - base.done) / out.days;
  return out;
}

/**
 * The Overview answers, in this order: are we on time, what needs me, what moved, what is stuck.
 * Then the lists behind those answers, the lane table, and only then the rest.
 */
export function overviewView(ctx) {
  const items = ctx.sprintItems;
  const r = sprintRange(ctx.sprint);
  // Soonest deadline first, then the oldest ask. The same list the inbox opens.
  const due = (it) => deadlineMs(it, ctx.now) ?? Infinity;
  const mine = items
    .filter((it) => ctx.turn(it) === "you")
    .sort((a, b) => due(a) - due(b) || comparePending(a, b, ctx.state, ctx.now) || kindRank(a) - kindRank(b) || a.id.localeCompare(b.id));
  const rec = record(ctx, items);
  const stale = staleItems(items, ctx.state.project, ctx.now);
  const compact = ctx.density === "compact";
  const secondary = [
    prCard(ctx),
    doingCard(ctx, items),
    feedCard(ctx),
    calendarCard(ctx, r),
    groupCard(ctx, items),
    modelsCard(ctx),
    panelsFor(ctx.state, "home").map((p) => homePanel(p, ctx)),
  ];

  return h(
    "section.view",
    {
      "aria-labelledby": "h-ov",
      // As from the sidebar: a count opens its whole list, so an inbox link drops the Confirm/Answer/Do chip.
      onclick: (e) => {
        if (e.target.closest?.("a[href*='inbox']")) setActionFilter(null);
      },
    },
    topbar(tn("nav.overview"), ctx.sprint.name, sprintSeg(ctx, "overview")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      items.length || ctx.readOnly ? null : h("div.empty", null, h("b", null, tn("ov.empty.title")), tn("ov.empty.body")),
      h(
        "div.ovx",
        null,
        header(ctx, items, rec, r),
        answers(ctx, items, mine, rec, stale),
        h(
          "div.ovx-grid",
          { dataset: { home: "true", density: compact ? "compact" : "full" } },
          trendCard(ctx, rec),
          paraVosCard(ctx, mine, listHref(ctx, null)),
          riskCard(ctx, items, stale),
          queuePanel(ctx),
          progressCard(ctx, items, rec.sp, stale),
          goalsCard(ctx),
          respondidoSection(ctx),
          ...(compact ? [] : secondary),
        ),
        compact ? moreSection(ctx, secondary) : densityToggle(ctx),
        progressChecklist(ctx),
      ),
    ),
  );
}

/** The verdict in one sentence, with the dates behind it. */
function header(ctx, items, rec, r) {
  const sp = rec.sp;
  const name = ctx.sprint.name;
  const dates = `${dayLabel(r.start)} – ${dayLabel(r.end)} · ${tc("count.day", r.days)}`;
  let heading;
  let lead = [dates];
  if (ctx.readOnly) {
    if (sprintRole(ctx.sprint, ctx.state) === "planned") heading = tn("ov.heading.planned", { name });
    else heading = sp.total ? tn("ov.heading.closed", { name, done: sp.done, total: sp.total }) : tn("ov.heading.noRecord", { name });
  } else {
    const p = pace(ctx, rec);
    if (!sp.total) heading = tn("ov.heading.noTasks", { name });
    else if (!p.left) heading = tn("ov.heading.allDone", { name });
    else if (p.rate == null) heading = tn("ov.heading.left", { name, left: nf(p.left), days: p.daysLeft });
    else heading = tn(p.rate >= p.need ? "ov.heading.onTime" : "ov.heading.late", { name, left: nf(p.left), days: p.daysLeft });
    const dayN = Math.min(r.days, Math.max(0, daysBetween(r.start, ctx.today) + 1));
    const week = Math.min(r.weeks.length, Math.floor((Math.max(1, dayN) - 1) / 7) + 1);
    const weekLabel = ctx.sprint.weeks?.[week - 1];
    const key = ctx.sprint.keyDate;
    const keyIn = key?.date ? daysBetween(ctx.today, parseDay(key.date)) : null;
    lead = [
      tn("ov.lead.day", { n: dayN, days: r.days }),
      weekLabel && ctx.density !== "compact" ? `${tn("ov.lead.week", { n: week })}: ${weekLabel}` : null,
      key?.label && keyIn != null && keyIn >= 0 ? (keyIn === 0 ? tn("ov.lead.keyToday", { label: key.label }) : tn("ov.lead.key", { label: key.label, n: keyIn })) : null,
      freshness(ctx),
    ].filter(Boolean);
  }
  return h(
    "div.ovx-h",
    null,
    h("div", null, h("h2", { id: "h-ov" }, heading), h("p", null, lead.flatMap((part, i) => (i ? [" · ", part] : [part])))),
    h("a.btn.pri", { href: listHref(ctx, null) }, tn("ov.openInbox")),
  );
}

/** When the board was last written, else when an agent last logged something. */
function freshness(ctx) {
  const at = ctx.state.project?.updatedAt;
  const rel = at ? relTimeEl(at, ctx) : null;
  if (rel) return [`${tn("ov.lead.updated")} `, rel];
  const last = ctx.state.activity.find((a) => ctx.person(a.actor)?.kind === "agent");
  if (!last) return null;
  return [`${tn("ov.lead.agent", { name: ctx.person(last.actor).name })} `, relTimeEl(last.at, ctx)];
}

/** One answer: a headline number that opens its list, the sentence that explains it, and a small graphic. */
function answer(key, { value, label, href, tone, lines, graphic }) {
  return h(
    "div.ovx-a",
    { dataset: { answer: key } },
    h("a.hk", { href, dataset: { kpi: key } }, h(`b${tone ? `.t-${tone}` : ""}`, null, value), h("span", null, label)),
    lines.filter(Boolean).map((line) => h("p", line.attrs || null, line.text ?? line)),
    graphic || null,
  );
}

function spark(points) {
  if (points.length < 2) return null;
  const top = Math.max(1, ...points.map((p) => p.done));
  const low = Math.min(...points.map((p) => p.done));
  const xy = points.map((p) => `${(2 + p.t * 196).toFixed(1)},${(26 - ((p.done - low) / (top - low || 1)) * 24).toFixed(1)}`).join(" ");
  return svg("svg", { viewBox: "0 0 200 28", preserveAspectRatio: "none", class: "ovx-spark", "aria-hidden": "true" }, svg("polyline", { points: xy }));
}

const MIX_SETS = { done: "done", in_review: "review", in_progress: "progress", blocked: "blocked", todo: "todo" };

/** The bar in words: each state with its count, so colour is never the only cue, each opening its list. */
function mixLegend(ctx, counts, labels) {
  return h(
    "div.ovx-mix",
    null,
    Object.entries(MIX_SETS).map(([key, set]) =>
      counts[key] ? h("a", { href: listHref(ctx, set), dataset: { mix: key } }, h(`i.${key}`, { "aria-hidden": "true" }), h("span", null, labels[key]), " ", h("b.n", null, nf(counts[key]))) : null,
    ),
  );
}

/** Are we on time, what needs me, what moved, what is stuck. */
function answers(ctx, items, mine, rec, stale) {
  if (ctx.readOnly) return null;
  const sp = rec.sp;
  const p = pace(ctx, rec);
  const link = (set, text, attrs = {}) => h("a", { href: listHref(ctx, set), ...attrs }, text);

  // 1. On time
  const labels = Object.fromEntries(["done", "in_review", "in_progress", "blocked", "todo"].map((k) => [k, tn(`ov.mix.${k}`)]));
  const counts = { done: sp.done, in_review: sp.review, in_progress: sp.moving - sp.review, blocked: sp.blocked, todo: Math.max(0, sp.total - sp.done - sp.moving - sp.blocked) };
  const paceLine = !p.left
    ? tn("ov.pace.done")
    : p.rate == null
      ? tn(rec.wholeBoard ? "ov.pace.wholeBoard" : "ov.pace.unknown")
      : tn("ov.pace.line", { need: nf(p.need), rate: nf(p.rate), days: p.days });
  const done = answer("done", {
    value: `${nf(sp.done)}/${nf(sp.total)}`,
    label: `${tn("ov.kpi.done")} · ${sp.pct}%`,
    href: listHref(ctx, "all"),
    lines: [paceLine],
    graphic: sp.total ? [statusMix(counts, labels), mixLegend(ctx, counts, labels)] : null,
  });

  // 2. Needs you
  const oldest = mine.map((i) => i.askedAt).filter(Boolean).sort()[0];
  const now = mine.filter((i) => (dueIn(i, ctx.today) ?? 1) <= 0).length;
  const needs = answer("needs", {
    value: nf(mine.length),
    label: tn(mine.length === 1 ? "ov.kpi.needsOne" : "ov.kpi.needs"),
    tone: mine.length ? "sig" : null,
    href: listHref(ctx, null),
    lines: mine.length
      ? [now ? tn("ov.needs.now", { n: now }) : tn("ov.needs.noneNow"), oldest ? { text: [`${tn("ov.kpi.oldest")} `, relTimeEl(oldest, ctx)] } : null]
      : [tn("ov.needs.nothing")],
  });

  // 3. Moved, from the stored snapshots only
  const moves = [[1, "counts.move.day"], [7, "counts.move.week"]].map(([days, key]) => ({ days, key, m: movement(rec.stored, { today: rec.today, days }) }));
  const best = moves[1].m || moves[0].m;
  const signed = (n) => `${n > 0 ? "+" : ""}${nf(n)}`;
  const moved = answer("moved", {
    value: best ? nf(best.closed) : "–",
    label: tn(best ? (moves[1].m ? "ov.moved.week" : "ov.moved.day") : "ov.moved.none"),
    href: ctx.href("analytics", null, { lane: null, tab: null }),
    lines: [
      ...moves.map(({ days, key, m }) => ({
        attrs: { dataset: { move: String(days) } },
        text: [h("b", null, tn(key)), " ", m ? tn("counts.move.line", { closed: nf(m.closed), added: nf(m.added), net: signed(m.net) }) : tn("counts.move.none")],
      })),
      rec.wholeBoard && best ? { attrs: { class: "ovx-note" }, text: tn("ov.moved.wholeBoard") } : null,
    ],
    graphic: spark(rec.stored),
  });

  // 4. Stuck
  const { blocked: stuck, lateBlocked } = riskSets(ctx, items);
  const byLane = new Map();
  for (const it of items) if (it.status === "blocked" && ctx.lane(it.lane)) byLane.set(it.lane, (byLane.get(it.lane) || 0) + 1);
  const [laneId, laneN] = [...byLane].sort((a, b) => b[1] - a[1])[0] || [];
  const hours = itemStaleAfterHours(ctx.state.project);
  const blocked = answer("blocked", {
    value: nf(sp.blocked),
    label: tn(sp.blocked === 1 ? "ov.kpi.blockedOne" : "ov.kpi.blocked"),
    tone: sp.blocked ? "red" : null,
    href: listHref(ctx, "blocked"),
    lines: [
      !sp.blocked ? tn("ov.stuck.none") : null,
      // Name the first one, so "what is stuck" needs no click.
      stuck.length ? { attrs: { class: "ovx-first" }, text: h("a", { href: ctx.itemHref(stuck[0]), dataset: { first: stuck[0].id } }, stuck[0].title) } : null,
      laneId && sp.blocked > 1 ? { text: h("a", { href: listHref(ctx, "blocked", { lane: laneId }) }, tn("ov.stuck.lane", { lane: ctx.lane(laneId).name, n: nf(laneN) })) } : null,
      lateBlocked ? tn("ov.kpi.overdue", { n: nf(lateBlocked) }) : null,
      stale.length ? { text: link("stale", tn("ov.stuck.stale", { n: nf(stale.length), h: hours }), { dataset: { kpi: "stale" } }) } : null,
    ],
  });

  return h("div.ovx-answers", { dataset: { homeKpis: "true" } }, done, needs, moved, blocked);
}

function progressChecklist(ctx) {
  const flags = readChecklist();
  if (flags.dismissed || ctx.state.items.some((it) => it.lastAnswer)) return null;
  const items = checklistItems(ctx.state, flags);
  const done = items.filter((item) => item.done).length;
  return h(
    "section.card.check",
    { "aria-label": tn("ov.check") },
    h("h3", null, tn("ov.check"), h("span.more", null, tn("ov.check.count", { done, total: items.length }))),
    h(
      "ul",
      null,
      items.map((item) =>
        h(
          "li",
          null,
          h(
            item.href ? "a" : "span",
            { href: item.href ? ctx.href("inbox", null, {}) : null, class: item.done ? "done" : "", "data-check": item.id, "data-done": item.done ? "true" : "false" },
            h("span.tick", { "aria-hidden": "true" }),
            h("span.sr-only", null, item.done ? tn("ov.check.done") : tn("ov.check.notDone")),
            tn(`ov.check.${item.id}`),
          ),
        ),
      ),
    ),
    h("div.foot", null, h("button.btn.ghost", { type: "button", onclick: () => { writeChecklist({ dismissed: true }); ctx.redraw(); } }, tn("ov.check.dismiss"))),
  );
}

/** The inbox list behind a number: the given set, without the filters of the current view. */
const listHref = (ctx, tab, filter = {}) => ctx.href("inbox", null, { lane: null, agent: null, rigor: null, ...filter, tab });
const countLink = (ctx, n, tab, filter, label) => (n ? h("a.count", { href: listHref(ctx, tab, filter), "aria-label": label || null }, String(n)) : "0");

const kindRank = (it) => ({ confirm: 0, decision: 1, task: 2 })[it.kind] ?? 3;

function riskCard(ctx, items, stale) {
  if (ctx.readOnly) return null;
  const all = riskSets(ctx, items);
  const { late } = all;
  const shownAll = new Set([...all.blocked, ...all.overdue].map((i) => i.id));
  // The home card lists only what is the operator's turn; items waiting on agents are counted and linked.
  const yours = (arr) => arr.filter((i) => ctx.turn(i) === "you");
  const staleAll = stale.filter((i) => !shownAll.has(i.id));
  const blocked = yours(all.blocked);
  const overdue = yours(all.overdue);
  const staleOpen = yours(staleAll);
  const lateBlocked = blocked.filter(late).length;
  // Only items that wait on an agent are in the Waiting tab the footer links to; a resolved item still marked blocked is not.
  const agentN = inSet("riskwaiting", items, ctx).length;
  const hours = itemStaleAfterHours(ctx.state.project);
  const row = (it, right) => {
    const owner = ctx.person(it.agent || it.owner);
    const lane = ctx.state.lanes.find((l) => l.id === it.lane);
    return h(
      "div.qrow.rk",
      { dataset: previewDataset(it) },
      statusIcon(it.status),
      h("div", { style: "min-width:0" }, h("a.stretch", { href: ctx.itemHref(it) }, h("div.t", null, it.title)), h("div.s", null, lane ? laneDot(lane) : null, [it.id, owner?.name, waitingOnOf(it) ? tn(`wait.group.${waitingOnOf(it).kind}`) : null].filter(Boolean).join(" · "))),
      right,
    );
  };
  const blockedRight = (it) => {
    if (late(it)) return h("span.due.late", { title: it.due }, dueLabel(dueIn(it, ctx.today)));
    const n = blockImpact(it);
    if (n) return h("span.pill.red", null, tn("ov.risk.blocking", { n }));
    const since = it.blockedSince ? relTimeEl(it.blockedSince, ctx) : null;
    return since ? h("span.sub.nowrap", null, since) : null;
  };
  const staleRight = (it) => (it.updatedAt ? h("span.sub.nowrap", null, relTimeEl(it.updatedAt, ctx)) : null);
  const dueRight = (it) => h("span.due.late", { title: it.due }, dueLabel(dueIn(it, ctx.today)));
  const empty = !blocked.length && !staleOpen.length && !overdue.length;
  return h(
    mine0(ctx, items) ? "section.card.c-risk.c-w" : "section.card.c-risk",
    { "aria-labelledby": "h-risk", dataset: { homeSection: "attention" } },
    h("h3", { id: "h-risk" }, tn("ov.risk"), h("span.more", { dataset: { riskTotal: "" } }, countLink(ctx, inSet("risk", items, ctx).length, "risk"))),
    h("p.ovx-lead", null, tn("ov.risk.lead")),
    empty && !agentN ? h("p.empty-card", null, tn("ov.risk.empty")) : null,
    blocked.length
      ? h("div", { dataset: { risk: "blocked" } },
          h("h4.sub-h", null, tn("ov.risk.blocked"), h("span.mono", { dataset: { riskCount: "blocked" } }, String(blocked.length)), lateBlocked ? h("span.mono.late-n", null, `· ${tn("ov.kpi.overdue", { n: lateBlocked })}`) : null),
          blocked.slice(0, 4).map((it) => row(it, blockedRight(it))),
        )
      : null,
    overdue.length ? h("h4.sub-h", null, tn("ov.risk.overdue"), h("span.mono", null, String(overdue.length))) : null,
    overdue.slice(0, 3).map((it) => row(it, dueRight(it))),
    staleOpen.length ? h("h4.sub-h", null, tn("ov.risk.stale", { h: hours }), h("span.mono", null, String(staleOpen.length))) : null,
    staleOpen.slice(0, 3).map((it) => row(it, staleRight(it))),
    agentN === 1 ? waitingLine(ctx, inSet("riskwaiting", items, ctx)[0]) : agentN ? h("a.card-foot", { href: listHref(ctx, "riskwaiting") }, tn("ov.risk.agentOnly", { n: agentN })) : null,
  );
}

/** With one card waiting elsewhere, name it and what it waits for. */
function waitingLine(ctx, it) {
  const w = waitingOnOf(it);
  const kind = waitKind(it);
  const who = kind === "agent" ? ctx.person(it.agent || it.owner)?.name : null;
  const wait = [tn(`wait.group.${kind}`), w?.ref, w?.note, who].filter(Boolean).join(" · ");
  return h("a.card-foot", { href: ctx.itemHref(it), dataset: { waiting: it.id } }, tn("ov.risk.notYou", { title: it.title, wait }));
}

/**
 * One set of rules for the blocked tile and the risk card: every blocked item
 * (the operator's too), the blocked ones past their due date, and open items
 * past their due date that are not blocked.
 */
function riskSets(ctx, items) {
  const late = (it) => {
    const d = dueIn(it, ctx.today);
    return d != null && d < 0;
  };
  // Overdue first, then the most work held up, then the oldest block.
  const blocked = items.filter((i) => i.status === "blocked").sort((a, b) => Number(late(b)) - Number(late(a)) || comparePending(a, b, ctx.state, ctx.now));
  const overdue = items.filter((i) => OPEN.has(i.status) && i.status !== "blocked" && late(i)).sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  return { blocked, lateBlocked: blocked.filter(late).length, overdue, late };
}

const OPEN = new Set(["todo", "in_progress", "in_review", "blocked"]);
const mine0 = (ctx, items) => !items.some((it) => ctx.turn(it) === "you");

/** Progress by lane: the lane table Analytics also uses. */
function progressCard(ctx, items, sp, stale) {
  const staleN = stale.length;
  // Original plan: what was planned in this sprint, including cards that moved to another one.
  const plan = planProgress(ctx.state.items, ctx.sprint.id);
  const table = laneTable(ctx, { id: "ov", items });
  return h(
    "section.card.c-w.c-prog",
    { "aria-labelledby": "h-prog", dataset: { homeSection: "progress" } },
    h(
      "h3",
      { id: "h-prog" },
      tn("ov.prog"),
      h("a.an-jump", { href: ctx.href("analytics", null, { lane: null, tab: null }) }, tn("nav.analytics")),
      h("span.more", null, h("a.count", { href: listHref(ctx, "all") }, tn("ov.prog.items", { n: sp.total })), staleN ? h("a.stale", { href: listHref(ctx, "stale"), dataset: { stale: String(staleN) } }, tn("ov.prog.stale", { n: staleN })) : null),
    ),
    h("p.ovx-lead", null, tn("ov.prog.lead")),
    plan ? h("p.plan-line", { dataset: { planLine: "" } }, planText(ctx, plan)) : null,
    table || h("p.empty-card", null, tn("ov.prog.empty")),
  );
}

function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const kid of kids.flat()) if (kid) el.append(kid);
  return el;
}

/** Pull requests merged this sprint, the state mix, and one bar per sprint day. */
function prCard(ctx) {
  const range = sprintRange(ctx.sprint);
  const win = { start: isoDay(range.start), end: isoDay(range.end), tz: ctx.tz };
  // Same source as Analytics: repoActivity in the sprint window plus linked PRs, de-duplicated by number.
  const totals = prTotals(ctx.state, ctx.sprint.id, win);
  const byState = { ...totals.byState };
  let total = totals.total;
  const c = (s) => byState[s] || 0;
  // The merge date rule Analytics uses (collectPrRecords): mergedAt, else a pr_merged event's time, else a merged link's updated.
  const perDay = new Map();
  for (const r of collectPrRecords(ctx.state)) {
    const day = r.mergedAt ? zonedParts(r.mergedAt, ctx.tz)?.day : null;
    if (day && day >= win.start && day <= win.end) perDay.set(day, (perDay.get(day) || 0) + 1);
  }
  // A merge dated in the sprint by mergedAt counts even when its `updated` time falls outside the window.
  const mergedInSprint = [...perDay.values()].reduce((n, v) => n + v, 0);
  const missing = Math.max(0, mergedInSprint - (byState.merged || 0));
  byState.merged = (byState.merged || 0) + missing;
  total += missing;
  const todayIso = isoDay(ctx.today);
  const days = [];
  for (let i = 0; i < range.days; i++) {
    const d = addDays(range.start, i);
    const iso = isoDay(d);
    days.push({ iso, d, n: perDay.get(iso) || 0, future: iso > todayIso, today: iso === todayIso });
  }
  // Headline, peak and scale use the elapsed days only; undated linked PRs stay in the state line.
  const elapsed = days.filter((d) => !d.future);
  const max = Math.max(1, ...elapsed.map((d) => d.n));
  const peak = elapsed.reduce((best, d) => (d.n > (best?.n || 0) ? d : best), null);
  const mergedDated = elapsed.reduce((n, d) => n + d.n, 0);
  const tiles = ["draft", "open", "review", "queued", "merged", "closed"];
  return h(
    "section.card.c-h.c-deliv",
    { "aria-labelledby": "h-prs", dataset: { homeSection: "delivery" } },
    h("h3", { id: "h-prs" }, tn("ov.delivery"), h("a.an-jump", { href: ctx.href("analytics", null, { lane: null, tab: null }) }, tn("nav.analytics")), h("span.more", null, tn("s.overview.prs", { 0: total }))),
    total
      ? [
          h("div.deliv-head", null, h("span.big", null, String(mergedDated)), h("span.sub", null, tn("ov.delivery.merged"))),
          h(
            "div.minibars",
            { role: "img", "aria-label": `${tn("ov.delivery.perDay")}: ${days.filter((d) => !d.future).map((d) => `${dayLabel(d.d)} ${d.n}`).join(", ")}` },
            days.map((d) =>
              h(
                `span${d.future ? ".future" : ""}${d.today ? ".today" : ""}`,
                { title: tn("ov.delivery.tip", { day: dayLabel(d.d), n: d.n }), dataset: { n: String(d.future ? 0 : d.n), day: d.iso } },
                h("i", { style: { height: `${d.future ? 0 : Math.max(d.n ? 6 : 0, (d.n / max) * 100)}%` } }),
              ),
            ),
          ),
          h("div.minibars-x.sub", null, h("span", null, dayLabel(range.start)), peak?.n ? h("span", null, tn("ov.delivery.peak", { n: peak.n, day: dayLabel(peak.d) })) : h("span"), h("span", null, dayLabel(range.end))),
          h("dl.statline", null, tiles.map((k) => h("div", { dataset: { state: k } }, h("dt", null, tn(`ov.pr.${k}`)), h("dd", null, String(c(k)))))),
        ]
      : h("p.empty-card", null, tn("ov.delivery.empty")),
  );
}

/** Done against scope from the daily snapshots: the one chart that says whether the sprint will land. */
function trendCard(ctx, rec) {
  // Past days are the stored snapshots; today is the live count when it counts the same tasks.
  const bu = burnup(ctx.state, { start: isoDay(rec.range.start), end: isoDay(rec.range.end), live: rec.live, sprint: ctx.sprint.id });
  const pts = bu.points;
  const maxY = bu.max;
  let body;
  if (pts.length < 2) {
    body = h("p.empty-card", null, tn("ov.trend.empty"));
  } else {
    const W = 320;
    const H = 120;
    const pad = { l: 4, r: 4, t: 8, b: 4 };
    // The whole sprint is on the axis, so the plan line ends on its last day.
    const x = (date) => pad.l + (daysBetween(rec.range.start, parseDay(date)) / Math.max(1, rec.range.days - 1)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + (1 - v / maxY) * (H - pad.t - pad.b);
    const path = (key) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.date).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
    const last = pts[pts.length - 1];
    const first = pts[0];
    const end = isoDay(rec.range.end);
    // Planned: an even pace from the first recorded day to everything done on the last day.
    const span = daysBetween(parseDay(first.date), rec.range.end);
    const plan = !rec.wholeBoard && span > 0 ? Math.round(first.done + (last.total - first.done) * (daysBetween(parseDay(first.date), parseDay(last.date)) / span)) : null;
    const gap = plan == null ? 0 : last.done - plan;
    const vars = { n: nf(Math.abs(gap)), done: nf(last.done), total: nf(last.total), plan: nf(plan ?? 0), end: dayLabel(rec.range.end), day: dayLabel(parseDay(last.date)) };
    const say = plan == null ? tn("ov.trend.caption", vars) : tn(gap < 0 ? "ov.trend.under" : gap > 0 ? "ov.trend.over" : "ov.trend.even", vars);
    const chart = svg(
      "svg",
      { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", class: "trend-svg", "aria-hidden": "true" },
      svg("line", { x1: pad.l, x2: W - pad.r, y1: y(0), y2: y(0), class: "ax" }),
      svg("path", { d: path("total"), class: "scope" }),
      plan == null ? null : svg("line", { x1: x(first.date), y1: y(first.done), x2: x(end), y2: y(last.total), class: "plan" }),
      svg("path", { d: path("done"), class: "done" }),
      ...pts.map((p) => svg("circle", { cx: x(p.date), cy: y(p.done), r: 2.5, class: "dot" }, svg("title", {}, document.createTextNode(`${dayLabel(parseDay(p.date))}: ${p.done} / ${p.total}`)))),
    );
    const grew = last.total > first.total;
    body = [
      rec.wholeBoard ? h("p.ovx-lead", null, tn("ov.moved.wholeBoard")) : null,
      h("p.trend-cap", null, h("b", { dataset: { trendSay: "" } }, say), grew ? h("span.sub", null, " ", tn("ov.trend.grew", { from: first.total, to: last.total, day: dayLabel(parseDay(first.date)) })) : null),
      h("div.trend", { role: "img", "aria-label": pts.map((p) => `${dayLabel(parseDay(p.date))}: ${tn("s.tour.of", { 0: p.done, 1: p.total })}`).join("; ") }, chart),
      h("div.minibars-x.sub", null, h("span", null, dayLabel(rec.range.start)), h("span", null, dayLabel(rec.range.end))),
      h("div.legend", { "aria-hidden": "true" }, h("span", null, h("i.ln.done"), tn("ov.trend.done")), plan == null ? null : h("span", null, h("i.ln.plan"), tn("ov.trend.plan")), h("span", null, h("i.ln.scope"), tn("ov.trend.scope"))),
    ];
  }
  return h("section.card.c-h.c-trend", { "aria-labelledby": "h-trend", dataset: { homeSection: "trend" } }, h("h3", { id: "h-trend" }, tn("ov.trend")), body);
}

function calendarCard(ctx, r) {
  const sprint = ctx.sprint;
  const ms = (ctx.state.milestones || []).filter((m) => m.sprint === sprint.id);
  const msDays = new Set(ms.map((m) => m.date));
  const off = new Set(sprint.offDays || []);
  const todayIso = isoDay(ctx.today);
  const keyIso = sprint.keyDate?.date;

  const cells = [];
  for (let i = 0; i < r.days; i++) {
    const d = addDays(r.start, i);
    const iso = isoDay(d);
    const cls = [
      iso < todayIso ? "past" : "",
      iso === todayIso ? "today" : "",
      off.has(iso) ? "off" : "",
      iso === keyIso ? "big-ms" : msDays.has(iso) ? "ms" : "",
    ].filter(Boolean);
    const label = [fmtDay(d), iso === todayIso ? tn("time.today") : "", off.has(iso) ? tn("cal.dayOff") : "", ms.filter((m) => m.date === iso).map((m) => m.title).join(", ")].filter(Boolean).join(" · ");
    cells.push(h(`div${cls.length ? "." + cls.join(".") : ""}`, { title: label, role: "listitem", "aria-label": label }, String(d.getUTCDate())));
  }

  const upcoming = ms
    .filter((m) => ctx.readOnly || m.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-cal", dataset: { homeSection: "calendar" } },
    h("h3", { id: "h-cal" }, tn("ov.cal"), h("span.more", null, `${fmtDay(r.start)} – ${fmtDay(r.end)} · ${tc("count.week", r.weeks.length)}`)),
    h("div.strip", { role: "list", "aria-label": tn("ov.cal.days"), style: { gridTemplateColumns: `repeat(${r.days},minmax(0,1fr))` } }, cells),
    h(
      "div.weeks",
      { style: { gridTemplateColumns: r.weeks.map((w) => `${w.days}fr`).join(" ") } },
      r.weeks.map((w) => h("div", { title: sprint.weeks?.[w.index] || "" }, h("b", null, tn("ov.cal.week", { n: w.index + 1 })))),
    ),
    upcoming.length
      ? h(
          "div",
          { style: "margin-top:12px;border-top:1px solid var(--edge)" },
          upcoming.map((m) => {
            const item = ctx.state.items.find((i) => i.milestone === m.id);
            const days = daysBetween(ctx.today, parseDay(m.date));
            const isKey = m.date === keyIso || m.major;
            const title = item ? h("a.stretch", { href: ctx.itemHref(item) }, h("div.t", null, m.title)) : h("div.t", null, m.title);
            return h(
              `div.qrow${isKey ? "" : ".plain"}`,
              null,
              h("span.mono", { style: isKey ? "color:var(--signal)" : "color:var(--mute)" }, String(parseDay(m.date).getUTCDate()).padStart(2, "0")),
              h("div", { style: "min-width:0" }, title),
              h(`span.pill${isKey ? ".sig" : ""}`, null, days < 0 ? "done" : dueLabel(days)),
            );
          }),
        )
      : null,
  );
}

function feedCard(ctx) {
  // The same entries as the Log. Only the last three days: old entries make an active board look abandoned.
  const all = auditEntries(ctx.state, { tz: ctx.tz });
  const since = ctx.now.getTime() - 3 * 86400000;
  const feed = all.filter((a) => !(Date.parse(a.at) < since)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 6);
  return h(
    feed.length ? "section.card.c-h.feed" : "section.card.c-w.slim.feed",
    { "aria-labelledby": "h-latest", dataset: { homeSection: "latest" } },
    h("h3", { id: "h-latest" }, tn("ov.latest"), h("a.more", { href: ctx.href("log", null, {}) }, tn("ov.latest.log"))),
    feed.length
      ? feed.map((a) => {
          const p = ctx.person(a.who);
          const it = ctx.item(a.items[0]);
          return h(
            "div.fe",
            null,
            avatar(p || { initials: whoName(ctx, a.who).slice(0, 1).toUpperCase() }),
            h("p", null, it ? h("a.iid", { href: ctx.itemHref(it) }, it.id) : null, h("b", { style: "font-weight:500" }, whoName(ctx, a.who)), " ", a.text),
            agoTime(a.at, ctx),
          );
        })
      : h("p.empty-card", null, all.length ? tn("ov.latest.quiet") : tn("ov.latest.empty")),
  );
}

// ---------- home sections ----------

const MOVING = new Set(["in_progress", "in_review"]);

function doingCard(ctx, items) {
  // Items that wait on the operator are already in the decision queue: count them, do not list them twice.
  const withYou = items.filter((i) => MOVING.has(i.status) && ctx.turn(i) === "you").length;
  const moving = items
    .filter((i) => MOVING.has(i.status) && ctx.turn(i) !== "you")
    .sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")) || a.id.localeCompare(b.id));
  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-doing", dataset: { homeSection: "doing" } },
    h("h3", { id: "h-doing" }, tn("ov.doing"), h("span.more", null, withYou ? tn("ov.doing.count", { n: moving.length, you: withYou }) : String(moving.length))),
    moving.length
      ? moving.slice(0, 6).map((it) => {
          const owner = ctx.person(it.agent || it.owner);
          const lane = ctx.state.lanes.find((l) => l.id === it.lane);
          const when = it.updatedAt ? relTimeEl(it.updatedAt, ctx) : null;
          return h(
            "div.qrow",
            { dataset: previewDataset(it) },
            statusIcon(it.status),
            h("div", { style: "min-width:0" }, h("a.stretch", { href: ctx.itemHref(it) }, h("div.t", null, it.title)), h("div.s", null, lane ? laneDot(lane) : null, [it.id, owner?.name].filter(Boolean).join(" · "))),
            when ? h("span.sub.nowrap", null, when) : h("span.pill", null, tn(`ov.status.${it.status}`)),
          );
        })
      : h("p.empty-card", null, tn("ov.doing.empty")),
    moving.length > 6 ? h("a.card-foot", { href: listHref(ctx, "moving") }, tn("counts.allMoving", { n: inSet("moving", items, ctx).length })) : null,
  );
}

function groupCard(ctx, items) {
  const groups = new Map();
  for (const it of items) {
    if (!it.group) continue;
    if (!groups.has(it.group)) groups.set(it.group, []);
    groups.get(it.group).push(it);
  }
  if (!groups.size) return null;
  const pct = (x, t) => `${Math.round((x / (t || 1)) * 100)}%`;
  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-groups", dataset: { homeSection: "groups" } },
    h("h3", { id: "h-groups" }, tn("ov.groups"), h("span.more", null, String(groups.size))),
    h("p.ovx-lead", null, tn("ov.groups.lead")),
    h(
      "div.lanes",
      null,
      [...groups.keys()].map((id) => {
        // The same membership the group filter uses, so the count is the length of the list it opens.
        const list = items.filter((i) => underAgent(i, id));
        const c = (s) => list.filter((i) => i.status === s).length;
        const gp = sprintProgress(list);
        const seg = (s, color) => (c(s) ? h("i", { style: { width: pct(c(s), gp.total), background: color } }) : null);
        const name = ctx.person(id)?.name || id;
        const open = list.filter(isOpen).length;
        const you = list.filter((i) => ctx.turn(i) === "you").length;
        return h(
          "div.lane-row",
          { dataset: { group: id } },
          h(
            "a.lrow",
            { href: listHref(ctx, "work", { agent: id }), "aria-label": `${name}: ${tn("counts.open", { n: open })}` },
            h("span.nm", null, name),
            h("span.mix", { "aria-hidden": "true" }, seg("done", "var(--green)"), seg("in_review", "var(--violet)"), seg("in_progress", "var(--blue)"), seg("blocked", "var(--red)")),
            h("span.mono.sub.n", { style: "text-align:right" }, String(open)),
          ),
          you ? h("a.foryou.mono", { href: listHref(ctx, null, { agent: id }), title: tn("counts.forYou"), "aria-label": `${name}, ${tn("counts.forYou.n", { n: you })}` }, String(you)) : null,
        );
      }),
    ),
  );
}

function goalsCard(ctx) {
  const goals = ctx.state.goals || [];
  if (!goals.length) return null;
  const met = goals.filter((g) => g.status === "achieved").length;
  const risk = goals.filter((g) => g.status === "at_risk" || g.status === "behind").length;
  const measured = goals.map((g) => g.updatedAt).filter(Boolean).sort().at(-1);
  return h(
    "section.card.c-goals",
    { "aria-labelledby": "h-home-goals", dataset: { homeSection: "goals" } },
    h("h3", { id: "h-home-goals" }, tn("ov.goals"), h("a.more", { href: ctx.href("goals", null, { lane: null, tab: null }) }, tn("ov.goals.all", { n: goals.length }))),
    h("p.ovx-lead", null, [tn("ov.goals.summary", { met, total: goals.length, risk }), measured ? tn("gs.measured", { time: absTime(measured, ctx.tz, getLocale()) }) : null].filter(Boolean).join(" · ")),
    goalsCompact([...goals].sort((a, b) => (GOAL_ORDER[a.status] ?? 2) - (GOAL_ORDER[b.status] ?? 2)).slice(0, 6)),
  );
}

function modelsCard(ctx) {
  if (!hasModels(ctx.state)) return null;
  const sum = modelsSummary(ctx.state, usageWindow(ctx));
  const lines = [];
  if (sum.providers) {
    lines.push(tn("overview.models.providers", { connected: sum.counts.connected, total: sum.providers }));
    const flags = [];
    if (sum.counts.limited) flags.push(["limited", tn("overview.models.limited", { n: sum.counts.limited })]);
    if (sum.counts.disabled) flags.push(["disabled", tn("overview.models.disabled", { n: sum.counts.disabled })]);
    if (sum.counts.not_configured) flags.push(["not_configured", tn("overview.models.notConfigured", { n: sum.counts.not_configured })]);
    if (flags.length) lines.push(h("span.mdl-flags", null, flags.map(([k, text]) => h(`span.pill.${k === "limited" ? "amb" : k === "disabled" ? "red" : "mut"}`, { dataset: { status: k } }, text))));
  }
  lines.push(sum.have ? tn("overview.models.runs", { n: sum.runs7 }) : tn("overview.models.noUsage"));
  if (sum.have && sum.idle) lines.push(h("span.pill.amb", { dataset: { idle: "count" } }, tn("overview.models.idle", { n: sum.idle })));
  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-home-models", dataset: { homeSection: "models" } },
    h("h3", { id: "h-home-models" }, tn("overview.models"), h("a.more", { href: ctx.href("models", null, { lane: null, tab: null }) }, tn("overview.models.open"))),
    h("div.mdl-sum", null, lines.map((line) => h("p", null, line))),
  );
}

/** A home panel keeps its full text, but long ones start clamped with a Show all toggle. */
function homePanel(panel, ctx) {
  const card = panelCard(panel, { ctx });
  card.classList.add("clamp");
  const btn = h(
    "button.textbtn.clamp-btn",
    {
      type: "button",
      "aria-expanded": "false",
      onclick: () => {
        const open = card.classList.toggle("open");
        btn.setAttribute("aria-expanded", open ? "true" : "false");
        btn.textContent = open ? tn("ov.panel.less") : tn("ov.panel.more");
      },
    },
    tn("ov.panel.more"),
  );
  card.append(btn);
  // Short panels need no toggle: measure once the card is laid out.
  requestAnimationFrame(() => {
    if (card.isConnected && card.scrollHeight <= card.clientHeight + 4) {
      card.classList.remove("clamp");
      btn.remove();
    }
  });
  return card;
}

/** Compact: the rest of the Overview behind one control, closed until the viewer asks. */
function moreSection(ctx, cards) {
  return h(
    "details.ovx-more",
    { dataset: { homeMore: "true" } },
    h("summary", null, tn("ov.more")),
    h("div.ovx-grid", { dataset: { homeSecondary: "true" } }, ...cards),
    h("div.ovx-density", null, h("button.btn.ghost", { type: "button", dataset: { density: "full" }, onclick: () => ctx.setDensity("full") }, tn("ov.density.full"))),
  );
}

/** Full: the way back to compact, shown only when the viewer can change it. */
function densityToggle(ctx) {
  return h("div.ovx-density", null, h("button.btn.ghost", { type: "button", dataset: { density: "compact" }, onclick: () => ctx.setDensity("compact") }, tn("ov.density.compact")));
}
