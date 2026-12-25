// The decisions register: numbered decisions the agent publishes in `register`,
// plus what the operator decided on the board (confirmations, answers, choices).
// Pure. No DOM.

import { t, lazyPair } from "./i18n.js";
import { addDays, explicitUrl, isoDay, parseDay, questionFor } from "./model.js";
import { decisionVerb, isHumanDecision, zonedParts } from "./analytics.js";

export const RANGES = [
  lazyPair("all", "s.register.all"),
  lazyPair("today", "s.register.today"),
  lazyPair("7d", "range.7d"),
  lazyPair("30d", "range.30d"),
  lazyPair("custom", "s.register.custom"),
];

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** "operator" for the project's operator (by id or the word), "agent" stays, anything else is a name or id. */
export function normalizeActor(actor, operatorId) {
  const a = cleanText(actor, 60);
  if (!a) return "agent";
  if (a === "operator" || (operatorId && a === operatorId)) return "operator";
  return a;
}

const KIND_OF_VERB = { confirmed: "confirmation", answered: "answer" };

// An agent writing in Spanish publishes the same kinds under other words; one filter entry for each.
const KIND_ALIASES = {
  "decisión": "decision", "confirmación": "confirmation", "respuesta": "answer", "alcance": "scope",
  "prioridad": "priority", "política": "policy", "riesgo": "risk", "nota": "note",
};

/** "D12" sorts after "D9". Compares by the number in the id, then the text. */
function idOrder(a, b) {
  const na = Number((String(a).match(/\d+/) || [NaN])[0]);
  const nb = Number((String(b).match(/\d+/) || [NaN])[0]);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return String(a).localeCompare(String(b));
}

/**
 * Every register entry, newest first. Agent entries come from `state.register`.
 * Board entries are the operator's own confirmations, answers, and choices
 * from the overlay (activity lines marked human). An entry with no valid `at`
 * is skipped. `items` is cut to ids; an id that is not an item is kept as text.
 */
