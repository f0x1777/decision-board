// Pure numbers behind the Analytics page: pace, forecast and backlog change. No DOM.
// Scope is defined once, by sprintProgress (model.js): cancelled items are out.

import { daysBetween, parseDay } from "./model.js";

/**
 * Change between consecutive stored snapshots, attributed to the later day.
 * `added` and `removed` are the net change in scope, `done` the net change in done items.
 * Pass stored points only: a live point counts a possibly different set.
 */
export function backlogSteps(points) {
  const out = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const scope = b.total - a.total;
    out.push({
      date: b.date,
      since: a.date,
      days: daysBetween(parseDay(a.date), parseDay(b.date)),
      added: Math.max(0, scope),
      removed: Math.max(0, -scope),
      done: b.done - a.done,
    });
  }
  return out;
}

/** The last `span` days of stored snapshots: from the newest point at least that old, else the first. Null below two points. */
export function recentWindow(points, span = 7) {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  let base = points[0];
  for (const p of points.slice(0, -1)) {
    if (daysBetween(parseDay(p.date), parseDay(last.date)) >= span) base = p;
  }
  const days = daysBetween(parseDay(base.date), parseDay(last.date));
  const steps = backlogSteps(points.filter((p) => p.date >= base.date));
  const sum = (key) => steps.reduce((n, s) => n + s[key], 0);
  return { from: base.date, to: last.date, days, added: sum("added"), removed: sum("removed"), done: sum("done"), open: last.total - last.done - (base.total - base.done) };
}

/**
 * Will the sprint be finished? `left` is the live count of unfinished items.
 * `state`: done | ended | unknown | ontrack | behind.
 * `daysLeft` counts the days after today through `end`.
 */
export function forecast({ total, done, today, end, points }) {
  const left = Math.max(0, total - done);
  const daysLeft = Math.max(0, daysBetween(parseDay(today), parseDay(end)));
  const recent = recentWindow(points.filter((p) => p.date <= today));
  const pace = recent && recent.days > 0 ? Math.max(0, recent.done / recent.days) : null;
  const needed = daysLeft > 0 ? left / daysLeft : null;
  const out = { left, daysLeft, pace, needed, recent, finish: null, short: null };
  if (!left) return { ...out, state: "done" };
  if (today > end) return { ...out, state: "ended" };
  if (pace == null) return { ...out, state: "unknown" };
  const reach = Math.floor(pace * daysLeft + 1e-9);
  return { ...out, state: reach >= left ? "ontrack" : "behind", finish: Math.min(total, done + reach), short: Math.max(0, left - reach) };
}

/** Every calendar day from `from` to `to`, both included (YYYY-MM-DD). */
export function dayRange(from, to) {
  const out = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); at += 86400000) out.push(new Date(at).toISOString().slice(0, 10));
  return out;
}

export const shiftDay = (day, by) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86400000).toISOString().slice(0, 10);

/** Days with fewer pull requests than this have no median: one or two would read as the day's norm. */
export const MIN_PRS = 5;

function middle(list) {
  if (list.length < MIN_PRS) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/**
 * Per day in `days`: pull requests merged, and the median hours from opened and from
 * queued to merged (null when fewer than MIN_PRS carry that time). `at(iso)` gives
 * {day, hour} in the board timezone. `hours` counts merges per hour of the day.
 */
export function mergeDays(records, days, at) {
  const byDay = new Map(days.map((day) => [day, { day, n: 0, open: [], queue: [], hours: Array(24).fill(0) }]));
  for (const r of records) {
    const when = r.mergedAt ? at(r.mergedAt) : null;
    const row = when && byDay.get(when.day);
    if (!row) continue;
    row.n += 1;
    row.hours[when.hour] += 1;
    for (const [list, from] of [[row.open, r.openedAt], [row.queue, r.queueEnteredAt]]) {
      const hours = from ? (Date.parse(r.mergedAt) - Date.parse(from)) / 3600000 : NaN;
      if (hours >= 0) list.push(hours);
    }
  }
  return [...byDay.values()].map((row) => ({ day: row.day, n: row.n, open: middle(row.open), queue: middle(row.queue), hours: row.hours }));
}

/** Runs per roster member between `from` and `to`, most first. */
export function runsByMember(usage, from, to) {
  const sum = new Map();
  for (const u of Array.isArray(usage) ? usage : []) {
    if (u && u.date >= from && u.date <= to && u.runs > 0) sum.set(u.member, (sum.get(u.member) || 0) + u.runs);
  }
  return [...sum].map(([member, runs]) => ({ member, runs })).sort((a, b) => b.runs - a.runs || a.member.localeCompare(b.member));
}
