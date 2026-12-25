// Providers, real usage, and per-item model fields. Read-only: the page only
// shows what the coordinator publishes. Absent stays absent.

import { validStamp } from "./panels.js";
import { normalizeLocale, t } from "./i18n.js";
import { cleanProviderExtras } from "./honest.js";
import { clip } from "./text.js";

const ID_RE = /^[A-Za-z0-9._-]+$/;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const PROVIDER_STATUSES = ["connected", "limited", "disabled", "not_configured", "paused", "out_of_quota"];
const STATUS_SET = new Set(PROVIDER_STATUSES);
const LIMITS = { providers: 50, usage: 5000 };
export const IDLE_DAYS = 7;

function issue(issues, path, message) {
  issues.push({ path, message });
}

function line(value, max) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function token(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return ID_RE.test(text) ? text : "";
}

/** A real calendar day, "YYYY-MM-DD". Returns the day or "". */
function day(value) {
  return typeof value === "string" && DAY_RE.test(value) && validStamp(value) ? value : "";
}

function httpsUrl(value) {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && value.trim().length <= 300 ? url.href : "";
  } catch {
    return "";
  }
}

/** Validates board.providers, board.usage, project.locale and the item model fields in place. */
export function cleanModels(board, issues) {
  if (!board || typeof board !== "object") return;
  const project = board.project;
  if (project && typeof project === "object" && project.locale != null) {
    if (typeof project.locale !== "string" || !/^[A-Za-z]{2}([-_][A-Za-z0-9]{2,8})?$/.test(project.locale.trim())) {
      issue(issues, "/project/locale", 'locale must be a language code such as "en" or "es".');
      delete project.locale;
    } else if (normalizeLocale(project.locale) === "en" && !/^en([-_]|$)/i.test(project.locale.trim())) {
      issue(issues, "/project/locale", t("s.providers.localeIsNotSupportedThe", { 0: project.locale }));
    }
  }
  cleanProviders(board, issues);
  cleanUsage(board, issues);
  if (Array.isArray(board.items)) board.items.forEach((item, i) => item && typeof item === "object" && cleanItemModel(item, `/items/${i}`, issues));
}

function cleanProviders(board, issues) {
  if (board.providers == null) return;
  if (!Array.isArray(board.providers)) {
    issue(issues, "/providers", "providers must be a list.");
    delete board.providers;
    return;
  }
  const seen = new Set();
  const kept = [];
  board.providers.slice(0, LIMITS.providers).forEach((row, i) => {
    const path = `/providers/${i}`;
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      issue(issues, path, t("s.providers.aProviderMustBeAn"));
      return;
    }
    const id = token(row.id);
    if (!id) {
      issue(issues, `${path}/id`, t("s.providers.aProviderIdIsRequired"));
      return;
    }
    if (seen.has(id)) {
      issue(issues, path, t("s.providers.duplicateProviderId", { 0: id }));
      return;
    }
    seen.add(id);
    row.id = id;
    row.name = line(row.name, 80) || id;
    if (row.status != null && row.status !== "" && !STATUS_SET.has(row.status)) {
      issue(issues, `${path}/status`, `status must be one of ${PROVIDER_STATUSES.join(", ")}.`);
      delete row.status;
    }
    if (row.note != null) {
      const note = clip(line(row.note, 2000), 400);
      if (note) row.note = note;
      else delete row.note;
    }
    for (const key of ["since", "until"]) {
      if (row[key] == null || row[key] === "") continue;
      if (!day(row[key])) {
        issue(issues, `${path}/${key}`, t("s.providers.mustBeARealDay", { 0: key }));
        delete row[key];
      }
    }
    if (row.docsUrl != null && row.docsUrl !== "") {
      const url = httpsUrl(row.docsUrl);
      if (!url) {
        issue(issues, `${path}/docsUrl`, t("s.providers.docsurlMustBeAnHttps"));
        delete row.docsUrl;
      } else row.docsUrl = url;
    }
    cleanProviderExtras(row, path, issues);
    kept.push(row);
  });
  if (board.providers.length > LIMITS.providers) issue(issues, "/providers", t("s.providers.onlyTheFirstProvidersAre", { 0: LIMITS.providers }));
  board.providers = kept;
  // A model whose provider matches no row would read as "never used" on every provider.
  const roster = Array.isArray(board.roster) ? board.roster : [];
  roster.forEach((m, i) => {
    if (kept.length && m?.kind === "model" && typeof m.provider === "string" && m.provider.trim() && !providerFor(board, m))
      issue(issues, `/roster/${i}/provider`, t("md.unknownProvider", { provider: line(m.provider, 80) }));
  });
}

