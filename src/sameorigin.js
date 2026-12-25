// Same-origin API channel: the board is served by a backend that also exposes a
// tiny JSON API on the same origin. The backend's own access control (a login
// wall, a proxy) authenticates the viewer, so the page holds no token and the
// operator takes no extra step.
//
// Enabled by the board data: project.api = { base: "/api" }.
//   write(kind, entry)  POST <base>/entries  body = dbsync.js entryDocument(...)
//                       2xx = delivered (the entry counts as sent); anything else
//                       leaves it pending, and the export keeps working.
//   onAcks(fn)          GET <base>/acks every 30 s -> { <entryId>: { at, by, text } }
//
// The backend decides where entries go. The template is not tied to one backend.

import { t } from "./i18n.js";
import { SYNC_KINDS, entryDocument } from "./dbsync.js";

export const ACK_POLL_MS = 30000;
const BASE = /^\/[A-Za-z0-9_\-./]*$/;

/** An absolute http(s) URL without credentials, query or hash -> its normalized string; anything else -> null. */
export function canonicalUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const u = new URL(value);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.search || u.hash) return null;
    return u.href;
  } catch {
    return null;
  }
}

/**
 * project.api -> { base, canonical? } or null. The base must be a same-origin absolute path.
 * `canonical` (optional, absolute URL) is the one host that accepts writes; a copy of the board served from
 * another origin (a static host answers 405 to POST) must send the viewer there instead of posting.
 */
export function apiConfig(project) {
  const api = project && typeof project.api === "object" && project.api ? project.api : null;
  if (!api || typeof api.base !== "string") return null;
  const base = api.base.replace(/\/+$/, "");
  if (!base || base.startsWith("//") || base.includes("..") || !BASE.test(base)) return null;
  const canonical = canonicalUrl(api.canonical);
  return canonical ? { base, canonical } : { base };
}

/**
 * Where this card is writable. null when writes work here (no canonical, or this page IS the canonical origin);
 * otherwise { url, host } where url is the canonical URL carrying `hash` (the card anchor, "#/p/...").
 */
export function canonicalLink(cfg, loc = globalThis.location, hash = loc?.hash || "") {
  if (!cfg || !cfg.canonical) return null;
  const target = new URL(cfg.canonical);
  if (loc && loc.origin === target.origin) return null;
  const frag = typeof hash === "string" && hash.startsWith("#") ? hash : "";
  return { url: target.href + frag, host: target.host };
}

/** {entryId: {at, by, text}} (or the same wrapped in {acks}) -> Map<entryId, {ackAt, ackBy, text}>. Bad rows are skipped. */
export function parseAcks(body) {
  const out = new Map();
  const src = body && typeof body === "object" && body.acks && typeof body.acks === "object" ? body.acks : body;
  if (!src || typeof src !== "object" || Array.isArray(src)) return out;
  for (const [id, row] of Object.entries(src).slice(0, 2000)) {
    if (!row || typeof row !== "object" || typeof row.at !== "string" || Number.isNaN(Date.parse(row.at))) continue;
    out.set(id, { ackAt: row.at, ackBy: typeof row.by === "string" ? row.by.slice(0, 120) : "", text: typeof row.text === "string" ? row.text.slice(0, 500) : "" });
  }
  return out;
}

/** Same surface as dbsync.js createDbSync. write() never throws. */
export function createSameOriginSync({
  cfg,
  project,
  fetchImpl = (...a) => globalThis.fetch(...a),
  now = () => new Date().toISOString(),
  setIntervalImpl = (...a) => globalThis.setInterval(...a),
  clearIntervalImpl = (...a) => globalThis.clearInterval(...a),
  pollMs = ACK_POLL_MS,
}) {
  let lastError = null;
  return {
    name: "same-origin-api",
    cfg,
    async write(kind, entry) {
      if (!entry || typeof entry.id !== "string" || !SYNC_KINDS.includes(kind)) return false;
      try {
        const doc = entryDocument(kind, entry, { projectId: String(project?.id || "default"), by: null, writtenAt: now() });
        const res = await fetchImpl(`${cfg.base}/entries`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(doc),
        });
        if (res && res.ok) {
          lastError = null;
          return true;
        }
        lastError = `http_${res?.status ?? "none"}`;
        return false;
      } catch {
        lastError = "unavailable";
        return false;
      }
    },
    markRemoved() {
      return Promise.resolve(false);
    },
    onAcks(fn) {
      let stopped = false;
      const poll = async () => {
        try {
          const res = await fetchImpl(`${cfg.base}/acks`, { credentials: "same-origin", headers: { accept: "application/json" } });
          if (!res || !res.ok || stopped) return;
          const map = parseAcks(await res.json());
          if (!stopped) fn(map);
        } catch {
          /* acks stay as they were; the next poll retries */
        }
      };
      poll();
      const timer = setIntervalImpl(poll, pollMs);
      return () => {
        stopped = true;
        clearIntervalImpl(timer);
      };
    },
    status() {
      return { readOnly: false, lastError };
    },
  };
}

// A project whose api names another canonical origin cannot post from here: leave it to the other channels.
function writable(project, env) {
  const cfg = apiConfig(project);
  return Boolean(cfg) && !canonicalLink(cfg, env?.win?.location ?? globalThis.location, "");
}

export const sameOriginAdapter = {
  name: "same-origin-api",
  detect(env) {
    return (env?.projects || []).some((project) => writable(project, env));
  },
  async connect(env) {
    if (!(env?.projects || []).some((project) => writable(project, env))) return null;
    return {
      note: t("s.sameorigin.thisBoardSServer"),
      forProject(project) {
        const cfg = writable(project, env) ? apiConfig(project) : null;
        return cfg ? createSameOriginSync({ cfg, project, fetchImpl: env.fetch || undefined }) : null;
      },
    };
  },
};
