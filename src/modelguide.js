// The model guide: tiers, per-model guidance, version policy, usage per model
// and which model each coordinator runs on. Read-only except for the version
// policy, which is an overlay routing override like model and effort.

import { t } from "./i18n.js";
import { validStamp } from "./panels.js";
import { providerFor } from "./providers.js";
import { clip } from "./text.js";

const ID_RE = /^[A-Za-z0-9._-]+$/;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;
export const VERSION_POLICIES = ["latest", "pinned"];
const LIMITS = { tiers: 12, use: 20, rules: 20 };
const TEXT_FIELDS = { bestFor: 200, whenToUse: 240, preferOver: 240 };

function issue(issues, path, message) {
  issues.push({ path, message });
}

/** One line of untrusted text: control characters and runs of space collapse. "" when not text. */
function line(value, max) {
  if (typeof value !== "string") return "";
  return clip(
    value
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    max,
  );
}

function token(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return ID_RE.test(text) && text.length <= 40 ? text : "";
}

/** A version label such as "5.5" or "gpt-6.2-sol": one short line. */
export function cleanVersion(value) {
  const text = line(value, 60);
  return text && /^[A-Za-z0-9][A-Za-z0-9 ._:+/-]*$/.test(text) ? text : "";
}

function textList(value, path, issues, max) {
  if (value == null) return undefined;
  if (!Array.isArray(value)) {
    issue(issues, path, t("s.modelguide.mustBeAListOf"));
    return undefined;
  }
  const out = [];
  value.slice(0, max).forEach((entry, i) => {
    const text = line(entry, 400);
    if (text) out.push(text);
    else issue(issues, `${path}/${i}`, t("s.modelguide.eachEntryMustBeText"));
  });
  return out.length ? out : undefined;
}

function setOrDelete(obj, key, value) {
  if (value === undefined || value === "") delete obj[key];
  else obj[key] = value;
}

/** Validates board.modelGuide, board.usageMeta and the roster's guide fields in place. Absent stays absent. */
export function cleanModelGuide(board, issues) {
  if (!board || typeof board !== "object") return;
  if (Array.isArray(board.roster)) board.roster.forEach((m, i) => m && typeof m === "object" && cleanMemberGuide(m, `/roster/${i}`, issues));
  if (board.modelGuide != null) cleanGuide(board, issues);
  if (board.usageMeta != null) cleanUsageMeta(board, issues);
}

function cleanMemberGuide(member, path, issues) {
  if (member.tier != null && member.tier !== "") {
    const tier = token(member.tier);
    if (!tier) {
      issue(issues, `${path}/tier`, t("s.modelguide.tierMustBeAShort"));
      delete member.tier;
    } else member.tier = tier;
  }
  if (member.version != null && member.version !== "") {
    const version = cleanVersion(member.version);
    if (!version) {
      issue(issues, `${path}/version`, "version must be a short label such as 5.5 or gpt-6.2-sol.");
      delete member.version;
    } else member.version = version;
  }
  if (member.versionPolicy != null && member.versionPolicy !== "" && !VERSION_POLICIES.includes(member.versionPolicy)) {
    issue(issues, `${path}/versionPolicy`, t("s.modelguide.versionpolicyMustBeLatestOr"));
    delete member.versionPolicy;
  }
  for (const [key, max] of Object.entries(TEXT_FIELDS)) {
    if (member[key] == null) continue;
    const text = line(member[key], max);
    if (!text && member[key] !== "") issue(issues, `${path}/${key}`, `${key} must be text.`);
    setOrDelete(member, key, text);
  }
}

function cleanGuide(board, issues) {
  const guide = board.modelGuide;
  if (!guide || typeof guide !== "object" || Array.isArray(guide)) {
    issue(issues, "/modelGuide", t("s.modelguide.modelguideMustBeAnObject"));
    delete board.modelGuide;
    return;
  }
  setOrDelete(guide, "lead", line(guide.lead, 400));
  setOrDelete(guide, "note", line(guide.note, 400));
  if (guide.tiers != null) {
    if (!Array.isArray(guide.tiers)) {
      issue(issues, "/modelGuide/tiers", "tiers must be a list.");
      delete guide.tiers;
    } else {
      const seen = new Set();
      const kept = [];
      guide.tiers.slice(0, LIMITS.tiers).forEach((tier, i) => {
        const path = `/modelGuide/tiers/${i}`;
        if (!tier || typeof tier !== "object" || Array.isArray(tier)) {
          issue(issues, path, t("s.modelguide.aTierMustBeAn"));
          return;
        }
        const key = token(tier.key);
        if (!key) {
          issue(issues, `${path}/key`, t("s.modelguide.aTierKeyIsRequired"));
          return;
        }
        if (seen.has(key)) {
          issue(issues, path, t("s.modelguide.duplicateTierKey", { 0: key }));
          return;
        }
        seen.add(key);
        const row = { key };
        for (const [field, max] of [["label", 80], ["models", 160], ["summary", 400], ["guard", 400]]) {
          const text = line(tier[field], max);
          if (text) row[field] = text;
        }
        const use = textList(tier.use, `${path}/use`, issues, LIMITS.use);
        if (use) row.use = use;
        kept.push(row);
      });
      guide.tiers = kept;
    }
  }
  for (const key of ["escalation", "anti"]) setOrDelete(guide, key, textList(guide[key], `/modelGuide/${key}`, issues, LIMITS.rules));
}

