// Pure routing for one board or several. No DOM, no storage.

import { sanitizeColor } from "./model.js";

const VIEWS = new Set(["inbox", "overview", "analytics", "models", "stack", "team", "roadmap", "register", "log", "settings", "needs", "reference", "goals"]);

/** View ids a board may name in project.home. "needs" is the multi-board roll-up and "settings" is a utility. */
export const HOME_VIEWS = ["inbox", "overview", "analytics", "models", "stack", "team", "roadmap", "register", "log", "reference", "goals"];
const ID = /^[A-Za-z0-9._-]+$/;

function sourceOf(src) {
  if (typeof src === "string" && src.trim()) return src.trim();
  if (!Array.isArray(src) || !src.length) return null;
  const list = [];
  for (const entry of src) {
    if (typeof entry !== "string" || !entry.trim()) return null;
    list.push(entry.trim());
  }
  return list;
}

export function parseManifest(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.boards)) return [];
  const out = [];
  const seen = new Set();
  for (const row of value.boards) {
    if (!row || typeof row !== "object") continue;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const src = sourceOf(row.src);
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : id;
    if (!ID.test(id) || !src || seen.has(id)) continue;
    seen.add(id);
    const color = sanitizeColor(row.color);
    const entry = { id, name, src };
    if (color) entry.color = color;
    out.push(entry);
  }
  return out;
}

export function chooseMain(ids, lastId) {
  if (typeof lastId === "string" && ids.includes(lastId)) return lastId;
  return ids[0] || null;
}

/** Same-origin board URL. Rejects other origins and odd protocols. */
export function sameOriginBoardUrl(src, baseHref) {
  if (!src || /\s/.test(src)) return null;
  try {
    const url = new URL(src, baseHref);
    const base = new URL(baseHref);
    if (url.origin !== base.origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "file:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function queryId(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return ID.test(text) ? text : null;
}

/** A free short label (a rigor tier). Any text up to 40 characters; the URL API does the escaping. */
function queryLabel(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return text && text.length <= 40 ? text : null;
}

export function formatProjectHash({ multi, projectId, view, itemId, sprint, lane, tab, agent, rigor }) {
  const v = VIEWS.has(view) ? view : "inbox";
  const qs = new URLSearchParams();
  if (sprint) qs.set("sprint", sprint);
  if (lane) qs.set("lane", lane);
  if (tab) qs.set("tab", tab);
  if (queryId(agent)) qs.set("agent", queryId(agent));
  if (queryLabel(rigor)) qs.set("rigor", queryLabel(rigor));
  const q = qs.toString();
  const item = v === "inbox" && itemId ? `/${encodeURIComponent(itemId)}` : "";
  const tail = `${item}${q ? `?${q}` : ""}`;
  if (!multi) return `#${v}${tail}`;
  return `#/p/${encodeURIComponent(projectId)}/${v}${tail}`;
}

function splitHash(hash) {
  let raw = String(hash || "");
  if (raw.startsWith("#")) raw = raw.slice(1);
  let qAt = raw.indexOf("?");
  if (qAt < 0) {
    // A fully encoded hash (%3F for "?") is decoded once, then split.
    try {
      raw = decodeURIComponent(raw);
    } catch {
      /* keep the raw hash */
    }
    qAt = raw.indexOf("?");
  }
  let path = qAt >= 0 ? raw.slice(0, qAt) : raw;
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep the raw path */
  }
  // URLSearchParams decodes the query once; decoding it here too would turn %2B into a space.
  const params = new URLSearchParams(qAt >= 0 ? raw.slice(qAt + 1) : "");
  return {
    parts: path.split("/").filter(Boolean),
    sprint: params.get("sprint"),
    lane: params.get("lane"),
    tab: params.get("tab"),
    agent: params.get("agent"),
    rigor: params.get("rigor"),
  };
}

/**
 * Read a hash. When `redirect` is set, the address bar should become that
 * hash. One project keeps `#inbox`. Several projects use `#/p/<id>/<view>`.
 * A bare `#inbox` opens the main project, or the first one.
 */
export function parseLocationHash(hash, { multi = false, ids = [], mainId = null, homeOf = null, foldsReference = null } = {}) {
  const fallback = chooseMain(ids, mainId);
  const { parts, sprint, lane, tab, agent, rigor } = splitHash(hash);
  const agentId = queryId(agent);
  const rigorLabel = queryLabel(rigor);
  let bare = !parts.length; // no view named: the board decides (project.home)
  let projectId = fallback;
  let view = "inbox";
  let itemId = null;
  let shaped = !multi && parts[0] !== "p" && parts[0] !== "needs";

  if (parts[0] === "p" && parts[1]) {
    const requested = parts[1];
    const known = ids.includes(requested);
    projectId = known ? requested : fallback;
    bare = !VIEWS.has(parts[2]); // a missing or unknown view: the board decides
    view = VIEWS.has(parts[2]) ? parts[2] : "inbox";
    itemId = view === "inbox" ? parts[3] || null : null;
    shaped = multi && known && VIEWS.has(parts[2] || "inbox");
  } else if (parts[0] === "needs") {
    view = multi ? "needs" : "inbox";
    bare = !multi; // Needs you exists only with several projects: otherwise the board decides
    shaped = false;
  } else if (parts[0] && VIEWS.has(parts[0])) {
    view = parts[0];
    itemId = view === "inbox" ? parts[1] || null : null;
    shaped = !multi;
  } else if (parts.length) {
    shaped = false;
    bare = true; // an unknown view name: the board decides
  }

  if (!multi && view === "needs") {
    view = "inbox";
    bare = true;
  }
  if (multi && !ids.includes(projectId)) projectId = fallback;
  if (bare && typeof homeOf === "function") {
    const home = homeOf(projectId);
    if (HOME_VIEWS.includes(home)) view = home;
  }

  if (view === "stack") {
    // #stack is the old name of #models: it keeps working and lands on the new address.
    view = "models";
    shaped = false;
  }
  if (view === "reference" && typeof foldsReference === "function" && foldsReference(projectId)) {
    // A board with models shows its reference notes on the Models screen.
    view = "models";
    shaped = false;
  }
  const canonical = formatProjectHash({ multi, projectId, view, itemId, sprint, lane, tab, agent: agentId, rigor: rigorLabel });
  const current = hash ? (String(hash).startsWith("#") ? String(hash) : `#${hash}`) : "";
  let redirect = null;
  if (multi) {
    if (!shaped || canonical !== current) redirect = canonical;
  } else if (!shaped) {
    redirect = canonical;
  }
  return { projectId, view, itemId, sprint, lane, tab, agent: agentId, rigor: rigorLabel, redirect };
}
