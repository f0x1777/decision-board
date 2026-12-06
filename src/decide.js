// Pure helpers for focus mode, blockers, recommendations, diffs, and work links.
// No DOM. The page only reads these fields. Absent fields render nothing.

import { ago, nowFor, turn } from "./model.js";

export const DEFAULT_BLOCKED_HOURS = 4;

const RISKS = new Set(["low", "medium", "high"]);

export function blockedAfterHours(project) {
  const n = Number(project?.blockedAfterHours);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_BLOCKED_HOURS;
}

export function blockEntries(item) {
  if (!Array.isArray(item?.blocks)) return [];
  return item.blocks.map((entry) => String(entry ?? "").trim()).filter(Boolean);
}

export function blockImpact(item) {
  return blockEntries(item).length;
}

/** Milliseconds since blockedSince. Items without that field have age 0. */
export function ageMs(item, now) {
  if (!item?.blockedSince || !(now instanceof Date)) return 0;
  const t = new Date(item.blockedSince).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(0, now.getTime() - t);
}

export function isStuck(item, project, now) {
  if (!item?.blockedSince) return false;
  const age = ageMs(item, now);
  if (age <= 0) return false;
  return age > blockedAfterHours(project) * 3600000;
}

function blockNames(item, state) {
  const ids = new Set((state?.items || []).map((it) => it?.id).filter(Boolean));
  const people = new Map((state?.people || []).filter((p) => p && p.id).map((p) => [p.id, p.name || p.id]));
  return blockEntries(item).map((entry) => (ids.has(entry) ? entry : people.get(entry) || entry));
}

/**
 * "Blocking 3 · 2h" plus the names the agent listed.
 * Null when `blocks` is missing or empty, so the page stays quiet.
 */
export function blockLabel(item, state, now) {
  const names = blockNames(item, state);
  if (!names.length) return null;
  let text = `Blocking ${names.length}`;
  if (item?.blockedSince && !Number.isNaN(new Date(item.blockedSince).getTime())) {
    const age = ago(item.blockedSince, now instanceof Date ? now : new Date());
    if (age) text += ` · ${age}`;
  }
  return {
    text,
    names,
    stuck: isStuck(item, state?.project, now instanceof Date ? now : new Date()),
  };
}

/** Higher blocking impact first, then older blockedSince, then id. */
export function comparePending(a, b, state, now) {
  const impact = blockImpact(b) - blockImpact(a);
  if (impact) return impact;
  const age = ageMs(b, now) - ageMs(a, now);
  if (age) return age;
  return String(a?.id || "").localeCompare(String(b?.id || ""));
}

/** Items on the current sprint that still need the human, in focus order. */
export function pendingItems(state, now) {
  const clock = now instanceof Date ? now : nowFor(state);
  const sprint = state?.currentSprint;
  return (state?.items || [])
    .filter((it) => it && it.sprint === sprint && turn(it, state) === "you")
    .sort((a, b) => comparePending(a, b, state, clock));
}

/** Label a person can read. A decision uses the option label. "confirm" reads as Confirm as is. */
export function recommendationName(item, state) {
  const rec = recommendationOf(item);
  if (!rec?.option) return "";
  const q = (state?.questions || []).find((entry) => entry && entry.id === item?.question);
  const opt = (q?.options || []).find((entry) => entry && entry.id === rec.option);
  if (opt?.label) return String(opt.label).trim();
  if (rec.option === "confirm") return "Confirm as is";
  return rec.option;
}

export function recommendationOf(item) {
  const raw = item?.recommendation;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const option = raw.option == null ? "" : String(raw.option).trim();
  const reason = raw.reason == null ? "" : String(raw.reason).trim();
  const risk = RISKS.has(raw.risk) ? raw.risk : null;
  const reversible = typeof raw.reversible === "boolean" ? raw.reversible : null;
  if (!option && !reason && !risk && reversible == null) return null;
  return { option, reason, risk, reversible };
}

export function riskLabel(risk) {
  if (risk === "low") return "Low risk";
  if (risk === "medium") return "Medium risk";
  if (risk === "high") return "High risk";
  return "";
}

