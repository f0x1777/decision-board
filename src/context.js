// Optional extra context for a decision or a confirmation: validation and what to show.
// Pure: no DOM here. The view is src/views/context.js.

export const GRAPHIC_KINDS = ["parts", "bars", "steps"];
export const STEP_STATES = ["done", "now", "todo"];
export const MAX_CONTEXT_ROWS = 8;
/** A confirmation has no question: its two answers are the two buttons. */
export const CONFIRM_OPTION_IDS = ["confirm", "not_yet"];

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" && v.trim() ? v.trim() : "");

function readGraphic(raw, problems) {
  if (!isObject(raw)) return void problems.push("graphic must be an object");
  if (!GRAPHIC_KINDS.includes(raw.kind)) return void problems.push(`graphic.kind must be one of ${GRAPHIC_KINDS.join(", ")}`);
  const steps = raw.kind === "steps";
  const key = steps ? "steps" : "rows";
  const list = raw[key];
  const good = (r) =>
    isObject(r) && text(r.label) && (steps ? STEP_STATES.includes(r.state) : Number.isFinite(r.value) && r.value >= 0);
  if (!text(raw.title)) return void problems.push("graphic.title is missing");
  if (!Array.isArray(list) || !list.length || list.length > MAX_CONTEXT_ROWS || !list.every(good)) {
    const shape = steps ? `{label, state: ${STEP_STATES.join("|")}}` : "{label, value: 0 or more}";
    return void problems.push(`graphic.${key} must hold 1 to ${MAX_CONTEXT_ROWS} entries of ${shape}`);
  }
  if (raw.kind === "parts" && !list.some((r) => r.value > 0)) return void problems.push("graphic.rows of parts must add up to more than 0");
  return { kind: raw.kind, title: text(raw.title), note: text(raw.note), [key]: list };
}

/**
 * Reads a `context` object against the option ids it may name. Invalid parts are
 * left out of `context` and described in `problems`.
 */
export function readContext(raw, optionIds = []) {
  const problems = [];
  const context = { why: "", ifNoAnswer: "", options: {}, graphic: null };
  if (raw == null) return { context, problems };
  if (!isObject(raw)) return { context, problems: ["context must be an object"] };
  for (const key of ["why", "ifNoAnswer"]) {
    if (raw[key] == null) continue;
    if (text(raw[key])) context[key] = text(raw[key]);
    else problems.push(`${key} must be a non-empty string`);
  }
  if (raw.options != null) {
    if (!isObject(raw.options)) problems.push("options must map option ids to text");
    else {
      for (const [id, value] of Object.entries(raw.options)) {
        if (!optionIds.includes(id)) problems.push(`options names "${id}", which is not an option (${optionIds.join(", ") || "none"})`);
        else if (!text(value)) problems.push(`options.${id} must be a non-empty string`);
        else context.options[id] = text(value);
      }
    }
  }
  if (raw.graphic != null) context.graphic = readGraphic(raw.graphic, problems) || null;
  return { context, problems };
}

export const optionIdsOf = (question) => (question?.options || []).map((o) => o.id);

/**
 * What the "More context" block shows, or null when there is nothing to add.
 * A written context wins (the question's, then the item's when `main`). Without
 * one, only what the card does not already show is derived: the summary hidden
 * behind a lede, and, where the package is not printed, what it changes.
 */
export function contextFor(item, { question = null, pkg = null, main = true, packageShown = true } = {}) {
  const written = question?.context ?? (main ? item?.context : null);
  let context;
  let derived = [];
  if (written != null) {
    context = readContext(written, question ? optionIdsOf(question) : CONFIRM_OPTION_IDS).context;
  } else {
    const summary = text(item?.summary);
    const lede = text(item?.lede);
    context = readContext(null).context;
    if (main && lede && summary && summary !== lede) {
      // A card summary is not a written reason, so it gets a neutral heading.
      context.why = summary;
      context.whyKey = "ctx.about";
    }
    if (pkg && !packageShown) {
      derived = [
        { key: "ctx.changes", text: text(pkg.changes) },
        { key: "ctx.undo", text: text(pkg.undo) },
      ].filter((d) => d.text);
    }
  }
  const empty = !context.why && !context.ifNoAnswer && !context.graphic && !Object.keys(context.options).length && !derived.length;
  return empty ? null : { ...context, derived };
}
