// The sort order of the lane table. Pure: no DOM, no storage.

/** Sortable columns and the direction a first click gives: names ascend, numbers descend. */
export const LANE_SORTS = { name: "asc", done: "desc", left: "desc", blocked: "desc", pct: "desc" };
export const DEFAULT_LANE_SORT = { key: "left", dir: "desc" };

/** "left:desc" and friends; anything else is the default (most work left first). */
export function parseLaneSort(raw) {
  const [key, dir] = String(raw || "").split(":");
  return Object.hasOwn(LANE_SORTS, key) && (dir === "asc" || dir === "desc") ? { key, dir } : { ...DEFAULT_LANE_SORT };
}

/** The sort after a header click. */
export function nextLaneSort(sort, key) {
  if (sort.key !== key) return { key, dir: LANE_SORTS[key] };
  return { key, dir: sort.dir === "asc" ? "desc" : "asc" };
}

/**
 * Rows ({name, total, done, left, blocked, pct}) in `sort` order. Rows given in board lane order keep it
 * when equal, in both directions. Rows with no tasks always go last.
 */
export function sortLanes(rows, sort, locale = "en") {
  const sign = sort.dir === "asc" ? 1 : -1;
  const compare = sort.key === "name" ? (a, b) => a.name.localeCompare(b.name, locale) : (a, b) => a[sort.key] - b[sort.key];
  const filled = rows.filter((r) => r.total).sort((a, b) => sign * compare(a, b));
  const empty = rows.filter((r) => !r.total);
  if (sort.key === "name") empty.sort((a, b) => sign * compare(a, b));
  return [...filled, ...empty];
}
