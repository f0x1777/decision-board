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
