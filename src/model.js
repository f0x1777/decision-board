// Pure derivations over the resolved board state. No DOM in here.

export const STATUSES = {
  todo: "To do",
  in_progress: "In progress",
  in_review: "In review",
  blocked: "Blocked",
  done: "Done",
};

export const LINK_STATES = {
  open: "Open",
  draft: "Draft",
  review: "In review",
  queued: "Queued",
  merged: "Merged",
  closed: "Closed",
};

// Order used for summaries ("2 merged / 1 in review").
export const LINK_ORDER = ["merged", "queued", "review", "draft", "open", "closed"];

// ---------- JSON equality ----------

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

/** Stable JSON: object keys sorted, arrays kept in order. */
export const canonical = (v) => JSON.stringify(sortKeys(v));
export const jsonEqual = (a, b) => canonical(a) === canonical(b);

/** Top-level keys whose values differ between two objects. */
export function changedKeys(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].filter((k) => canonical(a?.[k]) !== canonical(b?.[k])).sort();
}

// ---------- dates ----------

const DAY = 86400000;
export const parseDay = (s) => {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const isoDay = (d) => d.toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(d.getTime() + n * DAY);
export const daysBetween = (a, b) => Math.round((b.getTime() - a.getTime()) / DAY);

export function nowFor(state) {
  const asOf = state.project?.asOf;
  const d = asOf ? new Date(asOf) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
export const todayFor = (state) => parseDay(isoDay(nowFor(state)));

const fmtCache = new Map();
function fmt(tz, opts) {
  const k = tz + JSON.stringify(opts);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", ...opts }));
  return fmtCache.get(k);
}
export const fmtDay = (d) => fmt("UTC", { month: "short", day: "numeric" }).format(d);
export const fmtDayLong = (d) => fmt("UTC", { month: "short", day: "numeric", year: "numeric" }).format(d);
export const fmtStamp = (iso, tz) => {
  const d = new Date(iso);
  return `${fmt(tz, { month: "short", day: "numeric" }).format(d)} ${fmt(tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d)}`;
};

/** "4m", "2h", "3d", or "Dec 3" for anything older than a week. */
export function ago(iso, now) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (now.getTime() - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return fmtDay(new Date(t));
}

// ---------- sprints ----------

export function sprintRange(sprint) {
  const start = parseDay(sprint.start);
  let end;
  if (sprint.length === "month") {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));
    end = addDays(next, -1);
  } else {
    end = addDays(start, Number(sprint.length) * 7 - 1);
  }
  const days = daysBetween(start, end) + 1;
  const weeks = [];
  for (let i = 0; i < days; i += 7) weeks.push({ index: weeks.length, start: addDays(start, i), days: Math.min(7, days - i) });
  return { start, end, days, weeks };
}

export function sprintPhase(sprint, today) {
  const r = sprintRange(sprint);
  if (today < r.start) return "upcoming";
  if (today > r.end) return "closed";
  return "current";
}

export function lengthLabel(len) {
  if (len === "month") return "Whole month";
  return `${len} week${Number(len) === 1 ? "" : "s"}`;
}

