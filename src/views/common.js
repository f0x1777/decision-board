import { h, icon } from "../h.js";
import { getLocale, t } from "../i18n.js";
import { ACTION_TYPES, ISSUE_ORDER, LINK_STATES, STATUSES, fmtDay, issueCoverage, safeColor, sprintRange, workCounts } from "../model.js";
import { absTime, relTime } from "../reltime.js";
import { movedFrom } from "../plan.js";
import { sprintParamFor, sprintRole, sprintShortName } from "../sprints.js";

export function face(person, cls = "face") {
  const p = person || { initials: "?", color: "#6b7280", name: t("s.common.unknown") };
  return h(`span.${cls.split(" ").join(".")}`, { style: swatch(p.color), "aria-hidden": "true" }, p.initials || (p.name || "?").slice(0, 2).toUpperCase());
}

/** "ink" follows the theme (dark face in light mode, light face in dark mode). */
export function swatch(color) {
  if (color == null || String(color).trim() === "" || String(color).trim().toLowerCase() === "ink") {
    return { background: "var(--ink)", color: "var(--panel)" };
  }
  return { background: safeColor(color) };
}

export function avatar(person) {
  return h("span.av", { style: swatch(person?.color), "aria-hidden": "true" }, person?.initials || "?");
}

const KIND_ICON = { confirm: ["confirm", "exact"], decision: ["decision", "dec"], task: ["you", "op"] };

/** Icon for an inbox row: what kind of ask, or a status mark when it is not your turn. */
export function kindIcon(item, turn) {
  if (turn === "you") {
    const [name, cls] = KIND_ICON[item.kind] || KIND_ICON.task;
    return h(`span.ico.${cls}`, null, icon(name));
  }
  if (turn === "resolved") return h("span.ico.s-done", null, icon("done"));
  return h("span.ico.wait", null, icon("wait"));
}

const ACTION_ICON = { answer: "decision", confirm: "confirm", do: "you" };

/** Which action type the "needs you" lists are filtered to. null shows every type. */
let actionFilter = null;
export const getActionFilter = () => actionFilter;
export function setActionFilter(type) {
  actionFilter = ACTION_TYPES.includes(type) ? type : null;
}

/** Colored pill with icon and text: what this card asks of the operator. Null when it asks nothing. */
export function actionBadge(type) {
  if (!ACTION_TYPES.includes(type)) return null;
  return h(`span.act.act-${type}`, { dataset: { act: type } }, icon(ACTION_ICON[type]), t(`act.${type}`));
}

/** "3 for you: 2 to answer · 1 to confirm". Empty string when nothing is waiting. */
export function actionSummary(counts) {
  if (!counts?.total) return "";
  const parts = ACTION_TYPES.filter((type) => counts[type]).map((type) => t(`act.${type}.count`, { n: counts[type] }));
  return t("act.summary", { n: counts.total, parts: parts.join(" · ") });
}

/** Filter chips by action type. `counts` is from actionCounts(); `redraw` re-renders the view. */
export function actionChips(counts, redraw) {
  if (!counts?.total && !actionFilter) return null;
  const pick = (type) => () => {
    setActionFilter(type);
    redraw();
  };
  const chip = (type, label, n) =>
    h(
      `button.actchip${type ? `.act-${type}` : ""}`,
      { type: "button", "aria-pressed": actionFilter === type ? "true" : "false", dataset: { actFilter: type || "all" }, onclick: pick(type) },
      type ? icon(ACTION_ICON[type]) : null,
      label,
      h("span.n", null, String(n)),
    );
  return h(
    "div.actchips",
    { role: "group", "aria-label": t("act.filter") },
    chip(null, t("act.all"), counts?.total || 0),
    ACTION_TYPES.filter((type) => counts?.[type] || actionFilter === type).map((type) => chip(type, t(`act.${type}`), counts?.[type] || 0)),
  );
}

export function statusIcon(status) {
  return h(`span.ico.s-${status in STATUSES ? status : "todo"}`, null, icon(status in STATUSES ? status : "todo"));
}

const STATUS_PILL = { todo: "mut", in_progress: "sig", in_review: "vio", blocked: "red", done: "grn", cancelled: "cancelled" };
export function statusPill(status) {
  return h(`span.pill.${STATUS_PILL[status] || "mut"}`, null, STATUSES[status] || status);
}