function cleanUsage(board, issues) {
  if (board.usage == null) return;
  if (!Array.isArray(board.usage)) {
    issue(issues, "/usage", "usage must be a list.");
    delete board.usage;
    return;
  }
  const roster = new Set((Array.isArray(board.roster) ? board.roster : []).map((m) => m && m.id));
  const kept = [];
  const seenKeys = new Set();
  board.usage.slice(0, LIMITS.usage).forEach((row, i) => {
    const path = `/usage/${i}`;
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      issue(issues, path, t("s.providers.aUsageRowMustBe"));
      return;
    }
    const date = day(row.date);
    if (!date) {
      issue(issues, `${path}/date`, t("s.providers.dateMustBeAReal"));
      return;
    }
    const member = token(row.member);
    if (!member || !roster.has(member)) {
      issue(issues, `${path}/member`, "member must be a roster id.");
      return;
    }
    if (!Number.isInteger(row.runs) || row.runs < 0) {
      issue(issues, `${path}/runs`, "runs must be a whole number, zero or more.");
      return;
    }
    row.date = date;
    row.member = member;
    if (row.kind != null) {
      const kind = token(row.kind);
      if (kind) row.kind = kind;
      else {
        issue(issues, `${path}/kind`, "kind must be a short id such as work or review.");
        delete row.kind;
      }
    }
    // One row per date, member and kind (the same key mergeBoards uses). The first wins.
    const key = `${row.date}|${row.member}|${row.kind || ""}`;
    if (seenKeys.has(key)) {
      issue(issues, path, t("s.providers.duplicateUsageRowForThe", { 0: row.date, 1: row.member, 2: row.kind ? `, ${row.kind}` : "" }));
      return;
    }
    seenKeys.add(key);
    if (row.costUsd != null && !(typeof row.costUsd === "number" && Number.isFinite(row.costUsd) && row.costUsd >= 0)) {
      issue(issues, `${path}/costUsd`, t("s.providers.costusdMustBeANumber"));
      delete row.costUsd;
    }
    if (row.tokens != null && !(Number.isInteger(row.tokens) && row.tokens >= 0)) {
      issue(issues, `${path}/tokens`, "tokens must be a whole number, zero or more.");
      delete row.tokens;
    }
    kept.push(row);
  });
  if (board.usage.length > LIMITS.usage) issue(issues, "/usage", t("s.providers.onlyTheFirstUsageRows", { 0: LIMITS.usage }));
  board.usage = kept;
}

function cleanItemModel(item, path, issues) {
  for (const key of ["model", "reviewer"]) {
    if (item[key] == null || item[key] === "") continue;
    const text = line(item[key], 80);
    if (!text) {
      issue(issues, `${path}/${key}`, `${key} must be text.`);
      delete item[key];
    } else item[key] = text;
  }
  if (item.modelWhy != null) {
    const why = line(item.modelWhy, 400);
    if (why) item.modelWhy = why;
    else delete item.modelWhy;
  }
}

// ---------- reading ----------

export function hasProviders(state) {
  return Array.isArray(state?.providers) && state.providers.length > 0;
}

/** Roster, routing or providers: Models has something to show. */
export function hasModels(state) {
  return hasProviders(state) || (Array.isArray(state?.roster) && state.roster.length > 0) || (Array.isArray(state?.routing) && state.routing.length > 0);
}

/** The provider row a member names, by id first, then by name (case-insensitive). Null when none. */
export function providerFor(state, member) {
  const ref = typeof member?.provider === "string" ? member.provider.trim() : "";
  if (!ref) return null;
  const list = Array.isArray(state?.providers) ? state.providers : [];
  const lower = ref.toLowerCase();
  return (
    list.find((p) => p.id === ref) ||
    list.find((p) => String(p.id || "").toLowerCase() === lower) ||
    list.find((p) => String(p.name || "").toLowerCase() === lower) ||
    null
  );
}

/**
 * Display text of an item's model or reviewer: a roster member's name when the
 * text is a roster id, else the text as written.
 */
export function modelLabel(state, value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const hit = (state?.roster || []).find((m) => m && m.id === value.trim());
  return hit?.name || value.trim();
}

