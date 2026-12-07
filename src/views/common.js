import { h, icon } from "../h.js";
import { getLocale } from "../i18n.js";
import { LINK_STATES, STATUSES, fmtDay, safeColor, sprintRange } from "../model.js";
import { absTime, relTime } from "../reltime.js";

export function face(person, cls = "face") {
  const p = person || { initials: "?", color: "#6b7280", name: "Unknown" };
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

export function statusIcon(status) {
  return h(`span.ico.s-${status in STATUSES ? status : "todo"}`, null, icon(status in STATUSES ? status : "todo"));
}

const STATUS_PILL = { todo: "mut", in_progress: "sig", in_review: "vio", blocked: "red", done: "grn" };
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

/** Read-only banner when a past sprint is in view. */
export function sprintBanner(ctx) {
  if (!ctx.readOnly) return null;
  const r = sprintRange(ctx.sprint);
  const cur = ctx.state.sprints.find((s) => s.id === ctx.state.currentSprint);
  return h(
    "div.banner",
    { role: "status" },
    icon("lock"),
    h("span", null, h("b", null, ctx.sprint.name), ` · ${fmtDay(r.start)} – ${fmtDay(r.end)} · read-only`),
    h("a", { href: ctx.href(ctx.route.view, null, { sprint: null }) }, `Back to ${cur?.name || "current sprint"}`),
  );
}

/**
 * A `<time>` that reads relative to the board's clock ("5 min ago", "hace 3 h",
 * "in 1 day") with the absolute date and time as its tooltip. `data-rel` marks it
 * for the 60-second refresh in app.js. Null when the value is not a date.
 */
export function relTimeEl(iso, ctx) {
  const locale = getLocale();
  const text = relTime(iso, ctx.now, locale);
  if (!text) return null;
  return h("time", { datetime: iso, title: absTime(iso, ctx.tz, locale), dataset: { rel: iso } }, text);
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

export function dueLabel(days) {
  if (days == null) return null;
  if (days < 0) return `${-days}d late`;
  if (days === 0) return "today";
  return `${days}d`;
}
