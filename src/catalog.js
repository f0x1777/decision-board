// Pure routing for one board or several. No DOM, no storage.

const VIEWS = new Set(["inbox", "overview", "analytics", "team", "roadmap", "log", "settings", "needs"]);
const ID = /^[A-Za-z0-9._-]+$/;

export function parseManifest(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.boards)) return [];
  const out = [];
  const seen = new Set();
  for (const row of value.boards) {
    if (!row || typeof row !== "object") continue;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const src = typeof row.src === "string" ? row.src.trim() : "";
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : id;
    if (!ID.test(id) || !src || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, src });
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

export function formatProjectHash({ multi, projectId, view, itemId, sprint, lane, tab }) {
  const v = VIEWS.has(view) ? view : "inbox";
  const qs = new URLSearchParams();
  if (sprint) qs.set("sprint", sprint);
  if (lane) qs.set("lane", lane);
  if (tab) qs.set("tab", tab);
  const q = qs.toString();
  const item = v === "inbox" && itemId ? `/${encodeURIComponent(itemId)}` : "";
  const tail = `${item}${q ? `?${q}` : ""}`;
  if (!multi) return `#${v}${tail}`;
  return `#/p/${encodeURIComponent(projectId)}/${v}${tail}`;
}

function splitHash(hash) {
  let raw = String(hash || "");
  if (raw.startsWith("#")) raw = raw.slice(1);
  try {
    raw = decodeURIComponent(raw);
  } catch {
    /* keep the raw hash */
  }
  const qAt = raw.indexOf("?");
  const path = qAt >= 0 ? raw.slice(0, qAt) : raw;
  const params = new URLSearchParams(qAt >= 0 ? raw.slice(qAt + 1) : "");
  return {
    parts: path.split("/").filter(Boolean),
    sprint: params.get("sprint"),
    lane: params.get("lane"),
    tab: params.get("tab"),
  };
}

/**
 * Read a hash. When `redirect` is set, the address bar should become that
 * hash. One project keeps `#inbox`. Several projects use `#/p/<id>/<view>`.
 * A bare `#inbox` opens the main project, or the first one.
 */
export function parseLocationHash(hash, { multi = false, ids = [], mainId = null } = {}) {
  const fallback = chooseMain(ids, mainId);
  const { parts, sprint, lane, tab } = splitHash(hash);
  let projectId = fallback;
  let view = "inbox";
  let itemId = null;
  let shaped = !multi && parts[0] !== "p" && parts[0] !== "needs";

  if (parts[0] === "p" && parts[1]) {
    const requested = parts[1];
    const known = ids.includes(requested);
    projectId = known ? requested : fallback;
    view = VIEWS.has(parts[2]) ? parts[2] : "inbox";
    itemId = view === "inbox" ? parts[3] || null : null;
    shaped = multi && known && VIEWS.has(parts[2] || "inbox");
  } else if (parts[0] === "needs") {
    view = multi ? "needs" : "inbox";
    shaped = false;
  } else if (parts[0] && VIEWS.has(parts[0])) {
    view = parts[0];
    itemId = view === "inbox" ? parts[1] || null : null;
    shaped = !multi;
  } else if (parts.length) {
    shaped = false;
  }

  if (!multi && view === "needs") view = "inbox";
  if (multi && !ids.includes(projectId)) projectId = fallback;

  const canonical = formatProjectHash({ multi, projectId, view, itemId, sprint, lane, tab });
  const current = hash ? (String(hash).startsWith("#") ? String(hash) : `#${hash}`) : "";
  let redirect = null;
  if (multi) {
    if (!shaped || canonical !== current) redirect = canonical;
  } else if (!shaped) {
    redirect = canonical;
  }
  return { projectId, view, itemId, sprint, lane, tab, redirect };
}