const LINK_PILL = { open: "grn", draft: "mut", review: "sig", queued: "amb", merged: "vio", closed: "red" };
export function linkPill(state) {
  return h(`span.pill.${LINK_PILL[state] || "mut"}`, null, LINK_STATES[state] || state);
}

export function laneDot(lane) {
  return h("span.dot", { style: { background: safeColor(lane?.color) }, "aria-hidden": "true" });
}

/** Top bar of a view. */
export function topbar(title, crumb, ...right) {
  return h("div.top", null, h("h1", null, title), crumb ? h("span.crumb", null, `· ${crumb}`) : null, h("span.sp"), ...right);
}

/** "Dec 14" in English, "14 dic" in Spanish (calendar days, UTC). */
export function shortDay(d) {
  if (getLocale() === "en") return fmtDay(d);
  try {
    return new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", day: "numeric", month: "short" }).format(d).replace(/\.$/, "");
  } catch {
    return fmtDay(d);
  }
}

/** Banner when a past or planned sprint is in view: both are read-only, agents write to the current one. */
export function sprintBanner(ctx) {
  if (!ctx.readOnly) return null;
  const r = sprintRange(ctx.sprint);
  const cur = ctx.state.sprints.find((s) => s.id === ctx.state.currentSprint);
  const planned = sprintRole(ctx.sprint, ctx.state) === "planned";
  const curName = cur?.name || t("banner.currentSprint");
  const view = ctx.route.view === "needs" ? "overview" : ctx.route.view;
  return h(
    "div.banner",
    { role: "status", dataset: { sprintBanner: planned ? "planned" : "past" } },
    icon("lock"),
    h(
      "span",
      null,
      h("b", null, t(planned ? "banner.planned" : "banner.past")),
      ` · ${ctx.sprint.name} · ${shortDay(r.start)} – ${shortDay(r.end)} · `,
      planned ? t("banner.plannedNote", { name: curName }) : t("banner.readOnly"),
    ),
    h("a", { href: ctx.href(view, null, { sprint: cur ? sprintParamFor(ctx.state, cur.id) : null }) }, t("banner.back", { name: curName })),
  );
}

/**
 * A `<time>` that reads relative to the board's clock ("5 min ago", "hace 3 h",
 * "in 1 day") with the absolute date and time as its tooltip. `data-rel` marks it
 * for the 60-second refresh in app.js. Null when the value is not a date.
 */
export function relTimeEl(iso, ctx, { future = false, abs = true } = {}) {
  const locale = getLocale();
  const text = relTime(iso, ctx.now, locale, { past: !future });
  if (!text) return null;
  const full = absTime(iso, ctx.tz, locale);
  const el = h("time", { datetime: iso, title: full, dataset: future ? { rel: iso, relFuture: "1" } : { rel: iso } }, text);
  // `abs` keeps the exact time on the page too: a hover tooltip does not exist on a phone.
  return abs && full ? h("span.reltime-abs", null, el, h("span.abs", null, ` (${full})`)) : el;
}

export const agoTime = relTimeEl;

/**
 * Turn a button into its own confirm. The first press rewrites the label;
 * the second runs `commit`. Clicking elsewhere or pressing Escape restores it.
 */
export function confirmInPlace(btn, { prompt, commit }) {
  if (btn.dataset.armed !== "1") {
    const previous = btn.textContent;
    btn.dataset.armed = "1";
    btn.classList.add("confirming");
    btn.textContent = prompt;
    const onClick = (ev) => {
      if (ev.target === btn || btn.contains(ev.target)) return;
      restore();
    };
    const onKey = (ev) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      restore();
    };
    function restore() {
      delete btn.dataset.armed;
      btn.classList.remove("confirming");
      btn.textContent = previous;
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey, true);
    }
    btn._restoreTwoStep = restore;
    setTimeout(() => {
      document.addEventListener("click", onClick, true);
      document.addEventListener("keydown", onKey, true);
    }, 0);
    return;
  }
  btn._restoreTwoStep?.();
  commit();
}

/** A calendar day (YYYY-MM-DD) in the board's language: "Dec 12, 2026" or "12 dic 2026". */
export function dayHeading(iso, { year = true } = {}) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(getLocale() === "es" ? "es" : "en-US", { timeZone: "UTC", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }).format(d).replace(/\./g, "");
  } catch {
    return iso;
  }
}