function cleanUsageMeta(board, issues) {
  const meta = board.usageMeta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    issue(issues, "/usageMeta", t("s.modelguide.usagemetaMustBeAnObject"));
    delete board.usageMeta;
    return;
  }
  if (meta.generatedAt != null && meta.generatedAt !== "") {
    if (typeof meta.generatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(meta.generatedAt) || !validStamp(meta.generatedAt)) {
      issue(issues, "/usageMeta/generatedAt", t("s.modelguide.generatedatMustBeAnIso"));
      delete meta.generatedAt;
    }
  }
  setOrDelete(meta, "note", line(meta.note, 300));
  if (meta.days != null && !(Number.isInteger(meta.days) && meta.days > 0)) {
    issue(issues, "/usageMeta/days", "days must be a whole number above zero.");
    delete meta.days;
  }
}

// ---------- reading ----------

function parse(day) {
  const m = DAY_RE.exec(String(day || ""));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
}

function models(state) {
  return (Array.isArray(state?.roster) ? state.roster : []).filter((m) => m && m.kind === "model");
}

/**
 * Whether a model can be used today: "disabled" when retired or its provider is
 * disabled or not configured, "limited" while its provider is limited (unless the
 * provider's `until` day has passed), else "available". `until` is the reset day.
 */
export function availability(state, member, today) {
  if (!member) return { status: "disabled", until: null };
  if (member.status === "retired") return { status: "disabled", reason: "retired", until: null };
  const p = providerFor(state, member);
  if (p?.status === "disabled" || p?.status === "not_configured") return { status: "disabled", reason: p.status, until: null };
  if (p?.status === "limited" || p?.status === "out_of_quota" || p?.status === "paused") {
    const until = typeof p.until === "string" && DAY_RE.test(p.until) ? p.until : null;
    const now = parse(today);
    if (until && Number.isFinite(now) && parse(until) < now) return { status: "available", reason: "limit-ended", until };
    return { status: "limited", reason: "limited", until };
  }
  return { status: "available", reason: null, until: null };
}

/**
 * Models grouped by tier: the guide's tier order first, then tiers only the roster
 * names, then a "" group for models without a tier. Agents and tools are left out.
 */
export function tierGroups(state) {
  const guide = Array.isArray(state?.modelGuide?.tiers) ? state.modelGuide.tiers : [];
  const groups = guide.map((tier) => ({ ...tier, models: [] }));
  const index = new Map(groups.map((g) => [g.key, g]));
  const rest = { key: "", models: [] };
  const extra = [];
  for (const m of models(state)) {
    const key = typeof m.tier === "string" ? m.tier : "";
    if (!key) {
      rest.models.push(m);
      continue;
    }
    if (!index.has(key)) {
      const group = { key, models: [] };
      index.set(key, group);
      extra.push(group);
    }
    index.get(key).models.push(m);
  }
  extra.sort((a, b) => a.key.localeCompare(b.key));
  const out = [...groups, ...extra];
  if (rest.models.length) out.push(rest);
  return out;
}

/**
 * Runs and tokens per roster member over the last 7 days (ending `today`) and the
 * sprint. tokens is null when no row in that window reports tokens: unknown, not
 * zero. partial is true when some rows with runs in the window report none.
 * Members with no runs in either window are left out. Sorted by sprint tokens.
 */
export function usageByModel(state, { today, sprintStart = null, sprintEnd = null } = {}) {
  const roster = Array.isArray(state?.roster) ? state.roster : [];
  const byId = new Map(roster.map((m) => [m.id, m]));
  const end = parse(today);
  const start7 = end - 6 * DAY_MS;
  const from = sprintStart ? parse(sprintStart) : -Infinity;
  const to = sprintEnd ? parse(sprintEnd) : Infinity;
  const acc = new Map();
  for (const row of Array.isArray(state?.usage) ? state.usage : []) {
    const m = byId.get(row?.member);
    const at = parse(row?.date);
    if (!m || !Number.isFinite(at)) continue;
    const in7 = Number.isFinite(end) && at >= start7 && at <= end;
    const inSprint = at >= from && at <= to;
    if (!in7 && !inSprint) continue;
    if (!acc.has(m.id)) acc.set(m.id, { id: m.id, name: m.name || m.id, kind: m.kind, runs7: 0, runsSprint: 0, tokens7: null, tokensSprint: null, partial7: false, partialSprint: false });
    const a = acc.get(m.id);
    const hasTokens = Number.isInteger(row.tokens) && row.tokens >= 0;
    const runs = Number.isInteger(row.runs) ? row.runs : 0;
    if (in7) {
      a.runs7 += runs;
      if (hasTokens) a.tokens7 = (a.tokens7 || 0) + row.tokens;
      else if (runs > 0) a.partial7 = true;
    }
    if (inSprint) {
      a.runsSprint += runs;
      if (hasTokens) a.tokensSprint = (a.tokensSprint || 0) + row.tokens;
      else if (runs > 0) a.partialSprint = true;
    }
  }
  const rows = [...acc.values()].filter((a) => a.runs7 > 0 || a.runsSprint > 0 || a.tokens7 || a.tokensSprint);
  for (const a of rows) {
    // "partial" only means something next to a known figure.
    if (a.tokens7 == null) a.partial7 = false;
    if (a.tokensSprint == null) a.partialSprint = false;
  }
  return rows.sort((a, b) => (b.tokensSprint ?? -1) - (a.tokensSprint ?? -1) || b.runsSprint - a.runsSprint || a.name.localeCompare(b.name));
}

