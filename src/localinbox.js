// Localhost transport: deliver each answer to scripts/inbox-server.mjs.
//
// Used two ways:
// - The board runs locally (file:// or http://localhost): the local inbox is
//   the primary channel.
// - Any host: when the host channel from transport.js (artifact db, ChatGPT,
//   GitHub) is missing or its write fails, the entry goes to the local inbox.
//   app.js chains them with chainSyncs([hostSync, localSync]).
// If the inbox is not running, the probe fails silently and the answers
// export ("Send answers to agent") stays the channel, as before.
//
// Where it cannot work: a claude.ai Artifact's CSP blocks fetch to other
// hosts, so the probe fails there (see README "Local inbox").

import { SYNC_KINDS, ackOf, entryDocument, pathSegment } from "./dbsync.js";

export const DEFAULT_LOCAL_PORT = 4777;
export const PROBE_TIMEOUT_MS = 800;
export const REQUEST_TIMEOUT_MS = 4000;
export const POLL_MS = 5000;
export const TOKEN_KEY_PREFIX = "decision-board:local-inbox-token:";

/**
 * `localInbox` from the board JSON: `{ port, enabled, declared }`. Bad values
 * fall back to the default port. `declared` is true when the board names the
 * key at all: a page on a remote host probes only then (see shouldProbe).
 */
export function localInboxConfig(board) {
  const declared = Boolean(board && typeof board.localInbox === "object" && board.localInbox);
  const raw = declared ? board.localInbox : {};
  const port = Number(raw.port);
  return {
    enabled: raw.enabled !== false,
    declared,
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_LOCAL_PORT,
  };
}

/**
 * Whether to probe 127.0.0.1 at all. Opt-in: the board declares `localInbox`
 * (the agent that starts the server adds it), or this browser already holds a
 * token for the port. Reasons:
 * - Chromium logs "net::ERR_CONNECTION_REFUSED" in the console for every
 *   failed fetch, and no script can hide it, so an unconditional probe
 *   would add an error for every viewer who never ran the server.
 * - On a remote page, Chrome 142+ and Firefox show a Local Network Access
 *   permission prompt on the first loopback request.
 * A remote page inside a host bridge (`window.claude` in a Claude Artifact,
 * `window.openai` in ChatGPT) never probes: the artifact CSP blocks the
 * fetch, and nothing documents loopback access for ChatGPT's sandbox.
 */
export function shouldProbe(cfg, { loc = globalThis.location, bridge = globalThis.window?.claude || globalThis.window?.openai, hasToken = false } = {}) {
  if (!cfg || !cfg.enabled) return false;
  if (!isLocalPage(loc) && bridge) return false;
  return Boolean(cfg.declared || hasToken);
}

export function localInboxUrl(port) {
  return `http://127.0.0.1:${port}`;
}

