// GitHub issue link channel: no token, no setup per device.
//
// A board with `project.github` gets this channel by default. When the operator
// answers, confirms, notes or marks a status, the page builds the same entry
// document the token channel posts (dbsync.js entryDocument, wrapped by
// github.js entryComment) and offers it as a link:
//   https://github.com/<owner>/<repo>/issues/new?title=…&labels=decision-board-entry&body=…
// GitHub's own logged-in session authenticates; the operator taps "Submit new
// issue". The page never calls the GitHub API and holds no credential.
//
// Limits (checked 2026-12-19): GitHub rejects a very long request URL, about 8 KB.
// We keep the whole link under URL_LIMIT. An entry that does not fit is sent in a
// compact form: the big fields (a confirmation's `object`, a long text) are cut and
// replaced by the sha256 of the full value. The agent keeps the full object: it is
// in the board data it published, and it must match that sha256 (see
// INSTALL-FOR-AGENTS.md § 5d "Issue link channel").
//
// Delivery is not observable from a static page (a private repo cannot be read
// without a credential), so an entry stays "pending" until the agent acks it in
// the board data (`project.github.acks`) on the next publish.

import { t } from "./i18n.js";
import { SYNC_KINDS, entryDocument } from "./dbsync.js";
import { ENTRY_MARKER, entryComment, githubConfig } from "./github.js";

export const LINK_LABEL = "decision-board-entry";
export const URL_LIMIT = 7000;
export const BATCH_MAX = 10;
const LONG_STRING = [200, 60, 0];
const BIG_VALUE = 300;

/** JSON with sorted keys and no whitespace: the form that is hashed. `jq -cS` produces the same text. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** sha256 of the canonical JSON of a value (a confirmation object, a package object). */
export async function objectSha256(value) {
  return sha256Hex(canonicalJson(value));
}

/** The compact form of an entry document: big fields cut, each replaced by its sha256. */
export async function compactDoc(doc, keep = LONG_STRING[0]) {
  const out = { ...doc, compact: true };
  const truncated = [];
  for (const key of Object.keys(doc)) {
    const v = doc[key];
    if (key === "object" && v !== undefined) {
      delete out.object;
      out.objectSha256 = await objectSha256(v);
    } else if (typeof v === "string" && v.length > keep) {
      out[key] = v.slice(0, keep);
      out[`${key}Sha256`] = await sha256Hex(v);
      truncated.push(key);
    } else if (v && typeof v === "object" && JSON.stringify(v).length > BIG_VALUE) {
      delete out[key];
      out[`${key}Sha256`] = await objectSha256(v);
      truncated.push(key);
    }
  }
  if (truncated.length) out.truncated = truncated;
  return out;
}

function enc(text) {
  return encodeURIComponent(text);
}

export function issueUrl(cfg, { title, body }) {
  return `https://github.com/${cfg.owner}/${cfg.repo}/issues/new?title=${enc(title)}&labels=${enc(LINK_LABEL)}&body=${enc(body)}`;
}

/** One issue body holding every given document, each with its own marker and fence. */
export function issueBody(docs) {
  return docs.map((d) => entryComment(d)).join("\n");
}

function issueTitle(docs) {
  if (docs.length === 1) return `Decision board entry ${docs[0].id}`;
  return `Decision board: ${docs.length} entries`;
}

function build(cfg, docs) {
  const title = issueTitle(docs);
  const body = issueBody(docs);
  return { title, body, url: issueUrl(cfg, { title, body }), ids: docs.map((d) => d.id) };
}

/** The form of one document that fits a link alone: full when it fits, otherwise compact. */
async function formFor(cfg, doc, limit) {
  if (build(cfg, [doc]).url.length <= limit) return { doc, compact: false };
  let last = doc;
  for (const keep of LONG_STRING) {
    last = await compactDoc(doc, keep);
    if (build(cfg, [last]).url.length <= limit) break;
  }
  return { doc: last, compact: true };
}

/**
 * Pack documents, in order, into as few issue links as fit: at most `max` entries
 * and `limit` characters per link. Resolves [{ title, body, url, ids, compact: [ids] }].
 */
export async function planIssues(cfg, docs, { limit = URL_LIMIT, max = BATCH_MAX } = {}) {
  const plans = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    plans.push({ ...build(cfg, group.map((g) => g.doc)), compact: group.filter((g) => g.compact).map((g) => g.doc.id) });
    group = [];
  };
  for (const doc of docs) {
    const form = await formFor(cfg, doc, limit);
    if (group.length && (group.length >= max || build(cfg, [...group.map((g) => g.doc), form.doc]).url.length > limit)) flush();
    group.push(form);
  }
  flush();
  return plans;
}

