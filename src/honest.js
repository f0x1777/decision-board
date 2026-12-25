// What the Models view may claim. A control is active only when the board says
// something applies it; a request is "applied" only when the data confirms it;
// a match rate exists only with a sample, a period and a source. Pure.

import { validStamp } from "./panels.js";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function line(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const day = (v) => typeof v === "string" && DAY_RE.test(v) && validStamp(v);
const stamp = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));
const whole = (v) => Number.isInteger(v) && v >= 0;

function cleanText(row, key, max) {
  if (row[key] == null) return;
  const text = line(row[key], max);
  if (text) row[key] = text;
  else delete row[key];
}

/** appliedBy and appliedAt come as a pair: one without the other proves nothing. */
export function cleanApplied(row, path, issues) {
  if (row.appliedBy == null && row.appliedAt == null) return;
  cleanText(row, "appliedBy", 80);
  if (row.appliedBy && stamp(row.appliedAt)) return;
  issues.push({ path: `${path}/appliedBy`, message: "appliedBy (text) and appliedAt (date-time) are needed together; the control is shown as a preference." });
  delete row.appliedBy;
  delete row.appliedAt;
}

export function cleanProviderExtras(row, path, issues) {
  cleanApplied(row, path, issues);
  cleanText(row, "usedFor", 160);
  cleanText(row, "source", 120);
  cleanText(row, "group", 40);
  if (row.enabled != null && typeof row.enabled !== "boolean") {
    issues.push({ path: `${path}/enabled`, message: "enabled must be true or false." });
    delete row.enabled;
  }
  if (row.checkedAt != null && !stamp(row.checkedAt)) {
    issues.push({ path: `${path}/checkedAt`, message: "checkedAt must be a date-time." });
    delete row.checkedAt;
  }
}

export function cleanTaskExtras(row, path, issues) {
  cleanApplied(row, path, issues);
  cleanText(row, "label", 60);
  cleanText(row, "description", 200);
  cleanText(row, "group", 40);
  cleanText(row, "notMeasured", 200);
  if (row.ran == null) return;
  const ran = row.ran;
  const source = line(ran?.source, 120);
  const runs = Array.isArray(ran?.runs) ? ran.runs : null;
  const ok =
    source && day(ran.from) && day(ran.to) && ran.from <= ran.to && runs &&
    runs.every((r) => r && line(r.model, 80) && whole(r.n)) &&
    (ran.unrecorded == null || whole(ran.unrecorded));
  if (!ok) {
    issues.push({ path: `${path}/ran`, message: "ran needs from, to, source and runs [{ model, n }]; the task is shown as not measured." });
    delete row.ran;
    return;
  }
  ran.source = source;
  ran.runs = runs.map((r) => ({ model: line(r.model, 80), n: r.n }));
}

/** Who applies this row's controls, or null: then they are preferences. */
export function applier(row) {
  return row?.appliedBy && row?.appliedAt ? { by: row.appliedBy, at: row.appliedAt } : null;
}

/**
 * "" without a request; "pending" until the board shows the requested value and,
 * when something applies it, that happened after the request; "applied" then;
 * "recorded" when the board shows the value and nothing applies it.
 */
export function requestState(row, request, matches) {
  if (!request) return "";
  if (!matches) return "pending";
  const by = applier(row);
  if (!by) return "recorded";
  return Date.parse(by.at) >= Date.parse(request.at) ? "applied" : "pending";
}

/** The model a task should run on: a fixed `model`, else `primary`. */
export function wantedModel(row) {
  return row?.model && row.model !== "auto" ? row.model : row?.primary || "";
}

function latest(overrides, test) {
  let found = null;
  for (const entry of overrides || []) if (entry && test(entry)) found = entry;
  return found;
}

export function assignmentRequest(overrides, taskClass) {
  return latest(overrides, (e) => e.taskClass === taskClass && typeof e.primary === "string");
}

export function switchRequest(overrides, providerId) {
  return latest(overrides, (e) => e.providerId === providerId && typeof e.enabled === "boolean");
}

/** Absent `enabled`: on, unless the provider is disabled or not configured. */
export function providerEnabled(p) {
  if (typeof p?.enabled === "boolean") return p.enabled;
  return p?.status !== "disabled" && p?.status !== "not_configured";
}

/**
 * The state to show: { state, until }. A pause or limit whose date is before
 * `today` is "expired", never still paused. The last day itself still counts.
 */
export function providerState(p, today) {
  const until = day(p?.until) ? p.until : null;
  const status = p?.status;
  if (!status) return { state: "", until };
  if (status === "connected" || status === "not_configured") return { state: status, until: null };
  if (until && until < today) return { state: "expired", until };
  if (status === "disabled" && until) return { state: "paused", until };
  return { state: status, until };
}

/** A whole percentage that never rounds a partial result to 0% or 100%. */
export function percent(n, total) {
  if (n === 0) return "0%";
  if (n === total) return "100%";
  const value = Math.round((n / total) * 100);
  return value < 1 ? "<1%" : value > 99 ? ">99%" : `${value}%`;
}

/** What really ran, or null when there is nothing to measure. Never a made-up 0%. */
export function measured(row) {
  const ran = row?.ran;
  if (!ran) return null;
  const totals = new Map();
  for (const r of ran.runs) totals.set(r.model, (totals.get(r.model) || 0) + r.n);
  const runs = [...totals].map(([model, n]) => ({ model, n })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n);
  const sample = runs.reduce((sum, r) => sum + r.n, 0);
  if (!sample) return null;
  const wanted = wantedModel(row);
  const match = totals.get(wanted) || 0;
  const backup = row.fallback && row.fallback !== wanted ? totals.get(row.fallback) || 0 : 0;
  return { from: ran.from, to: ran.to, source: ran.source, unrecorded: ran.unrecorded || 0, runs, sample, match, backup, rate: percent(match, sample) };
}