/** True when the page itself runs on this machine. */
export function isLocalPage(loc = globalThis.location) {
  if (!loc) return false;
  if (loc.protocol === "file:") return true;
  const host = String(loc.hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

async function timedFetch(fetchImpl, url, init, timeoutMs) {
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      ctrl?.abort();
      reject(Object.assign(new Error("timeout"), { code: "timeout" }));
    }, timeoutMs);
  });
  try {
    // targetAddressSpace: Local Network Access (Chrome 142+) lets an https page
    // reach http://127.0.0.1 once the user allows it. Unknown keys are ignored elsewhere.
    return await Promise.race([fetchImpl(url, { targetAddressSpace: "loopback", ...init, signal: ctrl?.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** GET /health with a short timeout. Resolves true only for our server. Never throws. */
export async function probeLocalInbox({ port = DEFAULT_LOCAL_PORT, fetch: fetchImpl = globalThis.fetch, timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  if (typeof fetchImpl !== "function") return false;
  try {
    const res = await timedFetch(fetchImpl, `${localInboxUrl(port)}/health`, { method: "GET", cache: "no-store", credentials: "omit" }, timeoutMs);
    if (!res || !res.ok) return false;
    const body = await res.json();
    return Boolean(body && body.ok === true && body.service === "decision-board-inbox");
  } catch {
    return false;
  }
}

/** Token storage: one key per port, in localStorage. Never throws. */
function defaultStorage() {
  return globalThis.localStorage; // the getter itself throws when storage is blocked
}

export function readLocalToken(port, storage) {
  try {
    const value = (storage === undefined ? defaultStorage() : storage)?.getItem(TOKEN_KEY_PREFIX + port);
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export function writeLocalToken(port, token, storage) {
  try {
    const target = storage === undefined ? defaultStorage() : storage;
    if (token) target?.setItem(TOKEN_KEY_PREFIX + port, String(token).trim());
    else target?.removeItem(TOKEN_KEY_PREFIX + port);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writer for one project against the local inbox, with the same surface as
 * dbsync.js createDbSync: write, markRemoved, onAcks, status.
 * `onUnauthorized()` runs once when the server rejects the token.
 */
export function createLocalInboxSync({
  port = DEFAULT_LOCAL_PORT,
  token,
  projectId,
  uid = null,
  fetch: fetchImpl = globalThis.fetch,
  now = () => new Date().toISOString(),
  pollMs = POLL_MS,
  timeoutMs = REQUEST_TIMEOUT_MS,
  onUnauthorized = () => {},
}) {
  const base = `${localInboxUrl(port)}/inbox/${encodeURIComponent(pathSegment(projectId || "default"))}`;
  let lastError = null;
  let unauthorized = false;

  async function call(method, path, body) {
    if (unauthorized) return null;
    try {
      const res = await timedFetch(
        fetchImpl,
        base + path,
        {
          method,
          cache: "no-store",
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        },
        timeoutMs,
      );
      if (res.status === 401) {
        unauthorized = true;
        lastError = "unauthorized";
        try {
          onUnauthorized();
        } catch {
          /* the export still works */
        }
        return null;
      }
      if (!res.ok) {
        lastError = `http_${res.status}`;
        return null;
      }
      lastError = null;
      return res;
    } catch (err) {
      lastError = err?.code || "unavailable";
      return null;
    }
  }

  return {
    name: "local",

    async write(kind, entry) {
      if (!entry || typeof entry.id !== "string" || !SYNC_KINDS.includes(kind)) return false;
      const body = entryDocument(kind, entry, { projectId, by: uid, writtenAt: now() });
      body.id = pathSegment(entry.id);
      return Boolean(await call("POST", `/${kind}`, body));
    },

    async markRemoved(kind, entryId) {
      if (!SYNC_KINDS.includes(kind)) return false;
      return Boolean(await call("PATCH", `/${kind}/${encodeURIComponent(pathSegment(entryId))}`, { removedAt: now() }));
    },

    /** Poll GET /inbox/<projectId>; calls fn(Map<entryId, {ackAt, ackBy, kind}>) when the set changes. */
    onAcks(fn, { setInterval: every = globalThis.setInterval, clearInterval: stopEvery = globalThis.clearInterval } = {}) {
      let last = "";
      let stopped = false;
      const tick = async () => {
        if (stopped) return;
        const res = await call("GET", "");
        if (!res) return;
        let all;
        try {
          all = await res.json();
        } catch {
          return;
        }
        const map = new Map();
        for (const kind of SYNC_KINDS) {
          for (const doc of Array.isArray(all?.[kind]) ? all[kind] : []) {
            const ack = ackOf(doc);
            if (ack && typeof doc.id === "string") map.set(doc.id, { ...ack, kind });
          }
        }
        const key = JSON.stringify([...map.entries()]);
        if (key !== last) {
          last = key;
          fn(new Map(map));
        }
      };
      tick();
      const handle = every(tick, pollMs);
      return () => {
        stopped = true;
        stopEvery(handle);
      };
    },

    status() {
      return { readOnly: unauthorized, lastError };
    },
  };
}

/**
 * Transports in order. `write` tries each until one succeeds and resolves
 * true; false means every transport failed and the export is the channel.
 * Acks from every transport are merged.
 */
export function chainSyncs(list) {
  const syncs = (list || []).filter((s) => s && typeof s.write === "function");
  if (!syncs.length) return null;
  if (syncs.length === 1) return syncs[0];
  let lastDelivered = null;
  return {
    name: syncs.map((s) => s.name || "db").join("+"),

    async write(kind, entry) {
      for (const sync of syncs) {
        let ok = false;
        try {
          ok = await sync.write(kind, entry);
        } catch {
          ok = false;
        }
        if (ok) {
          lastDelivered = sync.name || "db";
          return true;
        }
      }
      lastDelivered = null;
      return false;
    },

    async markRemoved(kind, entryId) {
      const results = await Promise.all(syncs.map((s) => Promise.resolve(s.markRemoved?.(kind, entryId)).catch(() => false)));
      return results.some(Boolean);
    },

    onAcks(fn) {
      const maps = syncs.map(() => new Map());
      const stops = syncs.map((sync, i) => {
        try {
          return sync.onAcks?.((map) => {
            maps[i] = map;
            const merged = new Map();
            for (const m of maps) for (const [id, ack] of m) merged.set(id, ack);
            fn(merged);
          });
        } catch {
          return null;
        }
      });
      return () => stops.forEach((stop) => typeof stop === "function" && stop());
    },

    onStatuses(fn) {
      const stops = syncs.map((sync) => {
        try {
          return sync.onStatuses?.(fn);
        } catch {
          return null;
        }
      });
      return () => stops.forEach((stop) => typeof stop === "function" && stop());
    },

    onRevocations(fn) {
      const stops = syncs.map((sync) => {
        try {
          return sync.onRevocations?.(fn);
        } catch {
          return null;
        }
      });
      return () => stops.forEach((stop) => typeof stop === "function" && stop());
    },

    status() {
      return { lastDelivered, transports: syncs.map((s) => ({ name: s.name || "db", ...(s.status?.() || {}) })) };
    },
  };
}
