import { t } from "./i18n.js";
// Planned versus achieved when cards move between sprints. Pure helpers, no DOM.
//
// An item may carry `plannedSprint`: the sprint it was first planned in. When it differs from `sprint`,
// the card moved. The sprint it left reports its original plan (everything planned there, moved or not)
// next to what stayed; the sprint it joined marks it "from <month>".
// Cancelled items are out of scope, as in sprintProgress.

const live = (it) => it && it.status !== "cancelled";
const pct = (n, d) => (d ? Math.floor((n / d) * 100) : 0);

/** The sprint id an item was planned in: `plannedSprint`, else the sprint it is in now. */
export const plannedOf = (it) => (typeof it?.plannedSprint === "string" && it.plannedSprint ? it.plannedSprint : it?.sprint);

/** The sprint id a moved item came from, or null when it never moved (or its plan equals its sprint). */
export function movedFrom(it) {
  const p = typeof it?.plannedSprint === "string" ? it.plannedSprint : "";
  return p && p !== it.sprint ? p : null;
}

/**
 * The original plan of one sprint, optionally for one lane.
 *   planned  items planned in the sprint (still there or moved away)
 *   done     of those, how many are done (wherever they are now)
 *   moved    planned here, now in another sprint; `movedTo` lists those sprint ids
 *   kept     planned here and still here (planned - moved); keptDone of them are done
 * Percentages are rounded down like sprintProgress, so 100% means all of it. Null when nothing moved
 * out of the sprint: then the plan is the sprint and the usual progress line says it all.
 */
export function planProgress(items, sprintId, { lane } = {}) {
  const planned = (Array.isArray(items) ? items : []).filter((it) => live(it) && plannedOf(it) === sprintId && (!lane || it.lane === lane));
  const movedItems = planned.filter((it) => it.sprint !== sprintId);
  if (!movedItems.length) return null;
  const kept = planned.filter((it) => it.sprint === sprintId);
  const done = planned.filter((it) => it.status === "done").length;
  const keptDone = kept.filter((it) => it.status === "done").length;
  return {
    planned: planned.length,
    done,
    pct: pct(done, planned.length),
    moved: movedItems.length,
    movedTo: [...new Set(movedItems.map((it) => it.sprint))],
    kept: kept.length,
    keptDone,
    keptPct: pct(keptDone, kept.length),
  };
}

/** Lane ids that have items moved out of the sprint, so a lane whose cards all moved still gets a row. */
export function lanesWithMoves(items, sprintId) {
  const ids = new Set();
  for (const it of Array.isArray(items) ? items : []) if (live(it) && plannedOf(it) === sprintId && it.sprint !== sprintId) ids.add(it.lane || "");
  return ids;
}

/** Problems for the board validator: a plannedSprint that names no sprint on the board. */
export function plannedSprintProblems(items, sprints) {
  const ids = new Set((sprints || []).map((s) => s?.id));
  if (!ids.size) return [];
  const out = [];
  for (const it of items || []) {
    if (it?.plannedSprint != null && !ids.has(it.plannedSprint)) out.push(t("s.plan.itemPlannedsprintIsNotA", { 0: it.id, 1: it.plannedSprint }));
  }
  return out;
}
