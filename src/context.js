// The minimum an operator card says before it asks for anything.
// Pure helpers shared by the views and scripts/check-refs.mjs.

import { needsOperator } from "./action.js";
import { packageFor, questionFor } from "./model.js";

/** Parts of `item.context`, in reading order, with the fewest characters each may have (null: optional). */
export const CONTEXT_PARTS = [
  ["what", 60],
  ["today", 40],
  ["effect", 40],
  ["others", null],
  ["risk", 40],
  ["yourPart", 10],
  ["why", 30],
];

const text = (v) => (typeof v === "string" ? v.trim() : "");

/** [{ key, text }] for the parts that have text, in reading order. */
export function contextParts(item) {
  const c = item?.context;
  if (!c || typeof c !== "object" || Array.isArray(c)) return [];
  return CONTEXT_PARTS.map(([key]) => ({ key, text: text(c[key]) })).filter((p) => p.text);
}

/** What an open decision or confirmation still lacks for the operator to answer from the card alone. */
export function contextProblems(item, state) {
  if (!item || (item.kind !== "decision" && item.kind !== "confirm") || !needsOperator(item, state)) return [];
  const out = [];
  const have = new Map(contextParts(item).map((p) => [p.key, p.text]));
  for (const [key, min] of CONTEXT_PARTS) {
    if (min === null) continue;
    const length = have.get(key)?.length ?? 0;
    if (!length) out.push(`context.${key} is missing`);
    else if (length < min) out.push(`context.${key} is too short (${length} characters, at least ${min})`);
  }
  if (!text(item.due)) out.push("due is missing (when the answer is needed)");
  if (item.kind === "decision") {
    const q = questionFor(item, state);
    if (q) {
      const options = Array.isArray(q.options) ? q.options : [];
      if (!have.has("others") && options.length > 1) out.push("context.others is missing (what the other options lead to)");
      for (const o of options) if (!text(o?.detail)) out.push(`option ${o?.id}: detail is missing (its consequence in one line)`);
      if (!options.some((o) => o?.id === q.recommended)) out.push("the question recommends no option");
    }
  } else {
    const p = packageFor(item, state);
    if (p) {
      for (const key of ["what", "changes", "irreversible", "undo"]) if (!text(p[key])) out.push(`package.${key} is missing`);
      if (!p.object || typeof p.object !== "object" || !Object.keys(p.object).length) out.push("package.object is empty (nothing exact to confirm)");
    }
  }
  return out;
}
