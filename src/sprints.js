// Sprint switching and operator requests. Pure: nothing here writes the board.
//
// A sprint's role comes from the board's `currentSprint`, which the agents own:
// an earlier start is "past", a later one is "planned". Both are read-only here.
// New sprints and new projects are requests in the answers export; the
// coordinator adds them to the board data and republishes.

import { addDays, isoDay, nowFor, sprintRange } from "./model.js";
import { t } from "./i18n.js";

const ID = /^[A-Za-z0-9._-]{1,64}$/;

const MONTHS = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  es: ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"],
};

const byStart = (a, b) => String(a.start || "").localeCompare(String(b.start || "")) || String(a.id).localeCompare(String(b.id));

/** A short name for the month a card moved from or to: "diciembre" / "December" for a month sprint, else the sprint's own name. */
export function sprintShortName(sprint, locale = "en") {
  if (!sprint) return "";
  if (sprint.length === "month" && /^\d{4}-\d{2}/.test(sprint.start || "")) {
    const name = monthName(locale, Number(sprint.start.slice(5, 7)) - 1);
    return locale === "es" ? name.toLowerCase() : name;
  }
  return sprint.name || sprint.id;
}

/** "current", "past" or "planned", relative to the board's currentSprint. No current sprint: everything is past. */
export function sprintRole(sprint, state) {
  if (!sprint) return "past";
  if (sprint.id === state?.currentSprint) return "current";
  const cur = (state?.sprints || []).find((s) => s.id === state?.currentSprint);
  if (!cur) return "past";
  // Start date alone: a sprint that starts the same day as the current one is not planned.
  return String(sprint.start || "") > String(cur.start || "") ? "planned" : "past";
}

/** Today as YYYY-MM-DD in the project's time zone (UTC when it has none or it is not valid). */
export function localDay(state, now = nowFor(state)) {
  const tz = state?.project?.timezone || "UTC";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return isoDay(now);
  }
}

/**
 * The sprint a viewer lands on: the one whose date range contains today in the project's time zone
 * (the latest start when ranges overlap), else the board's `currentSprint`, else the first sprint.
 * It only picks what is in view. Which sprint is writable stays `currentSprint`.
 */
export function defaultSprintId(state, now = nowFor(state)) {
  const list = [...(state?.sprints || [])].filter((s) => s?.start).sort(byStart);
  const day = localDay(state, now);
  let hit = null;
  for (const s of list) {
    const r = sprintRange(s);
    if (isoDay(r.start) <= day && day <= isoDay(r.end)) hit = s;
  }
  if (hit) return hit.id;
  if ((state?.sprints || []).some((s) => s.id === state?.currentSprint)) return state.currentSprint;
  return state?.sprints?.[0]?.id ?? null;
}

/** The `?sprint=` value for a link to `id`: null for the default sprint, which needs no parameter. */
export function sprintParamFor(state, id) {
  return id === defaultSprintId(state) ? null : id;
}

/** Every sprint in date order, for the month selector. */
export function sprintOptions(state) {
  return [...(state?.sprints || [])].sort(byStart);
}

/**
 * What the header switcher shows: the sprint before the current one, the current one,
 * the next planned one, and the sprint in view, in date order. `hidden` counts the rest
 * (they stay one click away in Sprint settings).
 */
export function sprintChoices(state, viewedId) {
  const list = [...(state?.sprints || [])].sort(byStart);
  const cur = list.findIndex((s) => s.id === state?.currentSprint);
  const keep = new Set();
  if (cur >= 0) {
    for (const i of [cur - 1, cur, cur + 1]) if (list[i]) keep.add(list[i].id);
    // Nothing planned yet: show one more past sprint instead.
    for (let i = cur - 2; i >= 0 && keep.size < 3; i -= 1) keep.add(list[i].id);
  } else {
    for (const s of list.slice(-3)) keep.add(s.id);
  }
  if (viewedId && list.some((s) => s.id === viewedId)) {
    if (!keep.has(viewedId) && keep.size >= 3) {
      // Make room by dropping the oldest past sprint, never the current one.
      const oldest = list.find((s) => keep.has(s.id) && s.id !== state?.currentSprint);
      if (oldest) keep.delete(oldest.id);
    }
    keep.add(viewedId);
  }
  const shown = list
    .filter((s) => keep.has(s.id))
    .map((sprint) => ({ sprint, role: sprintRole(sprint, state), viewed: sprint.id === viewedId }));
  return { shown, hidden: list.length - shown.length };
}

function monthName(locale, month) {
  return (MONTHS[locale] || MONTHS.en)[month];
}

/**
 * A suggested next sprint: the day after the latest sprint ends, with its length.
 * A month-long sprint is named after its month ("Enero 2027"); its id swaps the
 * year-month in the latest id when there is one, else `sprint-<start>`.
 */
