// Nested cards: an item may name another item as its `parent`. Pure helpers, no DOM.
// The data status is never changed here; "ready to continue" is only derived for display.

export const MAX_DEPTH = 2;
const parentId = (it) => (typeof it?.parent === "string" && it.parent ? it.parent : null);

/** Answered: the answer is newer than the ask and the operator owes nothing. Same rule as the Answered section. */
export function isAnswered(it) {
  return Boolean(it && it.needs !== "you" && it.lastAnswer?.at && (!it.askedAt || it.lastAnswer.at > it.askedAt));
}

/** A child counts as settled when it is done or answered. */
export const isSettled = (it) => Boolean(it && (it.status === "done" || isAnswered(it)));

export function childrenOf(items, id) {
  return (items || []).filter((it) => it && parentId(it) === id && it.id !== id);
}

/** The parent item, or null when there is none or it does not exist. */
export function parentOf(items, it) {
  const pid = parentId(it);
  return pid ? (items || []).find((x) => x && x.id === pid) || null : null;
}

/** { done, total } over the direct children. Cancelled children are not counted. */
export function childProgress(items, id) {
  const kids = childrenOf(items, id).filter((c) => c.status !== "cancelled");
  return { done: kids.filter(isSettled).length, total: kids.length };
}

/** True when the parent has children and every one is done or answered. Display only. */
export function readyToContinue(items, parent) {
  if (!parent || parent.status === "done" || parent.status === "cancelled") return false;
  const { done, total } = childProgress(items, parent.id);
  return total > 0 && done === total;
}

/** Problems for the board validator: missing parent, self parent, cycle, depth over MAX_DEPTH. */
export function parentProblems(items) {
  const list = (items || []).filter(Boolean);
  const byId = new Map(list.map((it) => [it.id, it]));
  const out = [];
  for (const it of list) {
    if (it.parent == null) continue;
    if (typeof it.parent !== "string" || !it.parent) {
      out.push(`item ${it.id}: parent must be an item id`);
      continue;
    }
    if (it.parent === it.id) {
      out.push(`item ${it.id}: parent points at itself (cycle)`);
      continue;
    }
    if (!byId.has(it.parent)) {
      out.push(`item ${it.id}: parent "${it.parent}" does not exist`);
      continue;
    }
    const seen = new Set([it.id]);
    let depth = 1;
    let cur = byId.get(it.parent);
    let cycle = false;
    while (cur) {
      if (seen.has(cur.id)) {
        cycle = true;
        break;
      }
      seen.add(cur.id);
      const next = parentId(cur);
      if (!next) break;
      depth += 1;
      cur = byId.get(next);
    }
    if (cycle) out.push(`item ${it.id}: parent chain loops back (cycle)`);
    else if (depth > MAX_DEPTH) out.push(`item ${it.id}: nested ${depth} levels deep (the limit is ${MAX_DEPTH}: a card, its children and their children)`);
  }
  return out;
}

/**
 * Group a list for display: children follow their parent, in list order. A child whose parent is not in
 * the list (filtered out, other tab) stays a top-level row. Returns [{ item, children: [{ item, children }] }].
 */
export function nestRows(list) {
  const items = (list || []).filter(Boolean);
  const ids = new Set(items.map((it) => it.id));
  const kids = new Map();
  const roots = [];
  for (const it of items) {
    const pid = parentId(it);
    if (pid && pid !== it.id && ids.has(pid)) {
      if (!kids.has(pid)) kids.set(pid, []);
      kids.get(pid).push(it);
    } else roots.push(it);
  }
  const seen = new Set();
  const build = (it) => {
    seen.add(it.id);
    return { item: it, children: (kids.get(it.id) || []).filter((c) => !seen.has(c.id)).map(build) };
  };
  const rows = roots.map(build);
  // A cycle leaves its members without a root; show them on their own rather than losing them.
  for (const it of items) if (!seen.has(it.id)) rows.push(build(it));
  return rows;
}

/** nestRows flattened to the order it displays. */
export function nestedOrder(list) {
  const out = [];
  const walk = (rows) => {
    for (const r of rows) {
      out.push(r.item);
      walk(r.children);
    }
  };
  walk(nestRows(list));
  return out;
}
