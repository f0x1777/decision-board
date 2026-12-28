// Storage adapters for the decision board.
//
// The board separates two kinds of data:
//
//   1. The board JSON (data/sample.json or your own file). Agents own it:
//      they write items, packages, questions, links and activity.
//   2. The human overlay: confirmations, decisions, answers, notes, status
//      changes, sprint edits, and attachments made in the UI.
//
// An adapter loads (1), keeps (2), and merges them into one resolved state.
// Keeping the overlay separate means an agent can rewrite the board JSON at
// any time without erasing what the human decided, and a confirmation can be
// checked against the object as it is *now*.
//
// Adapter interface (all methods return promises):
//
//   load()                              -> state
//   subscribe(fn)                       -> unsubscribe()   fn(state) on every change
//   confirm(itemId, object)             -> state   stores a deep copy of `object`
//   decide(itemId, decision, note)      -> state   e.g. "not_yet", "approve", "decline"
//   answer(questionId, choice, text)    -> state
//   addNote(itemId, text)               -> state
//   addAttachment(itemId, file)         -> state   overlay only; refuses over the caps
//   removeAttachment(itemId, id)        -> state   deletes that overlay entry
//   setStatus(itemId, status)           -> state
//   saveSprint(sprint)                  -> state
//   request({ type, sprint|project, text }) -> state   a new sprint or project for the coordinator to add
//   revoke(eventId, itemId, label)      -> state   appends a revocation; never deletes history
//   reset()                             -> state   optional: drop the overlay
//   persistence()                       -> "artifact" | "local" | "memory"
//   exportAnswers(exportedAt?)          -> compact export of the overlay
//
// See docs/adapters.md for an example adapter backed by a shared database.
// See docs/HOSTS.md for where the overlay lives, and docs/AGENTS-lite.md for
// how an agent reads the export.

import { t, withLocale } from "./i18n.js";
import { canonical, formatByteCount, isAllowedDataUrl, jsonEqual, packageFor, safeUrl, STATUSES, validateSprint } from "./model.js";
import { normalizeBoard } from "./lite.js";
import { annotateAnswers, mergeBoards } from "./writers.js";
import { routingChange } from "./stack.js";
import { TRACKED_KINDS } from "./delivery.js";
import { requestRefusal } from "./sprints.js";

const OVERLAY_VERSION = 1;

export function emptyOverlay() {
  return {
    v: OVERLAY_VERSION,
    confirmations: [],
    decisions: [],
    answers: [],
    notes: [],
    attachments: [],
    statuses: [],
    sprints: [],
    revocations: [],
    routingOverrides: [],
    requests: [],
    delivered: {},
  };
}

export const ATTACH_FILE_CAP = 400 * 1024;
export const ATTACH_ITEM_CAP = 5;
export const ATTACH_TOTAL_CAP = 2 * 1024 * 1024;

const FILE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
};
const ALLOWED_FILE_TYPES = new Set(Object.values(FILE_TYPES));