/** Every entry document in an issue body. For agents and tests. */
export function parseEntryIssue(body) {
  const text = String(body || "");
  const docs = [];
  for (const part of text.split(ENTRY_MARKER).slice(1)) {
    const match = part.match(/\n(`{3,})json\n([\s\S]*?)\n\1/);
    if (!match) continue;
    try {
      const doc = JSON.parse(match[2]);
      if (doc && typeof doc === "object" && !Array.isArray(doc)) docs.push(doc);
    } catch {
      /* skip a block that is not JSON */
    }
  }
  return docs;
}

/**
 * True when a confirmation still describes this exact object: a compact entry's
 * `objectSha256` equals the hash of the current package object; a full entry's
 * `object` equals it structurally.
 */
export async function confirmationMatches(doc, currentObject) {
  if (!doc || typeof doc !== "object") return false;
  if (typeof doc.objectSha256 === "string") return doc.objectSha256 === (await objectSha256(currentObject));
  return doc.object !== undefined && canonicalJson(doc.object) === canonicalJson(currentObject);
}

/** project.github.acks → Map<entryId, {ackAt, ackBy}>. Bad rows are skipped. */
export function boardAcks(project) {
  const out = new Map();
  const rows = project && typeof project.github === "object" && project.github && Array.isArray(project.github.acks) ? project.github.acks : [];
  for (const row of rows.slice(0, 2000)) {
    if (!row || typeof row.entry !== "string" || typeof row.at !== "string" || Number.isNaN(Date.parse(row.at))) continue;
    out.set(row.entry, { ackAt: row.at, ackBy: typeof row.by === "string" ? row.by.slice(0, 120) : "" });
  }
  return out;
}

/** Entry documents for the pending delivery rows, in the order saved. */
export function docsForPending(exp, pending, { projectId }) {
  const ids = new Set(pending.map((p) => p.id));
  const rows = [];
  for (const kind of SYNC_KINDS) {
    for (const entry of exp?.[kind] || []) {
      if (entry && ids.has(entry.id)) rows.push({ kind, entry });
    }
  }
  rows.sort((a, b) => String(a.entry.at || "").localeCompare(String(b.entry.at || "")));
  return rows.map(({ kind, entry }) => entryDocument(kind, entry, { projectId, by: null, writtenAt: entry.at || new Date().toISOString() }));
}

/**
 * Same surface as dbsync.js createDbSync. write() never delivers: it tells the
 * page an entry was saved (onEntry) and resolves false, so the entry stays
 * "not sent" until the agent acks it in the board data.
 */
export function createGithubLinkSync({ cfg, project, now = () => new Date().toISOString() }) {
  const acks = boardAcks(project);
  const entryListeners = new Set();
  return {
    name: "github-link",
    cfg,
    write(kind, entry) {
      if (!entry || typeof entry.id !== "string" || !SYNC_KINDS.includes(kind)) return Promise.resolve(false);
      let doc;
      try {
        doc = entryDocument(kind, entry, { projectId: String(project?.id || "default"), by: null, writtenAt: now() });
      } catch {
        return Promise.resolve(false);
      }
      for (const fn of entryListeners) {
        try {
          fn(doc);
        } catch {
          /* a listener error never blocks the save */
        }
      }
      return Promise.resolve(false);
    },
    markRemoved() {
      return Promise.resolve(false);
    },
    /** Called with each document the operator just saved. Returns an unsubscribe. */
    onEntry(fn) {
      entryListeners.add(fn);
      return () => entryListeners.delete(fn);
    },
    onAcks(fn) {
      fn(new Map(acks));
      return () => {};
    },
    status() {
      return { readOnly: false, lastError: null, issue: null };
    },
  };
}

export const githubLinkAdapter = {
  name: "github-link",
  detect(env) {
    return (env?.projects || []).some((project) => githubConfig(project));
  },
  async connect(env) {
    if (!(env?.projects || []).some((project) => githubConfig(project))) return null;
    return {
      note: t("s.ghlink.aGithubIssueLink"),
      forProject(project) {
        const cfg = githubConfig(project);
        return cfg ? createGithubLinkSync({ cfg, project }) : null;
      },
    };
  },
};