export function nextSprintDraft(state, locale = "en") {
  const list = [...(state?.sprints || [])].filter((s) => s?.start).sort(byStart);
  const last = list[list.length - 1];
  const ids = new Set(list.map((s) => s.id));
  const length = last ? last.length : "month";
  let startDay;
  if (last) startDay = addDays(sprintRange(last).end, 1);
  else {
    const now = new Date();
    startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  }
  const start = isoDay(startDay);
  const ym = start.slice(0, 7);
  let id = last && length === "month" && /\d{4}-\d{2}/.test(last.id) ? last.id.replace(/\d{4}-\d{2}/, ym) : `sprint-${start}`;
  for (let n = 2; ids.has(id); n += 1) id = `sprint-${start}-${n}`;
  const name = length === "month"
    ? `${monthName(locale, startDay.getUTCMonth())} ${startDay.getUTCFullYear()}`
    : locale === "es" ? `Sprint del ${start}` : `Sprint from ${start}`;
  return { id, name, start, length };
}

/** Lowercase ascii id from a name: "Café Norte" -> "cafe-norte". */
export function slugId(name) {
  return String(name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/** Localized sprint field errors (the same rules as validateSprint in model.js). */
export function sprintErrors(s) {
  const errors = [];
  if (!s || typeof s !== "object") return [t("req.err.missing")];
  if (!String(s.name || "").trim()) errors.push(t("req.err.name"));
  if (String(s.name || "").length > 60) errors.push(t("req.err.nameLong"));
  if (!(s.length === "month" || (Number.isInteger(s.length) && s.length >= 1 && s.length <= 8))) errors.push(t("req.err.length"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.start || "")) errors.push(t("req.err.start"));
  if (s.keyDate?.date && !/^\d{4}-\d{2}-\d{2}$/.test(s.keyDate.date)) errors.push(t("req.err.keyDate"));
  return errors;
}

function pendingSame(state, type, id) {
  const sprintIds = new Set((state?.sprints || []).map((s) => s.id));
  return (state?.requests || []).some((r) => r?.type === type && (type === "sprint" ? r.sprint?.id === id && !sprintIds.has(id) : r.project?.id === id));
}

/** Why a request cannot be sent, or null. `projectIds` are the projects this page knows. Messages follow the board language. */
export function requestRefusal(input, state, projectIds = []) {
  if (input?.type === "sprint") {
    const s = input.sprint || {};
    const errors = sprintErrors(s);
    if (errors.length) return errors.join(" ");
    if (!ID.test(s.id || "")) return t("req.err.id");
    if ((state?.sprints || []).some((x) => x.id === s.id)) return t("req.err.sprintExists", { id: s.id });
    const cur = (state?.sprints || []).find((x) => x.id === state?.currentSprint);
    if (cur && !(String(s.start) > String(cur.start))) return t("req.err.startAfter", { name: cur.name });
    if (pendingSame(state, "sprint", s.id)) return t("req.err.pending", { id: s.id });
    return null;
  }
  if (input?.type === "project") {
    const p = input.project || {};
    if (!String(p.name || "").trim()) return t("req.err.name");
    if (String(p.name).length > 60) return t("req.err.nameLong");
    if (!ID.test(p.id || "")) return t("req.err.id");
    if (projectIds.includes(p.id)) return t("req.err.projectExists", { id: p.id });
    if (pendingSame(state, "project", p.id)) return t("req.err.pending", { id: p.id });
    return null;
  }
  return t("req.err.type");
}

/** The viewer's requests, newest first, each with `done` once the data carries it. */
export function pendingRequests(state, projectIds = []) {
  const sprintIds = new Set((state?.sprints || []).map((s) => s.id));
  return [...(state?.requests || [])]
    .map((r) => ({ ...r, done: r.type === "sprint" ? sprintIds.has(r.sprint?.id) : r.type === "project" ? projectIds.includes(r.project?.id) : false }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

/**
 * A project's remembered filters and sprint, checked against its board now.
 * Unknown sprints and lanes are dropped; the default sprint needs no parameter.
 */
export function rememberedView(saved, state) {
  const out = { sprint: null, lane: null, agent: null, rigor: null };
  if (!saved || typeof saved !== "object") return out;
  if (saved.sprint && saved.sprint !== defaultSprintId(state) && (state?.sprints || []).some((s) => s.id === saved.sprint)) out.sprint = saved.sprint;
  if (saved.lane && (state?.lanes || []).some((l) => l.id === saved.lane)) out.lane = saved.lane;
  if (typeof saved.agent === "string" && saved.agent) out.agent = saved.agent;
  if (typeof saved.rigor === "string" && saved.rigor) out.rigor = saved.rigor;
  return out;
}