export function reversibleLabel(value) {
  if (value === true) return "Reversible";
  if (value === false) return "Not reversible";
  return "";
}

/**
 * Where a one-step accept lands.
 * A confirmation still returns the package object so the caller runs confirm().
 */
export function acceptTarget(item, state) {
  const rec = recommendationOf(item);
  if (!rec || !item) return null;
  if (item.kind === "decision") {
    const q = (state?.questions || []).find((entry) => entry.id === item.question);
    if (!q) return null;
    const opt = (q.options || []).find((entry) => entry.id === rec.option);
    if (!opt) return null;
    if (q.answer?.choice === opt.id) return null;
    return { kind: "answer", questionId: q.id, choice: opt.id };
  }
  if (item.kind === "confirm") {
    const pkg = (state?.packages || []).find((entry) => entry.id === item.package);
    if (!pkg) return null;
    return { kind: "confirm" };
  }
  return null;
}

function hasOwn(obj, key) {
  return !!obj && typeof obj === "object" && !Array.isArray(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

/** Item diff, package diff, or package.before beside the exact object. */
export function confirmDiff(item, pkg) {
  for (const diff of [item?.diff, pkg?.diff]) {
    if (hasOwn(diff, "before") || hasOwn(diff, "after")) {
      return { before: diff.before, after: hasOwn(diff, "after") ? diff.after : pkg?.object };
    }
  }
  if (hasOwn(pkg, "before")) return { before: pkg.before, after: pkg.object };
  return null;
}

function flatValue(value) {
  if (value == null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function flatten(value, prefix, out) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (!keys.length) out.push([prefix || "(empty)", "{}"]);
    for (const key of keys) flatten(value[key], prefix ? `${prefix}.${key}` : key, out);
    return;
  }
  out.push([prefix || "(value)", flatValue(value)]);
}

/** Rows of key, before, after, and same | changed | added | removed. Text only. */
export function diffRows(before, after) {
  const left = [];
  const right = [];
  flatten(before, "", left);
  flatten(after, "", right);
  const keys = [];
  const seen = new Set();
  for (const [key] of left) if (!seen.has(key)) { seen.add(key); keys.push(key); }
  for (const [key] of right) if (!seen.has(key)) { seen.add(key); keys.push(key); }
  const L = new Map(left);
  const R = new Map(right);
  return keys.map((key) => {
    const hasL = L.has(key);
    const hasR = R.has(key);
    let kind = "same";
    if (!hasL) kind = "added";
    else if (!hasR) kind = "removed";
    else if (L.get(key) !== R.get(key)) kind = "changed";
    return { key, before: hasL ? L.get(key) : "", after: hasR ? R.get(key) : "", kind };
  });
}

const WORK_TYPES = new Set(["pr", "issue", "linear", "url"]);

/** GitHub issue/PR and Linear identifiers taken from the URL text. No network. */
export function detectWorkUrl(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "github.com") {
    const match = url.pathname.match(/^\/[^/]+\/([^/]+)\/(issues|pull)\/(\d+)\/?$/);
    if (!match) return null;
    return { type: match[2] === "pull" ? "pr" : "issue", label: `${match[1]}#${match[3]}` };
  }
  if (host === "linear.app") {
    const match = url.pathname.match(/([A-Za-z][A-Za-z0-9]+-\d+)/);
    if (!match) return { type: "linear", label: "Linear" };
    return { type: "linear", label: match[1].toUpperCase() };
  }
  return null;
}

export function linkKind(link) {
  const explicit = link?.type;
  if (explicit === "pr" || explicit === "issue" || explicit === "linear") return explicit;
  return detectWorkUrl(link?.url)?.type || "url";
}

export function linkLabel(link) {
  const detected = detectWorkUrl(link?.url);
  if (detected?.label) return detected.label;
  if (WORK_TYPES.has(link?.type) && Number.isInteger(link?.number)) return `#${link.number}`;
  if (link?.type === "linear") return "Linear";
  const title = typeof link?.title === "string" ? link.title.trim() : "";
  if (title) return title.length > 42 ? `${title.slice(0, 41)}…` : title;
  return "Link";
}