function parse(dayText) {
  const m = DAY_RE.exec(dayText);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
}

function iso(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

const DAY_MS = 86400000;

/**
 * Usage per roster member and per provider. Pure.
 *  today       "YYYY-MM-DD", the last day of the 7-day window
 *  sprintStart / sprintEnd  optional "YYYY-MM-DD" bounds of the sprint window
 * Without sprint bounds the sprint figures cover all published usage.
 * A member is idle when its provider is explicitly connected (or it names no provider),
 * it is not retired, the board publishes usage at all, and it has no runs in
 * the 7 days up to `today`.
 */
export function usageSummary(state, { today, sprintStart = null, sprintEnd = null } = {}) {
  const roster = Array.isArray(state?.roster) ? state.roster : [];
  const rows = Array.isArray(state?.usage) ? state.usage : [];
  const end = parse(today);
  const have = rows.length > 0 && Number.isFinite(end);
  const dates = have ? Array.from({ length: IDLE_DAYS }, (_, i) => iso(end - (IDLE_DAYS - 1 - i) * DAY_MS)) : [];
  const from = sprintStart ? parse(sprintStart) : -Infinity;
  const to = sprintEnd ? parse(sprintEnd) : Infinity;

  const blank = () => ({ runs7: 0, runsSprint: 0, costUsd: 0, tokens: 0, lastUsed: null, series: dates.map((date) => ({ date, runs: 0 })), share: 0 });
  const add = (acc, row, at) => {
    const slot = acc.series.findIndex((s) => s.date === row.date);
    if (slot >= 0) {
      acc.series[slot].runs += row.runs;
      acc.runs7 += row.runs;
    }
    if (at >= from && at <= to) {
      acc.runsSprint += row.runs;
      acc.costUsd += row.costUsd || 0;
      acc.tokens += row.tokens || 0;
    }
    if (row.runs > 0 && (!acc.lastUsed || row.date > acc.lastUsed)) acc.lastUsed = row.date;
  };

  const members = new Map(roster.map((m) => [m.id, blank()]));
  const providers = new Map();
  const keyOf = (m) => {
    const p = providerFor(state, m);
    return p ? p.id : typeof m.provider === "string" && m.provider.trim() ? `~${m.provider.trim()}` : "";
  };
  const byId = new Map(roster.map((m) => [m.id, m]));
  // Every provider group exists even when it never ran, so it shows zeros and "never used".
  for (const p of Array.isArray(state?.providers) ? state.providers : []) providers.set(p.id, blank());
  for (const m of roster) if (!providers.has(keyOf(m))) providers.set(keyOf(m), blank());
  let totalSprint = 0;
  let total7 = 0;
  for (const row of rows) {
    const m = byId.get(row.member);
    if (!m) continue;
    const at = parse(row.date);
    if (!Number.isFinite(at)) continue;
    add(members.get(m.id), row, at);
    const key = keyOf(m);
    if (!providers.has(key)) providers.set(key, blank());
    add(providers.get(key), row, at);
    if (at >= from && at <= to) totalSprint += row.runs;
    if (dates.includes(row.date)) total7 += row.runs;
  }
  for (const acc of [...members.values(), ...providers.values()]) acc.share = totalSprint > 0 ? acc.runsSprint / totalSprint : 0;

  const idle = new Set();
  if (have) {
    for (const m of roster) {
      if (m.status === "retired") continue;
      // Idle asserts "connected": a named provider must say so. No provider named is the exception.
      const p = providerFor(state, m);
      const named = typeof m.provider === "string" && m.provider.trim() !== "";
      if (named && (!p || p.status !== "connected")) continue;
      if (members.get(m.id).runs7 === 0) idle.add(m.id);
    }
  }
  return { have, dates, members, providers, total7, totalSprint, idle, keyOf };
}

/** Counts for the Overview card. */
export function modelsSummary(state, window) {
  const list = Array.isArray(state?.providers) ? state.providers : [];
  const counts = { connected: 0, limited: 0, disabled: 0, not_configured: 0 };
  const alias = { paused: "disabled", out_of_quota: "limited" };
  for (const p of list) {
    const status = alias[p.status] || p.status;
    if (status in counts) counts[status] += 1;
  }
  const usage = usageSummary(state, window);
  return { providers: list.length, counts, have: usage.have, runs7: usage.total7, idle: usage.idle.size };
}
