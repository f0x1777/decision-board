// Pure helpers for the delivery charts: round axis ticks, the date window a
// range control picks, how many x labels fit, and the per-hour average. No DOM.

import { getLocale } from "./i18n.js";
import { addDays, isoDay, parseDay } from "./model.js";

export const CHART_RANGES = ["sprint", "14", "7"];
export const CHART_SERIES = ["pr", "commit", "you"];

/**
 * Round y-axis ticks from 0 to at least `max`, about `count` steps, each step
 * 1, 2 or 5 times a power of ten. Integer data (`integer: true`) never gets a
 * fractional step. An empty or zero max still gives a 0..1 axis.
 */
export function niceTicks(max, { count = 4, integer = true } = {}) {
  const top = Number.isFinite(max) && max > 0 ? max : 0;
  if (!top) return { top: 1, step: 1, ticks: [0, 1] };
  const raw = top / Math.max(1, count);
  const pow = 10 ** Math.floor(Math.log10(raw));
  let step = pow;
  for (const m of [1, 2, 5, 10]) {
    step = m * pow;
    if (step >= raw) break;
  }
  if (integer) step = Math.max(1, Math.round(step));
  const steps = Math.ceil(top / step - 1e-9);
  const ticks = [];
  for (let i = 0; i <= steps; i += 1) ticks.push(roundTick(i * step));
  return { top: ticks.at(-1), step, ticks };
}

function roundTick(v) {
  return Math.round(v * 1000) / 1000;
}

/** Axis text: whole numbers in full, fractions with at most two decimals. */
export function fmtTick(v) {
  if (Number.isInteger(v)) return v >= 10000 ? `${Math.round(v / 1000)}K` : String(v);
  return String(Math.round(v * 100) / 100);
}

/** A bar value: whole numbers in full, fractions (hourly averages) with two decimals, so 1/31 reads 0.03. */
export function fmtValue(v) {
  return Number.isInteger(v) ? String(v) : (Math.round(v * 100) / 100).toFixed(2);
}

/**
 * The calendar days a range shows. `sprint` is every sprint day, future ones
 * included as empty slots. `14` and `7` are the last N days up to today,
 * where today is clamped into the sprint, so a past sprint shows its last N
 * days and a future one its first.
 */
export function chartWindow({ start, end, today, range = "sprint" }) {
  const s = parseDay(start);
  const e = parseDay(end);
  const n = Number(range);
  if (!CHART_RANGES.includes(String(range)) || range === "sprint" || !Number.isInteger(n)) {
    return { start, end, days: daysBetweenIso(s, e) };
  }
  let anchor = parseDay(today || end);
  if (anchor < s) anchor = addDays(s, n - 1) < e ? addDays(s, n - 1) : e;
  if (anchor > e) anchor = e;
  const from = addDays(anchor, -(n - 1));
  return { start: isoDay(from), end: isoDay(anchor), days: daysBetweenIso(from, anchor) };
}

function daysBetweenIso(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(isoDay(d));
  return out;
}

/** Keep only the days a window covers, in order. */
export function filterDays(days, window) {
  return days.filter((d) => d >= window.start && d <= window.end);
}

/**
 * Show every `stride`-th x label so labels of about `labelPx` never touch at
 * `width` pixels. Strides are 1, 2, 3, 7 or 14 for days and 1, 2, 3, 4, 6 or
 * 12 for hours.
 */
export function labelStride(count, width, labelPx = 44, steps = [1, 2, 3, 7, 14]) {
  if (!count || !width || width <= 0) return steps.at(-1);
  const slot = width / count;
  for (const s of steps) if (slot * s >= labelPx) return s;
  return steps.at(-1);
}

/**
 * Events per hour of the day, averaged over `days` (calendar dates). Future
 * days are the caller's to drop. Each slot keeps the per-series averages.
 */
export function averageHours(events, days) {
  const n = days.length;
  const set = new Set(days);
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, prs: 0, commits: 0, yours: 0, total: 0 }));
  for (const ev of events) {
    if (!set.has(ev.day) || !(ev.hour >= 0 && ev.hour < 24)) continue;
    const slot = hours[ev.hour];
    if (ev.type === "pr") slot.prs += 1;
    else if (ev.type === "commit") slot.commits += 1;
    else slot.yours += 1;
    slot.total += 1;
  }
  if (!n) return hours;
  return hours.map((s) => ({ hour: s.hour, prs: s.prs / n, commits: s.commits / n, yours: s.yours / n, total: s.total / n }));
}

/** The total of the series that are switched on. */
export function visibleTotal(cell, series) {
  return (series.pr ? cell.prs : 0) + (series.commit ? cell.commits : 0) + (series.you ? cell.yours : 0);
}

/** Stored chart settings, cleaned: unknown keys and values fall back to defaults. */
export function normalizeChartPrefs(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const range = CHART_RANGES.includes(String(src.range)) ? String(src.range) : "sprint";
  const series = {};
  for (const key of CHART_SERIES) series[key] = src.series && typeof src.series[key] === "boolean" ? src.series[key] : true;
  if (!CHART_SERIES.some((key) => series[key])) for (const key of CHART_SERIES) series[key] = true;
  return { range, series, avg: src.avg === true, table: src.table === true };
}

/**
 * A calendar day as an axis label. Spanish reads "dd/mm", every other locale
 * "Dec 7". `iso` is YYYY-MM-DD.
 */
export function fmtAxisDay(iso, locale = "en") {
  const d = parseDay(iso);
  if (String(locale).toLowerCase().split(/[-_]/)[0] === "es") {
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  return new Intl.DateTimeFormat(getLocale() === "es" ? "es" : "en-US", { timeZone: "UTC", month: "short", day: "numeric" }).format(d);
}

/**
 * Which of `count` evenly spaced x labels to print in `width` pixels. The
 * `must` indexes (first, last, today) always print; every other label prints
 * only when it sits on the stride and leaves a full label's width to every
 * `must` label. Returns an array of booleans.
 */
export function labelPlan(count, width, { must = [], labelPx = 44, steps = [1, 2, 3, 7, 14] } = {}) {
  const keep = new Set(must.filter((i) => i >= 0 && i < count));
  keep.add(0);
  if (count > 0) keep.add(count - 1);
  const stride = labelStride(count, width, labelPx, steps);
  const gap = width > 0 && count > 0 ? Math.ceil(labelPx / (width / count)) : stride;
  const musts = [...keep];
  return Array.from({ length: count }, (_, i) => {
    if (keep.has(i)) return true;
    if (i % stride !== 0) return false;
    return musts.every((m) => Math.abs(i - m) >= gap);
  });
}
