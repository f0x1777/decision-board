// The audit log: everything that happened on the board, on one timeline.
// Pure. No DOM. Sources: activity (operator actions and agent updates),
// register (published decisions) and repoActivity (pull request lifecycle).

import { explicitUrl } from "./model.js";
import { decisionVerb, isHumanDecision, zonedParts } from "./analytics.js";
import { normalizeActor } from "./register.js";

/** Display order of the kind filters. */
export const AUDIT_KINDS = ["confirm", "decision", "note", "update", "merge", "release", "opened", "review", "closed", "commit"];

function clean(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function activityKind(entry) {
  if (entry.kind === "note") return "note";
  // Only the operator's own actions are confirmations or decisions; an agent saying "confirmed …" is an update.
  if (!isHumanDecision(entry)) return "update";
  return decisionVerb(entry) === "confirmed" ? "confirm" : "decision";
}

function registerKind(kind) {
  return /confirm/i.test(kind || "") ? "confirm" : "decision";
}

function repoKind(raw) {
  if (raw.type === "pr_merged" || (raw.type === "pr" && raw.state === "merged")) return raw.stage === "released" ? "release" : "merge";
  if (raw.type === "pr_opened" || (raw.type === "pr" && ["open", "draft", "review", "queued"].includes(raw.state))) return "opened";
  if (raw.type === "pr_closed" || (raw.type === "pr" && raw.state === "closed")) return "closed";
  if (raw.type === "review") return "review";
  if (raw.type === "commit") return "commit";
  return null;
}

/**
 * Every dated entry, newest first: { id, at, day, kind, who, text, items, pr }.
 * `who` is "operator", an actor id, or "repo" for repository events. An entry
 * without a valid time is skipped. Unsafe URLs are dropped.
 */
export function auditEntries(state, { tz } = {}) {
  const zone = tz || state?.project?.timezone || "UTC";
  const operator = state?.project?.operator || "";
  const out = [];
  const push = (row, at) => {
    const parts = typeof at === "string" ? zonedParts(at, zone) : null;
    if (!parts) return;
    out.push({ ...row, at: new Date(at).toISOString(), day: parts.day });
  };
  (state?.activity || []).forEach((entry, i) => {
    if (!entry || typeof entry !== "object") return;
    push({ id: clean(entry.id, 60) || `act-${i}`, kind: activityKind(entry), who: normalizeActor(entry.actor, operator), text: clean(entry.text, 600), items: entry.item ? [clean(entry.item, 60)] : [], pr: null }, entry.at);
  });
  (Array.isArray(state?.register) ? state.register : []).forEach((entry, i) => {
    if (!entry || typeof entry !== "object") return;
    const items = (Array.isArray(entry.items) ? entry.items : []).filter((v) => typeof v === "string" && v.trim()).map((v) => clean(v, 60));
    push({ id: clean(entry.id, 60) || `reg-${i}`, kind: registerKind(entry.kind), who: normalizeActor(entry.actor, operator), text: clean(entry.text, 600), items, pr: null }, entry.at);
  });
  (Array.isArray(state?.repoActivity) ? state.repoActivity : []).forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return;
    const kind = repoKind(raw);
    if (!kind) return;
    const number = Number.isInteger(raw.number) ? raw.number : null;
    const text = clean(raw.title, 300) || (number != null ? `#${number}` : clean(raw.sha, 12) || kind);
    const at = (kind === "merge" || kind === "release") && typeof raw.mergedAt === "string" && !Number.isNaN(Date.parse(raw.mergedAt)) ? raw.mergedAt : raw.at;
    push({ id: `repo-${i}`, kind, who: "repo", text, items: raw.item ? [clean(raw.item, 60)] : [], pr: number != null || raw.url ? { number, url: explicitUrl(raw.url), label: number != null ? `#${number}` : clean(raw.sha, 7) || (kind === "commit" ? "commit" : "PR") } : null }, at);
  });
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return out;
}

/** Counts by kind for entries in the seven days up to `now`. */
export function auditSummary(rows, now) {
  const since = now.getTime() - 7 * 86400000;
  const out = {};
  for (const r of rows) {
    const t = Date.parse(r.at);
    if (t >= since && t <= now.getTime() + 60000) out[r.kind] = (out[r.kind] || 0) + 1;
  }
  return out;
}

/** `kinds`: a Set (empty or absent = all). `who`: an exact who. `q`: case-insensitive over text, kind, who, items and PR number. */
export function filterAudit(rows, { kinds = null, who = "", q = "" } = {}) {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => {
    if (kinds && kinds.size && !kinds.has(r.kind)) return false;
    if (who && r.who !== who) return false;
    if (!needle) return true;
    const hay = [r.text, r.kind, r.who, ...r.items, r.pr?.number != null ? `#${r.pr.number}` : ""].join(" ").toLowerCase();
    return hay.includes(needle);
  });
}
