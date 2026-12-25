import { dueIn, turn } from "./model.js";
import { isStaleItem } from "./evidence.js";

// One definition per number. Every view counts with these, and every count link
// opens the inbox list built from the same predicate (`?tab=<set>`).

export const isCounted = (it) => it?.status !== "cancelled";
export const isDone = (it) => it?.status === "done";
export const isOpen = (it) => isCounted(it) && !isDone(it);
export const isBlocked = (it) => it?.status === "blocked";
export const isMoving = (it) => it?.status === "in_progress" || it?.status === "in_review";
export const isForYou = (it, state) => turn(it, state) === "you";
export const underAgent = (it, id) => it.agent === id || it.group === id || it.parentAgent === id;

const isStale = (it, { state, now }) => isStaleItem(it, state.project, now);
const isOverdue = (it, { today }) => {
  const days = dueIn(it, today);
  return days != null && days < 0;
};
const isAtRisk = (it, ctx) => isOpen(it) && (isBlocked(it) || isOverdue(it, ctx) || isStale(it, ctx));

/** Named sets a count can open. `turn`-based tabs (open, waiting, resolved) stay in the inbox view. */
export const SETS = {
  all: isCounted,
  work: isOpen,
  done: isDone,
  progress: (it) => it?.status === "in_progress",
  review: (it) => it?.status === "in_review",
  moving: isMoving,
  blocked: isBlocked,
  todo: (it) => isOpen(it) && !isMoving(it) && !isBlocked(it),
  stale: isStale,
  risk: isAtRisk,
  riskwaiting: (it, ctx) => isAtRisk(it, ctx) && turn(it, ctx.state) === "waiting",
};

/** Items of a set. `ctx` needs `state`, `now` and `today` for the stale and risk sets. */
export function inSet(set, items, ctx) {
  return items.filter((it) => SETS[set](it, ctx));
}

/**
 * Closed, added and net change of open items between two daily snapshots: the latest one and the newest
 * one at least `days` before today. Null when there is no such pair, or a gap makes the base too old for the
 * window (a day late is allowed per full week).
 * `points` are burnup() points (cancelled items already out of `total`).
 */
export function movement(points, { today, days }) {
  const latest = points.filter((p) => p.date <= today).at(-1);
  const before = (n) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  const cutoff = before(days);
  const base = points.filter((p) => p.date <= cutoff).at(-1);
  if (!latest || !base || latest.date <= base.date || base.date < before(days + Math.floor(days / 7))) return null;
  const closed = latest.done - base.done;
  const added = latest.total - base.total;
  return { closed, added, net: added - closed, from: base.date, to: latest.date };
}
