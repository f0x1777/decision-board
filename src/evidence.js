import { t } from "./i18n.js";
// Status from evidence: what an item's linked pull requests say its status is, and which open items nobody
// has touched for a while. Pure functions; the page and scripts/check-refs.mjs share them.

const TERMINAL = new Set(["merged", "closed"]);

/**
 * The status an item's pull request links prove, or null when they prove nothing.
 *
 * - Only agent tasks (`kind` "task" or absent, `needs: "agent"`) that are not done or cancelled and not marked
 *   `until: "manual"` are derived. A task without `needs` is the operator's, as the page reads it. A decision
 *   closes with its answer, a confirmation with its confirmation and an operator task when the operator does
 *   it, never with a PR.
 * - `until: "prod"` items are checked even when done: done with a merged PR that is not released is blocked.
 * - Every `type: "pr"` link must be `merged` or `closed`, and at least one merged. One open (or stateless) PR,
 *   no PR links, or only closed-unmerged PRs: null.
 * - `until: "prod"`: done only when every merged PR has `stage: "released"` (in production). Until then the
 *   item is `blocked`, with a reason naming how many are released.
 *
 * Returns { status: "done" | "blocked", reason }.
 */
export function evidenceStatus(item) {
  if (!item || (item.kind && item.kind !== "task") || item.needs !== "agent" || item.until === "manual" || item.status === "cancelled") return null;
  if (item.status === "done" && item.until !== "prod") return null;
  const prs = (Array.isArray(item.links) ? item.links : []).filter((l) => l && l.type === "pr");
  const waiting = (list) => {
    const released = list.filter((l) => l.stage === "released").length;
    return { status: "blocked", reason: t("s.evidence.mergedWaitingForReleasePrs", { 0: released, 1: list.length }) };
  };
  if (item.status === "done") {
    // until: "prod" and done: any merged PR that is not released yet makes done untrue.
    const merged = prs.filter((l) => l.state === "merged");
    return merged.some((l) => l.stage !== "released") ? waiting(merged) : null;
  }
  if (!prs.length || !prs.every((l) => TERMINAL.has(l.state))) return null;
  const merged = prs.filter((l) => l.state === "merged");
  if (!merged.length) return null;
  if (item.until === "prod") {
    if (merged.some((l) => l.stage !== "released")) return waiting(merged);
    return { status: "done", reason: t("s.evidence.allMergedPrsAreReleased", { 0: merged.length }) };
  }
  return { status: "done", reason: t("s.evidence.allLinkedPrsAreMerged", { 0: prs.length, 1: merged.length }) };
}

/** Hours after which an open item without an update counts as stale: `project.itemStaleAfterHours`, default 24. */
export function itemStaleAfterHours(project) {
  const v = project?.itemStaleAfterHours;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 24;
}

/**
 * An open item whose `updatedAt` is older than itemStaleAfterHours. Done and cancelled items, and items without a valid
 * `updatedAt` are never stale (no evidence either way).
 */
export function isStaleItem(item, project, now) {
  if (!item || item.status === "done" || item.status === "cancelled" || typeof item.updatedAt !== "string" || !(now instanceof Date)) return false;
  const t = new Date(item.updatedAt).getTime();
  if (Number.isNaN(t)) return false;
  return now.getTime() - t > itemStaleAfterHours(project) * 3600000;
}

/** Stale open items, oldest update first. */
export function staleItems(items, project, now) {
  return (Array.isArray(items) ? items : [])
    .filter((it) => isStaleItem(it, project, now))
    .sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));
}

/** Item ids that appear more than once, in first-seen order. */
export function duplicateIds(items) {
  const seen = new Set();
  const dup = [];
  for (const it of Array.isArray(items) ? items : []) {
    const id = typeof it?.id === "string" ? it.id.trim() : it?.id;  // the page trims ids
    if (id == null || id === "") continue;
    if (seen.has(id) && !dup.includes(id)) dup.push(id);
    seen.add(id);
  }
  return dup;
}