export function cleanAttachmentName(name) {
  return String(name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
}

function extensionOf(name) {
  const base = String(name ?? "");
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

/** `{ name, type, size }` or `{ message }` when the file cannot be attached. */
export function classifyFile({ name, type, size } = {}) {
  const ext = extensionOf(name);
  const given = String(type || "").split(";")[0].trim().toLowerCase();
  if (ext === "svg" || given === "image/svg+xml" || given.includes("svg")) {
    return { message: t("s.store.svgFilesAreNotAttached") };
  }
  let mime = given === "image/jpg" ? "image/jpeg" : given;
  if (FILE_TYPES[ext]) mime = FILE_TYPES[ext];
  if (!ALLOWED_FILE_TYPES.has(mime)) {
    return { message: t("s.store.thatFileTypeIsNot") };
  }
  const bytes = Number(size);
  if (Number.isFinite(bytes) && bytes > ATTACH_FILE_CAP) {
    return { message: t("s.store.thatFileIsTheCap", { 0: formatByteCount(bytes) }) };
  }
  const clean = cleanAttachmentName(name) || "file";
  return { name: clean, type: mime, size: Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes) : 0 };
}

function decodedDataBytes(url) {
  const comma = String(url).indexOf(",");
  if (comma < 0) return String(url).length;
  const meta = url.slice(0, comma);
  const body = url.slice(comma + 1);
  if (/;base64/i.test(meta)) return Math.floor((body.replace(/\s/g, "").length * 3) / 4);
  return body.length;
}

export function dataUrlBytes(attachments) {
  let total = 0;
  for (const entry of attachments || []) {
    if (entry && typeof entry.url === "string" && entry.url.startsWith("data:")) total += entry.url.length;
  }
  return total;
}

function absoluteHttpUrl(value) {
  const raw = String(value ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  return safeUrl(raw);
}

/**
 * Empty string when the attachment may be stored.
 * Human attachments only. Does not look at agent files on the board.
 */
export function attachmentRefusal(attachments, itemId, candidate = {}) {
  const list = Array.isArray(attachments) ? attachments : [];
  const url = String(candidate.url ?? "").trim();
  const data = url.startsWith("data:");
  if (data) {
    if (/svg/i.test(url.slice(0, url.indexOf(",") >>> 0)) || /^data:image\/svg/i.test(url)) {
      return t("s.store.svgFilesAreNotAttached");
    }
    if (!isAllowedDataUrl(url)) {
      return t("s.store.thatFileTypeIsNot");
    }
    const declared = Number(candidate.size);
    const decoded = decodedDataBytes(url);
    const bytes = Math.max(decoded, Number.isFinite(declared) ? declared : 0);
    if (bytes > ATTACH_FILE_CAP) {
      return t("s.store.thatFileIsTheCap", { 0: formatByteCount(bytes) });
    }
  } else if (!absoluteHttpUrl(url)) {
    return t("s.store.thatLinkNeedsToBe");
  }
  if (!cleanAttachmentName(candidate.name)) return t("s.store.aFileNameIsRequired");
  const mine = list.filter((entry) => entry && entry.item === itemId);
  if (mine.length >= ATTACH_ITEM_CAP) {
    return t("s.store.thisItemAlreadyHas5");
  }
  if (data && dataUrlBytes(list) + url.length > ATTACH_TOTAL_CAP) {
    return t("s.store.thatWouldPassThe2");
  }
  return "";
}

function clone(value) {
  // JSON round-trip on purpose: the board only stores JSON, and this drops
  // anything that would not survive storage (functions, undefined, Dates).
  return JSON.parse(JSON.stringify(value));
}

/** `decision-board:overlay:<project.id>`. The shape of the value does not change. */
export function overlayKey(projectId) {
  const id = projectId == null || projectId === "" ? "default" : String(projectId);
  return `decision-board:overlay:${id}`;
}

export function parseOverlay(raw) {
  if (raw == null || raw === "") return emptyOverlay();
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return emptyOverlay();
    }
  }
  if (!parsed || typeof parsed !== "object" || parsed.v !== OVERLAY_VERSION) return emptyOverlay();
  const overlay = { ...emptyOverlay(), ...parsed, v: OVERLAY_VERSION };
  for (const name of ["confirmations", "decisions", "answers", "notes", "attachments", "statuses", "sprints", "revocations", "routingOverrides", "requests"]) {
    if (!Array.isArray(overlay[name])) overlay[name] = [];
  }
  if (!overlay.delivered || typeof overlay.delivered !== "object" || Array.isArray(overlay.delivered)) overlay.delivered = {};
  return overlay;
}

/**
 * Compact handoff for an agent. Confirmations carry a deep copy of the object
 * that was confirmed. Attachments are included, data URLs and all.
 * Status marks are included under `statuses`; sprint edits stay in the overlay.
 * `requests` carries new sprints and projects the viewer asked the coordinator to add.
 */
export function buildExport(overlay, { projectId = "default", exportedAt = new Date().toISOString() } = {}) {
  const ov = overlay && typeof overlay === "object" ? overlay : {};
  const out = {
    project: { id: String(projectId || "default") },
    exportedAt,
  };
  for (const name of ["confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"]) {
    const list = Array.isArray(ov[name]) ? ov[name] : [];
    out[name] = list.map((entry) => clone(entry));
  }
  return out;
}

/** Pretty-printed export. The same string is copied, shown, and put in an issue. */
export function formatExport(payload) {
  return JSON.stringify(payload, null, 2);
}

