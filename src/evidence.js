// Status from evidence: what an item's linked pull requests say its status is, and which open items nobody
// has touched for a while. Pure functions; the page and scripts/check-refs.mjs share them.

const TERMINAL = new Set(["merged", "closed"]);

/**
 * The status an item's pull request links prove, or null when they prove nothing.
 *
 * - Only tasks (`kind` "task" or absent) that are not done, and not marked `until: "manual"`, are derived.
 *   A decision closes with its answer and a confirmation with its confirmation, never with a PR.
 * - Every `type: "pr"` link must be `merged` or `closed`, and at least one merged. One open (or stateless) PR,
 *   no PR links, or only closed-unmerged PRs: null.
 * - `until: "prod"`: done only when every merged PR has `stage: "released"` (in production). Until then the
 *   item is `blocked`, with a reason naming how many are released.
 *
 * Returns { status: "done" | "blocked", reason }.
 */
export function evidenceStatus(item) {
  if (!item || (item.kind && item.kind !== "task") || item.status === "done" || item.until === "manual") return null;
  const prs = (Array.isArray(item.links) ? item.links : []).filter((l) => l && l.type === "pr");
  if (!prs.length || !prs.every((l) => TERMINAL.has(l.state))) return null;
  const merged = prs.filter((l) => l.state === "merged");
  if (!merged.length) return null;
  if (item.until === "prod") {
    const released = merged.filter((l) => l.stage === "released").length;
    if (released < merged.length) {
      return { status: "blocked", reason: `Merged, waiting for release (${released}/${merged.length} PRs released).` };
    }
    return { status: "done", reason: `All ${merged.length} merged PRs are released.` };
  }
  return { status: "done", reason: `All ${prs.length} linked PRs are merged or closed (${merged.length} merged).` };
}

/** Hours after which an open item without an update counts as stale: `project.itemStaleAfterHours`, default 24. */
export function itemStaleAfterHours(project) {
  const v = Number(project?.itemStaleAfterHours);
  return Number.isFinite(v) && v > 0 ? v : 24;
}

/**
 * An open item whose `updatedAt` is older than itemStaleAfterHours. Done items and items without a valid
 * `updatedAt` are never stale (no evidence either way).
 */
export function isStaleItem(item, project, now) {
  if (!item || item.status === "done" || !item.updatedAt || !(now instanceof Date)) return false;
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
    const id = it?.id;
    if (id == null) continue;
    if (seen.has(id) && !dup.includes(id)) dup.push(id);
    seen.add(id);
  }
  return dup;
}