/**
 * Donut slices of a token field: largest first, at most `max` slices. With more
 * models than that the smallest fold into one Other slice (so max - 1 named).
 * Rows with an unknown or zero figure are not slices.
 */
export function tokenSlices(rows, key = "tokensSprint", max = 6) {
  const known = (rows || []).filter((r) => Number.isFinite(r?.[key]) && r[key] > 0).sort((a, b) => b[key] - a[key]);
  const total = known.reduce((n, r) => n + r[key], 0);
  if (!total) return { slices: [], total: 0 };
  const slice = (r) => ({ id: r.id, label: r.name || r.id, value: r[key], share: r[key] / total });
  if (known.length <= max) return { slices: known.map(slice), total };
  const head = known.slice(0, max - 1).map(slice);
  const tail = known.slice(max - 1);
  const value = tail.reduce((n, r) => n + r[key], 0);
  head.push({ id: "__other", label: t("s.model.other"), other: true, value, share: value / total, members: tail.map((r) => r.name || r.id) });
  return { slices: head, total };
}

/**
 * What a token chart can honestly claim. total and slices cover reported tokens
 * only; partial names models with some runs lacking a count, missing names models
 * whose runs have no count at all. state: "counted" (some tokens), "zero" (counts
 * reported and all zero), "missing" (runs but no counts), "none" (no runs).
 */
export function tokenReport(rows, key = "tokensSprint", max = 6) {
  const runsKey = key === "tokens7" ? "runs7" : "runsSprint";
  const partialKey = key === "tokens7" ? "partial7" : "partialSprint";
  const list = rows || [];
  const { slices, total } = tokenSlices(list, key, max);
  const partial = list.filter((r) => r[key] != null && r[partialKey]).map((r) => r.name || r.id);
  const missing = list.filter((r) => r[runsKey] > 0 && r[key] == null).map((r) => r.name || r.id);
  const state = total > 0 ? "counted" : list.some((r) => r[key] === 0) ? "zero" : missing.length ? "missing" : "none";
  return { slices, total, partial, missing, state };
}

/** The categorical colour slot (1-8) of a model: its place among the roster's models. 0 for anything else. */
export function modelSlot(state, id) {
  const i = models(state).findIndex((m) => m.id === id);
  return i >= 0 && i < 8 ? i + 1 : 0;
}

/** 950 · 74.5K · 1.8M · 412M · 2.1B */
export function compactNumber(n) {
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  for (const [size, suffix] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (abs >= size) {
      const v = n / size;
      const text = Math.abs(v) >= 100 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, "");
      return `${text}${suffix}`;
    }
  }
  return String(Math.round(n));
}

/** Each agent on the board with the model it runs on: a roster member when `model` is a roster id, else the text. */
export function coordinatorModels(state) {
  const roster = Array.isArray(state?.roster) ? state.roster : [];
  return (Array.isArray(state?.people) ? state.people : [])
    .filter((p) => p && p.kind === "agent")
    .map((person) => {
      const ref = typeof person.model === "string" ? person.model.trim() : "";
      const member = ref ? roster.find((m) => m && m.id === ref) || null : null;
      return { person, member, label: member ? member.name || member.id : ref };
    });
}

/** The latest version-policy override for a roster member, or null. */
export function versionOverride(overrides, agentId) {
  let found = null;
  for (const entry of overrides || []) if (entry && entry.agentId === agentId && typeof entry.versionPolicy === "string") found = entry;
  return found;
}

/**
 * The version policy shown for a member: the latest override when there is one,
 * else the board's. status is "pending" until the board shows the override, then
 * "applied"; "" without an override.
 */
export function versionPolicy(state, member) {
  const board = { policy: VERSION_POLICIES.includes(member?.versionPolicy) ? member.versionPolicy : null, version: member?.version || null };
  const override = versionOverride(state?.routingOverrides, member?.id);
  if (!override) return { ...board, override: null, status: "" };
  const version = override.versionPolicy === "pinned" ? override.version || null : board.version;
  const applied = board.policy === override.versionPolicy && (override.versionPolicy === "latest" || board.version === override.version);
  return { policy: override.versionPolicy, version, board, override, status: applied ? "applied" : "pending" };
}