// Claude artifact keys: under 200 chars, no whitespace, slashes, or quotes.
export function artifactKeyAllowed(key) {
  return typeof key === "string" && key.length > 0 && key.length <= 200 && !/[\s/\\'"]/.test(key);
}

const MISSING_KEY = /not found|does not exist|doesn't exist|no such key|missing key|unknown key|key absent/i;
const HARD_STORAGE = /quota|too large|too big|exceeds|internal server|rate limit|invalid payload|invalid key|permission|unauthorized|securityerror|network/i;

function isMissingKeyError(err) {
  return MISSING_KEY.test(String(err?.message || err || ""));
}

function isHardStorageError(err) {
  return HARD_STORAGE.test(String(err?.message || err || ""));
}

/** window.storage returns a string or `{ value }`. Missing keys throw. */
export function unwrapStorageValue(result) {
  if (result == null) return null;
  if (typeof result === "string") return result;
  if (typeof result === "object" && "value" in result) {
    const value = result.value;
    if (value == null) return null;
    return typeof value === "string" ? value : JSON.stringify(value);
  }
  return null;
}

function listKeys(result) {
  if (!result) return [];
  if (Array.isArray(result)) return result.map((entry) => (typeof entry === "string" ? entry : entry?.key)).filter(Boolean);
  if (!Array.isArray(result.keys)) return [];
  return result.keys.map((entry) => (typeof entry === "string" ? entry : entry?.key)).filter(Boolean);
}

/**
 * Claude artifacts: `window.storage.get/set/delete/list(key, shared)`.
 * Feature-detect get and set. Personal scope (`shared: false`) so answers are
 * not published to every visitor. A missing key throws; that is an empty overlay.
 */
export function artifactBackend(storage, key) {
  if (!storage || typeof storage.get !== "function" || typeof storage.set !== "function") return null;
  if (!artifactKeyAllowed(key)) return null;

  async function read(k) {
    try {
      return unwrapStorageValue(await storage.get(k, false));
    } catch (err) {
      if (isHardStorageError(err)) throw err;
      if (isMissingKeyError(err)) return null;
      if (typeof storage.list === "function") {
        try {
          const keys = listKeys(await storage.list(k, false));
          if (keys.includes(k)) throw err;
          return null;
        } catch (listErr) {
          if (listErr === err || isHardStorageError(listErr)) throw err;
          return null;
        }
      }
      return null;
    }
  }

  return {
    kind: "artifact",
    persistent: true,
    probe() {
      return read(key);
    },
    read,
    async write(k, value) {
      await storage.set(k, String(value), false);
    },
    async remove(k) {
      if (typeof storage.delete === "function") await storage.delete(k, false);
      else if (typeof storage.remove === "function") await storage.remove(k, false);
    },
  };
}

export function localBackend(storage, key) {
  if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") return null;
  const probeKey = `${key}:probe`;
  return {
    kind: "local",
    persistent: true,
    probe() {
      // Some private modes allow getItem and throw on setItem. Probe a write.
      storage.getItem(key);
      storage.setItem(probeKey, "1");
      try {
        storage.removeItem(probeKey);
      } catch {
        /* the probe value is one character */
      }
    },
    async read(k) {
      return storage.getItem(k);
    },
    async write(k, value) {
      storage.setItem(k, String(value));
    },
    async remove(k) {
      if (typeof storage.removeItem === "function") storage.removeItem(k);
    },
  };
}

export function memoryBackend() {
  const map = new Map();
  return {
    kind: "memory",
    persistent: false,
    async probe() {},
    async read(k) {
      return map.has(k) ? map.get(k) : null;
    },
    async write(k, value) {
      map.set(k, String(value));
    },
    async remove(k) {
      map.delete(k);
    },
  };
}

/** First backend whose probe resolves. Memory is the last resort. */
export async function firstWorkingBackend(candidates) {
  for (const backend of candidates) {
    if (!backend) continue;
    try {
      await backend.probe();
      return backend;
    } catch {
      /* try the next host */
    }
  }
  return memoryBackend();
}

/** github.com/owner/name from a repository URL, or null. */
export function githubRepoTarget(repo) {
  let url;
  try {
    url = new URL(String(repo));
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host !== "github.com" && host !== "www.github.com") return null;
  const parts = url.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const name = parts[1];
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) return null;
  return { owner, name };
}

/** Prefilled issue URL. No network. The UI still passes the result through safeUrl. */
export function githubNewIssueUrl(repo, { title, body } = {}) {
  const target = githubRepoTarget(repo);
  if (!target) return null;
  const issue = new URL(`https://github.com/${target.owner}/${target.name}/issues/new`);
  if (title) issue.searchParams.set("title", String(title));
  if (body != null) issue.searchParams.set("body", String(body));
  return issue.href;
}

function nowIso() {
  return new Date().toISOString();
}