export function dueLabel(days) {
  if (days == null) return null;
  if (days < 0) return t("due.late", { n: -days });
  if (days === 0) return t("time.today");
  return `${days}d`;
}

/** "3 closed, 1 merged PR, 2 no PR": the non-empty issue buckets in words. */
export function issueDetail(cov) {
  return ISSUE_ORDER.filter((key) => cov.counts[key]).map((key) => t(`rm.iss.${key}`, { n: cov.counts[key] })).join(", ");
}

/**
 * Issue coverage of one item or a group: a stacked bar (closed, merged PR, open PR; the empty
 * rest is issues with no pull request) and "N issues · M no PR". Null when there are no issue links.
 * `compact` keeps a short bar and "resolved/total" for item rows, where resolved is closed or with a merged PR.
 */
export function issueBar(items, name, { compact = false } = {}) {
  const cov = issueCoverage(items);
  if (!cov.total) return null;
  const c = cov.counts;
  return h(
    `div.iss-prog${compact ? ".compact" : ""}`,
    {
      role: "img",
      "aria-label": t("rm.issuesAria", { name, total: cov.total, detail: issueDetail(cov) }),
      title: issueDetail(cov),
      dataset: { total: String(cov.total), closed: String(c.closed), merged: String(c.merged), inPr: String(c.in_pr), noPr: String(c.no_pr) },
    },
    h(
      "span.iss-bar",
      { "aria-hidden": "true" },
      ISSUE_ORDER.filter((key) => c[key]).map((key) => h("i", { dataset: { iss: key }, style: { flexGrow: String(c[key]) } })),
    ),
    compact ? icon("issue") : null,
    h(
      "span.rm-ptxt",
      { "aria-hidden": "true" },
      compact ? t("rm.issuesShort", { done: c.closed + c.merged, total: cov.total }) : t("rm.issuesText", { total: cov.total, no_pr: c.no_pr }),
    ),
  );
}

/** "7/8 merged" with the PR icon, next to the issue count: pull requests and issues are counted apart. */
export function prCount(item) {
  const { merged, total } = workCounts(item).prs;
  if (!total) return null;
  const full = t("rm.prsLabel", { merged, total });
  return h(
    `span.wk-pr${merged === total ? ".all" : ""}`,
    { role: "img", "aria-label": full, title: full, dataset: { merged: String(merged), total: String(total) } },
    icon("pr"),
    h("span", { "aria-hidden": "true" }, t("rm.prsShort", { merged, total })),
  );
}

/** "PRs 7/8 merged · Issues 2/7 resolved" for a detail header. Empty when nothing is linked. */
export function workLine(item) {
  const w = workCounts(item);
  return [w.prs.total ? t("rm.prsLabel", w.prs) : "", w.issues.total ? t("rm.issuesLabel", { done: w.issues.resolved, total: w.issues.total }) : ""].filter(Boolean).join(" · ");
}

/** "Plan original: X de N (Y%) · Movidas a enero: M · Hecho sobre lo que quedó: Z/(N−M) (W%)", or null when nothing moved out. */
export function planText(ctx, plan) {
  if (!plan) return null;
  const to = plan.movedTo.map((id) => sprintShortName(ctx.state.sprints.find((s) => s.id === id), getLocale()) || id).join(", ");
  return t("plan.line", { done: plan.done, planned: plan.planned, pct: plan.pct, to, moved: plan.moved, keptDone: plan.keptDone, kept: plan.kept, keptPct: plan.keptPct });
}

/** The same numbers for one lane, short enough for a table cell. */
export function planLaneText(plan) {
  return plan ? t("plan.lane", { done: plan.done, planned: plan.planned, moved: plan.moved, keptDone: plan.keptDone, kept: plan.kept, keptPct: plan.keptPct }) : null;
}

/** "viene de diciembre": the pill on a card that moved in from another sprint. Null for a card that did not move. */
export function fromPill(ctx, it) {
  const from = movedFrom(it);
  if (!from) return null;
  const name = sprintShortName(ctx.state.sprints.find((s) => s.id === from), getLocale()) || from;
  return h("span.pill.vio.from", { dataset: { plannedFrom: from }, title: t("plan.fromHint", { name }) }, t("plan.from", { name }));
}