export function validateSprint(s) {
  const errors = [];
  if (!s || typeof s !== "object") return ["Sprint is missing."];
  if (!String(s.name || "").trim()) errors.push("Name is required.");
  if (String(s.name || "").length > 60) errors.push("Name is 60 characters at most.");
  if (!(s.length === "month" || (Number.isInteger(s.length) && s.length >= 1 && s.length <= 8))) errors.push("Length is 1–8 weeks or a whole month.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.start || "")) errors.push("Start date must be YYYY-MM-DD.");
  if (s.keyDate?.date && !/^\d{4}-\d{2}-\d{2}$/.test(s.keyDate.date)) errors.push("Key date must be YYYY-MM-DD.");
  return errors;
}

// ---------- items ----------

export function lastBy(list, itemId) {
  let last = null;
  for (const x of list || []) if (x.item === itemId && (!last || x.at >= last.at)) last = x;
  return last;
}

/**
 * Confirmation state of a confirm item.
 *   none     no package yet
 *   pending  package ready, never confirmed
 *   valid    confirmed, and the stored copy equals the current object
 *   expired  confirmed, but the object changed afterwards
 */
export function confirmation(item, state) {
  const pkg = state.packages.find((p) => p.id === item.package);
  if (!pkg) return { state: "none" };
  const c = lastBy(state.confirmations, item.id);
  if (!c) return { state: "pending", pkg };
  if (jsonEqual(c.object, pkg.object)) return { state: "valid", pkg, c };
  return { state: "expired", pkg, c, changed: changedKeys(c.object, pkg.object) };
}

export const questionFor = (item, state) => state.questions.find((q) => q.id === item.question) || null;

/**
 * Whose turn is it?  "you" | "waiting" | "resolved"
 * Drives the inbox tabs and every "needs you" count.
 */
export function turn(item, state) {
  if (item.status === "done") return "resolved";
  if (item.kind === "confirm") {
    const cs = confirmation(item, state);
    if (cs.state === "none") return "waiting";
    if (cs.state === "valid") return "resolved";
    const d = lastBy(state.decisions, item.id);
    if (cs.state === "pending" && d && d.decision === "not_yet" && d.at >= (cs.pkg.preparedAt || "")) return "waiting";
    return "you";
  }
  if (item.kind === "decision") {
    const q = questionFor(item, state);
    if (q?.answer) return "resolved";
    return item.needs === "agent" ? "waiting" : "you";
  }
  return item.needs === "you" ? "you" : "waiting";
}

export function linkCounts(item) {
  const prs = (item.links || []).filter((l) => l.type === "pr").length;
  const issues = (item.links || []).filter((l) => l.type === "issue").length;
  return { prs, issues };
}

export function linkCountLabel(item) {
  const { prs, issues } = linkCounts(item);
  const parts = [];
  if (prs) parts.push(`${prs} PR${prs === 1 ? "" : "s"}`);
  if (issues) parts.push(`${issues} issue${issues === 1 ? "" : "s"}`);
  return parts.join(" · ");
}

/** "2 merged / 1 in review" */
export function linkStateSummary(item) {
  const counts = {};
  for (const l of item.links || []) counts[l.state] = (counts[l.state] || 0) + 1;
  return LINK_ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${LINK_STATES[s].toLowerCase()}`).join(" / ");
}

export function itemsInSprint(state, sprintId) {
  return state.items.filter((it) => it.sprint === sprintId);
}

export function dueIn(item, today) {
  if (!item.due) return null;
  return daysBetween(today, parseDay(item.due));
}

/** Item titles longer than this still render. The list clamps them with an ellipsis. */
export const TITLE_MAX = 140;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_TOKENS = {
  ink: "var(--ink)",
  faint: "var(--faint)",
  mute: "var(--mute)",
  signal: "var(--signal)",
  panel: "var(--panel)",
  green: "var(--green)",
  red: "var(--red)",
  amber: "var(--amber)",
  violet: "var(--violet)",
  blue: "var(--blue)",
};
const NEUTRAL_COLOR = "var(--faint)";

/**
 * Colors from the board may only be #rgb, #rrggbb, #rrggbbaa, or a known token.
 * Anything else, including url(), becomes a neutral color. No network request.
 */
export function safeColor(value) {
  if (typeof value !== "string") return NEUTRAL_COLOR;
  const s = value.trim();
  if (HEX_COLOR.test(s)) return s;
  return COLOR_TOKENS[s.toLowerCase()] || NEUTRAL_COLOR;
}

/** Empty when the title is within the cap. The item still renders either way. */
export function titleWarning(title) {
  const text = title == null ? "" : String(title);
  if (text.length <= TITLE_MAX) return "";
  return `Title is ${text.length} characters. The cap is ${TITLE_MAX}. It still renders.`;
}

/** One line, trimmed, cut with an ellipsis past `max` characters. */
export function excerpt(text, max = 280) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trimEnd()}…`;
}

/** Text for the hover card. Title is complete. Body is a summary or lede excerpt. */
export function previewDataset(item) {
  const title = item?.title == null ? "" : String(item.title);
  if (!title) return {};
  const data = {
    previewTitle: title,
    previewBody: excerpt(item?.summary || item?.lede || ""),
  };
  const warning = titleWarning(title);
  if (warning) data.previewWarn = warning;
  return data;
}

/** Only http(s) links are rendered as links. Data may come from agents. */
export function safeUrl(u) {
  try {
    const url = new URL(String(u), location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