let seq = 0;
function eventId(prefix) {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

/**
 * Merge the agent-owned board JSON with the human overlay.
 * Pure: never mutates its inputs.
 */
export function resolveState(board, overlay) {
  const state = clone(board);
  const ov = overlay || emptyOverlay();
  const operator = state.project?.operator || "you";

  state.items ||= [];
  state.packages ||= [];
  state.questions ||= [];
  state.confirmations ||= [];
  state.decisions ||= [];
  state.activity ||= [];
  state.sprints ||= [];

  const items = new Map(state.items.map((it) => [it.id, it]));
  const questions = new Map(state.questions.map((q) => [q.id, q]));
  // Some producers attach the main question to a task. Render an unambiguous
  // open choice consistently in the inbox, focus mode and keyboard handlers.
  for (const it of items.values()) {
    if (it.kind !== "task" || it.needs !== "you" || it.confirm || it.package ||
        it.status === "done" || it.status === "cancelled" || !it.question) continue;
    const q = questions.get(it.question);
    if (q?.item === it.id && Array.isArray(q.options) && q.options.length) it.kind = "decision";
  }
  const derived = [];

  const revokedIds = new Set((ov.revocations || []).map((r) => r.target));

  for (const s of ov.sprints) {
    const i = state.sprints.findIndex((x) => x.id === s.sprint.id);
    if (i >= 0) state.sprints[i] = { ...state.sprints[i], ...clone(s.sprint) };
    derived.push({ id: s.id, at: s.at, actor: operator, item: null, text: t("s.store.updatedSettingsFor", { 0: s.sprint.name }), human: true });
  }

  // Latest mark per item wins (by `at`; ties keep overlay order). A mark the agent
  // acked (ackAt) is superseded once the board was published at or after that ack
  // (project.updatedAt >= ackAt): the published item status is then the truth.
  const publishedAt = Date.parse(state.project?.updatedAt || "");
  const orderedStatuses = ov.statuses
    .map((st, i) => ({ st, i, t: Date.parse(st.at) }))
    .sort((a, b) => (Number.isNaN(a.t) || Number.isNaN(b.t) ? a.i - b.i : a.t - b.t || a.i - b.i))
    .map((x) => x.st);
  // Pick the latest non-revoked mark per item first; only then ask whether it
  // yields to the published status, so an expired newer mark never exposes an older one.
  const latest = new Map();
  for (const st of orderedStatuses) {
    if (revokedIds.has(st.id)) continue;
    latest.set(st.item, st);
  }
  for (const st of orderedStatuses) {
    if (revokedIds.has(st.id)) continue;
    const it = items.get(st.item);
    if (!it) continue;
    const ackTime = Date.parse(st.ackAt || "");
    if (!Number.isNaN(ackTime) && !Number.isNaN(publishedAt) && publishedAt >= ackTime) continue;
    if (latest.get(st.item) === st) it.status = st.status;
    derived.push({ id: st.id, at: st.at, actor: operator, item: st.item, text: t("s.store.movedTo", { 0: STATUSES[st.status] || st.status }), human: true });
  }

  for (const c of ov.confirmations) {
    if (revokedIds.has(c.id)) continue;
    state.confirmations.push({ item: c.item, by: operator, at: c.at, object: clone(c.object) });
    derived.push({ id: c.id, at: c.at, actor: operator, item: c.item, text: t("s.store.confirmedTheExactObjectAs"), verb: "confirmed", human: true });
  }

  for (const d of ov.decisions) {
    if (revokedIds.has(d.id)) continue;
    state.decisions.push({ item: d.item, by: operator, at: d.at, decision: d.decision, note: d.note || "" });
    const notYet = d.decision === "not_yet";
    const label = notYet ? t("s.store.saidNotYet") : t("s.store.decided", { 0: d.decision });
    derived.push({ id: d.id, at: d.at, actor: operator, item: d.item, text: d.note ? `${label} — ${d.note}` : label, verb: notYet ? "not_yet" : "decided", human: true });
  }

  for (const a of ov.answers) {
    if (revokedIds.has(a.id)) continue;
    const q = questions.get(a.question);
    if (!q) continue;
    q.answer = { choice: a.choice, text: a.text || "", at: a.at, by: operator };
    const opt = (q.options || []).find((o) => o.id === a.choice);
    const label = opt ? `${a.choice} · ${opt.label}` : a.choice;
    derived.push({ id: a.id, at: a.at, actor: operator, item: q.item, text: t("s.store.answered", { 0: label }), verb: "answered", human: true });
  }

  for (const n of ov.notes) {
    if (revokedIds.has(n.id)) continue;
    derived.push({ id: n.id, at: n.at, actor: operator, item: n.item, text: n.text, kind: "note", human: true });
  }

  state.overlayAttachments = [];
  const attached = Array.isArray(ov.attachments) ? ov.attachments : [];
  for (const file of attached) {
    if (!file || revokedIds.has(file.id)) continue;
    const copy = clone(file);
    state.overlayAttachments.push(copy);
    if (copy.name) {
      derived.push({ id: copy.id, at: copy.at, actor: operator, item: copy.item, text: t("s.store.attached", { 0: copy.name }), human: true });
    }
  }

  for (const r of ov.revocations || []) {
    derived.push({ id: r.id, at: r.at, actor: operator, item: r.item, text: t("s.store.undid", { 0: r.label || r.target }), human: true });
  }

  state.routingOverrides = [];
  for (const change of ov.routingOverrides || []) {
    if (!change || typeof change !== "object") continue;
    const copy = clone(change);
    state.routingOverrides.push(copy);
    const who = copy.taskClass || copy.agentId || "routing";
    const text =
      typeof copy.enabled === "boolean"
        ? t(copy.enabled ? "store.providerOn" : "store.providerOff", { provider: copy.providerId })
        : typeof copy.primary === "string"
          ? t("store.defaults", { who, primary: copy.primary, backup: copy.fallback || t("store.noBackup") })
          : copy.versionPolicy === "pinned"
        ? t("store.pinned", { who, version: copy.version })
        : copy.versionPolicy === "latest"
          ? t("store.latest", { who })
          : t("store.setModel", { who, model: copy.model || "auto", effort: copy.effort || "auto" });
    derived.push({ id: copy.id, at: copy.at, actor: operator, item: null, text, human: true });
  }

  // Requests never change the board: they wait in the export until the coordinator adds them.
  state.requests = [];
  for (const r of ov.requests || []) {
    if (!r || typeof r !== "object" || revokedIds.has(r.id)) continue;
    const copy = clone(r);
    state.requests.push(copy);
    const what = copy.type === "sprint" ? t("store.theSprint", { name: copy.sprint?.name || copy.sprint?.id }) : t("store.theProject", { name: copy.project?.name || copy.project?.id });
    derived.push({ id: copy.id, at: copy.at, actor: operator, item: null, text: t("s.store.requested", { 0: what }), human: true });
  }

  state.activity = [...state.activity, ...derived].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return state;
}

function globalArtifactStorage() {
  try {
    if (typeof window === "undefined") return undefined;
    return window.storage;
  } catch {
    return undefined;
  }
}

function globalLocalStorage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

const KIND_ORDER = ["artifact", "local", "memory"];

/**
 * Default adapter. Loads the board JSON it was given (`board` or `boardText`,
 * otherwise `url`) and keeps the human overlay in the first host that works:
 * window.storage (Claude artifacts), then localStorage, then memory for this
 * page only. The UI never writes the board JSON.
 */
export function createLocalStore({ url = "data/sample.json", board: providedBoard, boardText, sources, storageKey, env } = {}) {
  let board = null;
  let dataIssues = [];
  let overlay = emptyOverlay();
  let state = null;
  let key = storageKey;
  let backend = memoryBackend();
  let lastCommittedId = null;
  let sync = null;
  const listeners = new Set();
  const fetchImpl = env?.fetch || ((...args) => globalThis.fetch(...args));
  const sourceList = Array.isArray(sources) && sources.length
    ? sources
    : boardText != null
      ? [{ src: "inline", text: boardText }]
      : providedBoard !== undefined
        ? [{ src: "inline", board: providedBoard }]
        : [{ src: url, url }];

  function backendsFor(storageKey) {
    if (typeof env?.backends === "function") return env.backends(storageKey).filter(Boolean);
    const artifact = env && "storage" in env ? env.storage : globalArtifactStorage();
    const local = env && "localStorage" in env ? env.localStorage : globalLocalStorage();
    return [artifactBackend(artifact, storageKey), localBackend(local, storageKey)].filter(Boolean);
  }

  async function useBackend(storageKey) {
    backend = await firstWorkingBackend(backendsFor(storageKey));
    return backend;
  }

  async function readOverlay() {
    try {
      return parseOverlay(await backend.read(key));
    } catch {
      return emptyOverlay();
    }
  }

  async function writeOverlay() {
    const text = JSON.stringify(overlay);
    try {
      await backend.write(key, text);
      return;
    } catch {
      /* this host rejected the write; try the next one */
    }
    const rank = KIND_ORDER.indexOf(backend.kind);
    const next = backendsFor(key).filter((candidate) => KIND_ORDER.indexOf(candidate.kind) > rank);
    backend = await firstWorkingBackend(next);
    try {
      await backend.write(key, text);
    } catch {
      if (backend.kind !== "memory") backend = memoryBackend();
      try {
        await backend.write(key, text);
      } catch {
        /* the overlay object still holds this page's answers */
      }
    }
  }

  function takeBoard(value, extraIssues = []) {
    const stamp = value?.project?.asOf ? new Date(value.project.asOf) : new Date();
    const clock = Number.isNaN(stamp.getTime()) ? new Date() : stamp;
    // The board's own language, before any text is written for it.
    const next = withLocale(value?.project?.locale, () => normalizeBoard(value, clock));
    board = next.board;
    dataIssues = [...extraIssues, ...next.issues];
  }

  async function readPart(source) {
    if (source.board !== undefined) return source.board;
    if (source.text != null) {
      try {
        return JSON.parse(source.text);
      } catch (err) {
        const failure = new Error(t("s.store.theBoardJsonInThis", { 0: err.message }));
        failure.inline = true;
        throw failure;
      }
    }
    const res = await fetchImpl(source.url, { cache: "no-store" });
    if (!res.ok) throw new Error(t("s.boards.couldNotLoad", { 0: source.url, 1: res.status }));
    return res.json();
  }

  async function loadSources() {
    const parts = [];
    for (const source of sourceList) {
      parts.push({ src: source.src || source.url || "inline", board: await readPart(source) });
    }
    if (parts.length === 1) return { board: parts[0].board, issues: [] };
    return withLocale(parts[0].board?.project?.locale, () => mergeBoards(parts));
  }

  function emit() {
    state = withLocale(board?.project?.locale, () => resolveState(board, overlay));
    state.dataIssues = dataIssues;
    for (const fn of listeners) fn(state);
    return state;
  }

  async function commit() {
    await writeOverlay();
    return emit();
  }

  /** Mirror one export entry to the artifact database, when connected. Never blocks or throws. */
  function syncEntry(kind, entry) {
    if (!sync || !entry) return;
    try {
      Promise.resolve(sync.write(kind, clone(entry)))
        .then((ok) => (ok === true ? markDelivered(entry.id) : false))
        .catch(() => {});
    } catch {
      /* the export still carries this entry */
    }
  }

  /** Record that the host channel took this entry. Keeps the overlay and tells the listeners. */
  async function markDelivered(entryId) {
    if (typeof entryId !== "string" || overlay.delivered[entryId]) return false;
    overlay.delivered[entryId] = nowIso();
    await commit();
    return true;
  }

  async function commitAndSync(kind, entry) {
    const next = await commit();
    syncEntry(kind, entry);
    return next;
  }

  function refuseCancelled(it) {
    if (it?.status === "cancelled") throw new Error(`${it.id} is cancelled and takes no confirmation, decision or answer`);
  }

  function requireItem(itemId) {
    const it = state.items.find((x) => x.id === itemId);
    if (!it) throw new Error(t("s.store.unknownItem", { 0: itemId }));
    return it;
  }

  function requireCurrentItem(itemId) {
    const it = requireItem(itemId);
    if (it.sprint !== state.currentSprint) throw new Error(t("s.store.thisSprintIsReadOnly"));
    return it;
  }

  const listen = env?.addEventListener || (typeof window !== "undefined" && window.addEventListener?.bind(window));
  if (typeof listen === "function") {
    listen("storage", (e) => {
      if (e.key !== key || !board || backend.kind !== "local") return;
      readOverlay().then((next) => {
        overlay = next;
        emit();
      }).catch(() => {});
    });
  }

  return {
    async load() {
      const merged = await loadSources();
      takeBoard(merged.board, merged.issues);
      key ||= overlayKey(board.project?.id);
      await useBackend(key);
      overlay = await readOverlay();
      return emit();
    },

    canFetch() {
      return sourceList.some((source) => source.url);
    },

    async reload() {
      if (!sourceList.some((source) => source.url)) return state;
      const merged = await loadSources();
      takeBoard(merged.board, merged.issues);
      return emit();
    },

    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    async confirm(itemId, object) {
      const it = requireCurrentItem(itemId);
      refuseCancelled(it);
      const pkg = packageFor(it, state);
      if (!pkg) throw new Error(`${itemId} has no package to confirm`);
      if (!jsonEqual(object, pkg.object)) {
        throw new Error(t("s.store.theObjectChangedSinceIt"));
      }
      const id = eventId("c");
      const entry = { id, item: itemId, at: nowIso(), object: JSON.parse(canonical(object)) };
      overlay.confirmations.push(entry);
      lastCommittedId = id;
      return commitAndSync("confirmations", entry);
    },

    async decide(itemId, decision, note = "") {
      refuseCancelled(requireCurrentItem(itemId));
      const id = eventId("d");
      const entry = { id, item: itemId, at: nowIso(), decision: String(decision), note: String(note).slice(0, 2000) };
      overlay.decisions.push(entry);
      lastCommittedId = id;
      return commitAndSync("decisions", entry);
    },

    async answer(questionId, choice, text = "") {
      const q = state.questions.find((x) => x.id === questionId);
      if (!q) throw new Error(t("s.store.unknownQuestion", { 0: questionId }));
      const owner = state.items.find((x) => x.id === q.item || x.question === q.id);
      if (owner) requireCurrentItem(owner.id);
      refuseCancelled(owner);
      if (!(q.options || []).some((o) => o.id === choice)) throw new Error(t("s.store.unknownOption", { 0: choice }));
      const id = eventId("a");
      const entry = { id, question: questionId, at: nowIso(), choice, text: String(text).slice(0, 2000) };
      overlay.answers.push(entry);
      lastCommittedId = id;
      return commitAndSync("answers", entry);
    },

    async addNote(itemId, text) {
      requireItem(itemId);
      const clean = String(text).trim().slice(0, 2000);
      if (!clean) return state;
      const id = eventId("n");
      const entry = { id, item: itemId, at: nowIso(), text: clean };
      overlay.notes.push(entry);
      lastCommittedId = id;
      return commitAndSync("notes", entry);
    },

    async addAttachment(itemId, file) {
      requireCurrentItem(itemId);
      overlay.attachments ||= [];
      const message = attachmentRefusal(overlay.attachments, itemId, file);
      if (message) {
        const err = new Error(message);
        err.inline = true;
        throw err;
      }
      const rawUrl = String(file.url).trim();
      const url = rawUrl.startsWith("data:") ? rawUrl : absoluteHttpUrl(rawUrl);
      const entry = {
        id: eventId("f"),
        item: itemId,
        at: nowIso(),
        name: cleanAttachmentName(file.name),
        url,
      };
      if (file.type) entry.type = String(file.type).slice(0, 120);
      if (Number.isFinite(Number(file.size)) && Number(file.size) >= 0) entry.size = Math.round(Number(file.size));
      overlay.attachments.push(entry);
      lastCommittedId = entry.id;
      return commitAndSync("attachments", entry);
    },

    async removeAttachment(itemId, attachmentId) {
      requireCurrentItem(itemId);
      const list = overlay.attachments || [];
      const next = list.filter((entry) => !(entry && entry.id === attachmentId && entry.item === itemId));
      if (next.length === list.length) return state;
      overlay.attachments = next;
      const result = await commit();
      if (sync) Promise.resolve(sync.markRemoved?.("attachments", attachmentId)).catch(() => {});
      return result;
    },

    async setStatus(itemId, status) {
      requireCurrentItem(itemId);
      if (!(status in STATUSES)) throw new Error(t("s.store.unknownStatus", { 0: status }));
      const id = eventId("s");
      overlay.statuses.push({ id, item: itemId, at: nowIso(), status });
      lastCommittedId = id;
      return commitAndSync("statuses", overlay.statuses[overlay.statuses.length - 1]);
    },

    async saveSprint(sprint) {
      const errors = validateSprint(sprint);
      if (errors.length) throw new Error(errors.join(" "));
      if (sprint.id !== state.currentSprint) throw new Error(t("s.store.pastSprintsAreReadOnly"));
      overlay.sprints.push({ id: eventId("p"), at: nowIso(), sprint: clone(sprint) });
      return commit();
    },

    /** `projectIds`: the projects this page knows, so a project request is not a duplicate. */
    async request(input, projectIds = []) {
      const refusal = requestRefusal(input, state, projectIds);
      if (refusal) throw new Error(refusal);
      overlay.requests ||= [];
      const entry = { id: eventId("q"), at: nowIso(), type: input.type };
      if (input.type === "sprint") {
        const { id, name, start, length, keyDate } = input.sprint;
        entry.sprint = { id, name: String(name).trim(), start, length };
        if (keyDate?.date) entry.sprint.keyDate = { date: keyDate.date, label: String(keyDate.label || "").slice(0, 60) };
      } else {
        entry.project = { id: input.project.id, name: String(input.project.name).trim() };
      }
      const text = String(input.text || "").trim().slice(0, 2000);
      if (text) entry.text = text;
      overlay.requests.push(entry);
      lastCommittedId = entry.id;
      return commitAndSync("requests", entry);
    },

    async setRouting(input) {
      const change = routingChange(board, input);
      overlay.routingOverrides ||= [];
      const entry = { id: eventId("o"), at: nowIso(), ...change };
      overlay.routingOverrides.push(entry);
      lastCommittedId = entry.id;
      return commitAndSync("routingOverrides", entry);
    },

    async revoke(targetId, itemId, label) {
      overlay.revocations ||= [];
      // A request or other item-less entry: no `item` key at all (the inbox schema wants a string when present).
      const entry = { id: eventId("r"), target: targetId, ...(itemId == null ? {} : { item: itemId }), label, at: nowIso() };
      overlay.revocations.push(entry);
      return commitAndSync("revocations", entry);
    },

    /**
     * Re-apply status marks read back from the host channel (dbsync onStatuses).
     * Unknown ids are added to the overlay, an ack on a known one is recorded.
     * Never written back to the channel. Resolves whether anything changed.
     */
    async mergeRemoteStatuses(list) {
      if (!board || !Array.isArray(list)) return false;
      let changed = false;
      for (const doc of list) {
        if (!doc || typeof doc.id !== "string" || typeof doc.item !== "string") continue;
        if (!(doc.status in STATUSES) || Number.isNaN(Date.parse(doc.at))) continue;
        const ackAt = typeof doc.ackAt === "string" && !Number.isNaN(Date.parse(doc.ackAt)) ? doc.ackAt : undefined;
        const known = overlay.statuses.find((st) => st.id === doc.id);
        if (known) {
          if (ackAt && known.ackAt !== ackAt) {
            known.ackAt = ackAt;
            changed = true;
          }
          continue;
        }
        const entry = { id: doc.id, item: doc.item, at: doc.at, status: doc.status };
        if (ackAt) entry.ackAt = ackAt;
        overlay.statuses.push(entry);
        changed = true;
      }
      if (changed) await commit();
      return changed;
    },

    /**
     * Re-apply revocations read back from the host channel (dbsync onRevocations),
     * so an Undo survives empty storage. Unknown ids are added; nothing is written back.
     */
    async mergeRemoteRevocations(list) {
      if (!board || !Array.isArray(list)) return false;
      overlay.revocations ||= [];
      let changed = false;
      for (const doc of list) {
        if (!doc || typeof doc.id !== "string" || typeof doc.target !== "string") continue;
        if (overlay.revocations.some((r) => r.id === doc.id)) continue;
        overlay.revocations.push({ id: doc.id, target: doc.target, item: doc.item ?? null, label: doc.label ?? "", at: doc.at });
        changed = true;
      }
      if (changed) await commit();
      return changed;
    },

    /**
     * Record agent acknowledgements (from onAcks: Map<entryId, {ackAt}>) on the
     * status marks already in the overlay, whichever channel delivered them.
     */
    async mergeStatusAcks(acks) {
      if (!board || !(acks instanceof Map)) return false;
      let changed = false;
      for (const st of overlay.statuses) {
        const ack = acks.get(st.id);
        if (ack && typeof ack.ackAt === "string" && !Number.isNaN(Date.parse(ack.ackAt)) && st.ackAt !== ack.ackAt) {
          st.ackAt = ack.ackAt;
          changed = true;
        }
      }
      if (changed) await commit();
      return changed;
    },

    /** Attach a db sync (from dbsync.js createDbSync), or null to detach. Past entries are not replayed. */
    setSync(next) {
      sync = next && typeof next.write === "function" ? next : null;
    },

    syncing() {
      return Boolean(sync);
    },

    /** { entryId: iso } of what a host channel took. Read-only copy. */
    deliveredMap() {
      return { ...overlay.delivered };
    },

    /**
     * Write again every tracked entry that no channel took, in the order saved.
     * `skip` holds ids the agent already acked. Resolves { sent, failed, total };
     * with no channel connected nothing is attempted (sent 0, failed total).
     */
    async resendPending({ skip = new Set() } = {}) {
      const rows = [];
      for (const kind of TRACKED_KINDS) {
        for (const entry of overlay[kind] || []) {
          if (entry && typeof entry.id === "string" && !overlay.delivered[entry.id] && !skip.has(entry.id)) rows.push({ kind, entry });
        }
      }
      rows.sort((a, b) => String(a.entry.at || "").localeCompare(String(b.entry.at || "")));
      if (!sync) return { sent: 0, failed: rows.length, total: rows.length };
      let sent = 0;
      for (const { kind, entry } of rows) {
        let ok = false;
        try {
          ok = (await sync.write(kind, clone(entry))) === true;
        } catch {
          ok = false;
        }
        if (!ok) break;
        overlay.delivered[entry.id] = nowIso();
        sent += 1;
      }
      if (sent) await commit();
      return { sent, failed: rows.length - sent, total: rows.length };
    },

    lastCommitted() {
      return lastCommittedId;
    },

    persistence() {
      return backend.kind;
    },

    exportAnswers(exportedAt) {
      return annotateAnswers(buildExport(overlay, { projectId: board?.project?.id || "default", exportedAt }), board);
    },

    async reset() {
      overlay = emptyOverlay();
      try {
        await backend.remove(key);
      } catch {
        /* the in-memory overlay is already empty */
      }
      return emit();
    },
  };
}