export function collectRegister(state, { tz } = {}) {
  const zone = tz || state?.project?.timezone || "UTC";
  const operator = state?.project?.operator || "";
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(state?.register) ? state.register : []) {
    if (!raw || typeof raw !== "object") continue;
    const id = cleanText(raw.id, 40);
    const parts = typeof raw.at === "string" ? zonedParts(raw.at, zone) : null;
    const text = cleanText(raw.text, 800);
    if (!id || !parts || !text || seen.has(id)) continue;
    seen.add(id);
    const source = cleanText(raw.source, 200);
    out.push({
      id,
      at: new Date(raw.at).toISOString(),
      day: parts.day,
      actor: normalizeActor(raw.actor, operator),
      kind: KIND_ALIASES[cleanText(raw.kind, 30).toLowerCase()] || cleanText(raw.kind, 30).toLowerCase() || "decision",
      text,
      items: (Array.isArray(raw.items) ? raw.items : []).filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim()),
      source,
      sourceUrl: explicitUrl(source),
      origin: "agent",
    });
  }
  for (const entry of state?.activity || []) {
    if (!isHumanDecision(entry)) continue;
    const parts = zonedParts(entry.at, zone);
    if (!parts) continue;
    const id = `H-${cleanText(entry.id, 40) || entry.at}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      at: new Date(entry.at).toISOString(),
      day: parts.day,
      actor: "operator",
      kind: KIND_OF_VERB[decisionVerb(entry)] || "decision",
      verb: decisionVerb(entry),
      text: cleanText(entry.text, 800),
      items: entry.item ? [entry.item] : [],
      source: "",
      sourceUrl: null,
      origin: "board",
    });
  }
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : idOrder(b.id, a.id)));
  return out;
}

/** The days `from`..`to` (inclusive, YYYY-MM-DD) for a preset. `today` is a YYYY-MM-DD day. Null means no limit. */
export function rangeFor(preset, today, custom = {}) {
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: isoDay(addDays(parseDay(today), -6)), to: today };
  if (preset === "30d") return { from: isoDay(addDays(parseDay(today), -29)), to: today };
  if (preset === "custom") {
    const ok = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
    const from = ok(custom.from) ? custom.from : null;
    const to = ok(custom.to) ? custom.to : null;
    if (from && to && from > to) return { from: to, to: from };
    return { from, to };
  }
  return { from: null, to: null };
}

/**
 * Filters: `q` (case-insensitive over id, text, kind, who, source, item ids),
 * `who` ("operator", "agent", or an actor name), `kind`, `item` (an item id),
 * and `range` ({from, to}, days in the project zone).
 */
export function filterRegister(entries, { q = "", who = "", kind = "", item = "", range = null } = {}) {
  const needle = String(q || "").trim().toLowerCase();
  return entries.filter((e) => {
    if (who && e.actor !== who) return false;
    if (kind && e.kind !== kind) return false;
    if (item && !e.items.includes(item)) return false;
    if (range?.from && e.day < range.from) return false;
    if (range?.to && e.day > range.to) return false;
    if (needle) {
      const hay = [e.id, e.text, e.kind, e.actor, e.source, ...e.items].join(" ").toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

/** [{day, entries}] in the order the entries arrive (newest day first for collectRegister output). */
export function groupByDay(entries) {
  const groups = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last && last.day === e.day) last.entries.push(e);
    else groups.push({ day: e.day, entries: [e] });
  }
  return groups;
}

/** Values that the Who and Kind filters can pick, from the entries themselves. */
export function registerFacets(entries) {
  const who = new Set();
  const kinds = new Set();
  for (const e of entries) {
    who.add(e.actor);
    kinds.add(e.kind);
  }
  const rank = (a) => (a === "operator" ? 0 : a === "agent" ? 1 : 2);
  return {
    who: [...who].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)),
    kinds: [...kinds].sort(),
  };
}

/** Entries that mention an item, newest first. */
export function decisionsForItem(entries, itemId) {
  return entries.filter((e) => e.items.includes(itemId));
}

/** Show the register in the nav only when it has something. */
export function hasRegister(state) {
  return Array.isArray(state?.register) ? state.register.length > 0 : false;
}

const CLOSED = new Set(["done", "cancelled"]);

/**
 * "executed" when the entry names at least one item, every name is a board
 * item, and each is done or cancelled; otherwise "answered". A name that is
 * not on the board keeps it answered: nothing proves that part ran.
 */
export function decisionStatus(entry, state, byId = null) {
  // "Not yet" deferred the approval: whatever happens to the item later, it was not executed.
  if (entry?.origin === "board" && decisionVerb(entry) === "not_yet") return "answered";
  const index = byId || new Map((state?.items || []).map((it) => [it.id, it]));
  const known = (entry?.items || []).map((id) => index.get(id)).filter(Boolean);
  return known.length && known.length === (entry?.items || []).length && known.every((it) => CLOSED.has(it.status)) ? "executed" : "answered";
}

/**
 * The chosen option when the text names it: an option letter followed by a
 * quoted label (« », “ ” or " "), or "decided: X". Null otherwise: a guess
 * would put words in the operator's mouth.
 */
export function parseChoice(text) {
  const s = String(text || "");
  // The board's own record of an answer: "answered B · Drop" ("respondió B · Drop").
  const answered = s.match(/^(?:answered|respondió)\s+([A-Z])\b(?:\s*·\s*(.{1,80}))?/);
  if (answered) return { id: answered[1], label: (answered[2] || "").trim() };
  const decided = s.match(/^(?:decided|decidió):\s*([A-Z])\b/);
  if (decided) return { id: decided[1], label: "" };
  // A published entry: the option comes first, after an optional "q-id:" style prefix.
  const quoted = s.match(/^(?:[^:«“"]{0,60}:\s*)?([A-Z])\s*[«“"]([^»”"]{1,80})[»”"]/);
  if (quoted) return { id: quoted[1], label: quoted[2].trim() };
  return null;
}

/**
 * Board decisions and confirmations waiting on the operator, oldest ask first:
 * { id, status: "pending", at, title, kind, options, recommended, item }.
 * `turnOf(item)` is the board's turn function.
 */
export function pendingDecisions(state, turnOf) {
  const sprint = state?.currentSprint;
  return (state?.items || [])
    // Only the current sprint: an older sprint's form is read-only.
    .filter((it) => it && (it.kind === "decision" || it.kind === "confirm") && (!sprint || !it.sprint || it.sprint === sprint) && turnOf(it) === "you")
    .map((it) => {
      const q = questionFor(it, state);
      const rec = q?.recommended ? (q.options || []).find((o) => o && o.id === q.recommended) : null;
      return {
        id: it.id,
        status: "pending",
        at: it.askedAt || it.updatedAt || null,
        title: it.title,
        kind: it.kind,
        options: Array.isArray(q?.options) ? q.options.length : 0,
        recommended: rec?.label || q?.recommended || "",
        item: it.id,
      };
    })
    .sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
}
