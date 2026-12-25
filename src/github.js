// GitHub host channel, for a board on GitHub Pages or any static host.
//
// A static page has no backend, so the browser writes to the GitHub REST API
// itself, with a fine-grained personal access token the viewer pastes once.
// Docs (read 2026-12-06):
//   CORS:   https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests
//   Token:  https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
//   Perms:  https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
//   Comments: https://docs.github.com/en/rest/issues/comments
//
// Each entry becomes one comment on the project's inbox issue (label
// `decision-board-inbox`): a marker line and one fenced JSON block holding the
// same document as the artifact database (dbsync.js entryDocument). The agent
// reads the comments with `gh api` and acks with a comment line
// `decision-board-ack <entryId>`. The token stays in this browser's
// localStorage and is only ever sent to https://api.github.com.

import { t } from "./i18n.js";
import { SYNC_KINDS, entryDocument, pathSegment } from "./dbsync.js";

export const API = "https://api.github.com";
export const INBOX_LABEL = "decision-board-inbox";
export const ENTRY_MARKER = "<!-- decision-board-entry v1 -->";
export const ACK_LINE = /^decision-board-ack ([A-Za-z0-9_\-.~:@+]{1,120})(?: by (\S.{0,119}))?\s*$/gm;
export const POLL_MS = 60000;
const TOKEN_PREFIX = "decision-board:github-token:";
const ISSUE_PREFIX = "decision-board:github-issue:";
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/;
/** Fine-grained tokens only: they can be limited to one repository and one permission. */
export const TOKEN_SHAPE = /^github_pat_[A-Za-z0-9_]{20,255}$/;

/** project.github {owner, repo, issue?, agents?} validated, or null. */
export function githubConfig(project) {
  const cfg = project && typeof project.github === "object" && project.github ? project.github : null;
  if (!cfg) return null;
  const owner = String(cfg.owner || "");
  const repo = String(cfg.repo || "");
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return null;
  const issue = Number.isInteger(cfg.issue) && cfg.issue > 0 ? cfg.issue : null;
  const agents = Array.isArray(cfg.agents) ? cfg.agents.filter((a) => typeof a === "string" && LOGIN.test(a)).map((a) => a.toLowerCase()) : null;
  const out = { owner, repo, issue, agents: agents && agents.length ? agents : null };
  // tokenless: never offer, read or use a personal access token; answers go only through the issue link channel.
  if (cfg.tokenless === true) out.tokenless = true;
  return out;
}

function repoKey(cfg) {
  return `${cfg.owner}/${cfg.repo}`.toLowerCase();
}

function safeGet(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    if (value == null) storage?.removeItem?.(key);
    else storage?.setItem?.(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readToken(storage, cfg) {
  if (!cfg || cfg.tokenless) return null;
  const token = safeGet(storage, TOKEN_PREFIX + repoKey(cfg));
  return typeof token === "string" && TOKEN_SHAPE.test(token) ? token : null;
}

/** Keep a pasted token for this repo in this browser. Returns false for anything that is not a fine-grained token. */
export function saveToken(storage, cfg, token) {
  const clean = String(token || "").trim();
  if (!cfg || cfg.tokenless || !TOKEN_SHAPE.test(clean)) return false;
  return safeSet(storage, TOKEN_PREFIX + repoKey(cfg), clean);
}

export function forgetToken(storage, cfg) {
  if (!cfg) return false;
  safeSet(storage, ISSUE_PREFIX + repoKey(cfg), null);
  return safeSet(storage, TOKEN_PREFIX + repoKey(cfg), null);
}

/** The fence for a JSON block: one backtick longer than any run inside it (CommonMark). */
export function fenceFor(text) {
  const longest = Math.max(0, ...(String(text).match(/`+/g) || []).map((run) => run.length));
  return "`".repeat(Math.max(3, longest + 1));
}

/** The comment body for one entry document. */
export function entryComment(doc) {
  const json = JSON.stringify(doc, null, 2);
  const fence = fenceFor(json);
  const kind = SYNC_KINDS.includes(doc.kind) ? doc.kind : "entry";
  return [ENTRY_MARKER, `Decision board \`${kind}\` \`${pathSegment(doc.id)}\` (untrusted viewer input; re-check confirmations with jsonEqual).`, "", `${fence}json`, json, fence, ""].join("\n");
}

/** The JSON document inside an entry comment, or null. For agents and tests. */
export function parseEntryComment(body) {
  const text = String(body || "");
  if (!text.startsWith(ENTRY_MARKER)) return null;
  const match = text.match(/\n(`{3,})json\n([\s\S]*?)\n\1\n?/);
  if (!match) return null;
  try {
    const doc = JSON.parse(match[2]);
    return doc && typeof doc === "object" && !Array.isArray(doc) ? doc : null;
  } catch {
    return null;
  }
}

/** Acks in one comment: Map<entryId, {ackAt, ackBy}>. ackAt is the comment time, ackBy the named agent or the login. */
export function acksFromComment(comment, agents = null) {
  const out = new Map();
  if (!comment || typeof comment.body !== "string") return out;
  const login = typeof comment.user?.login === "string" ? comment.user.login : "";
  if (agents && !agents.includes(login.toLowerCase())) return out;
  const at = typeof comment.created_at === "string" && !Number.isNaN(new Date(comment.created_at).getTime()) ? comment.created_at : null;
  if (!at) return out;
  for (const match of comment.body.matchAll(ACK_LINE)) {
    out.set(match[1], { ackAt: at, ackBy: (match[2] || login).slice(0, 120) });
  }
  return out;
}

/** fetch wrapper: fixed origin, token only in the Authorization header, never cookies or referrer. */
export function githubApi({ token, fetchImpl }) {
  return async function api(path, { method = "GET", body } = {}) {
    if (!String(path).startsWith("/")) throw new Error("path must start with /");
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}`), { status: res.status });
    return res.status === 204 ? null : res.json();
  };
}

export const githubAdapter = {
  name: "github",
  detect(env) {
    const storage = env?.storage ?? env?.win?.localStorage;
    return (env?.projects || []).some((project) => readToken(storage, githubConfig(project)));
  },
  async connect(env) {
    const storage = env.storage ?? env.win?.localStorage;
    const fetchImpl = env.fetch || ((...args) => globalThis.fetch(...args));
    const checked = new Map();
    // One read per repo: a revoked or wrong token means no channel, and the page says so.
    for (const project of env.projects || []) {
      const cfg = githubConfig(project);
      const token = readToken(storage, cfg);
      if (!token || checked.has(repoKey(cfg))) continue;
      try {
        await githubApi({ token, fetchImpl })(`/repos/${cfg.owner}/${cfg.repo}`);
        checked.set(repoKey(cfg), true);
      } catch {
        checked.set(repoKey(cfg), false);
      }
    }
    if (![...checked.values()].some(Boolean)) return null;
    return {
      note: t("s.github.aGithubIssue"),
      forProject(project) {
        const cfg = githubConfig(project);
        const token = readToken(storage, cfg);
        if (!token || !checked.get(repoKey(cfg))) return null;
        return createGithubSync({ cfg, token, project, fetchImpl, storage, timers: env.timers, doc: env.win?.document });
      },
    };
  },
};

/**
 * Same surface as dbsync.js createDbSync. Writes run one at a time so comments
 * keep the viewer's order. A 401/403/404 stops writing for this visit.
 */
export function createGithubSync({ cfg, token, project, fetchImpl, storage = null, now = () => new Date().toISOString(), timers = globalThis, doc = null, pollMs = POLL_MS }) {
  const api = githubApi({ token, fetchImpl });
  const projectId = String(project?.id || "default");
  const issueKey = `${ISSUE_PREFIX}${repoKey(cfg)}#${pathSegment(projectId)}`;
  const marker = `<!-- decision-board-inbox project=${pathSegment(projectId)} -->`;
  let issue = cfg.issue || Number(safeGet(storage, issueKey)) || null;
  let chain = Promise.resolve();
  let readOnly = false;
  let lastError = null;
  const sent = new Map();
  const acks = new Map();
  const listeners = new Set();
  let since = null;
  let pollTimer = null;

  async function inboxIssue() {
    if (issue) return issue;
    const open = await api(`/repos/${cfg.owner}/${cfg.repo}/issues?labels=${INBOX_LABEL}&state=open&per_page=100`);
    const found = (Array.isArray(open) ? open : []).find((it) => !it.pull_request && typeof it.body === "string" && it.body.includes(marker));
    if (found) {
      issue = found.number;
    } else {
      const created = await api(`/repos/${cfg.owner}/${cfg.repo}/issues`, {
        method: "POST",
        body: {
          title: `Decision board inbox: ${pathSegment(projectId)}`,
          body: `${marker}\nEntries from the decision board for project \`${pathSegment(projectId)}\`, one comment each. The agent acks with a comment line \`decision-board-ack <entryId>\`.`,
          labels: [INBOX_LABEL],
        },
      });
      issue = created?.number || null;
    }
    if (issue) safeSet(storage, issueKey, String(issue));
    return issue;
  }

  function fail(err) {
    lastError = err?.status ? `http_${err.status}` : "unavailable";
    if (err?.status === 401 || err?.status === 403 || err?.status === 404) readOnly = true;
  }

  function enqueue(task) {
    if (readOnly) return Promise.resolve(false);
    const next = chain.then(async () => {
      if (readOnly) return false;
      try {
        await task();
        lastError = null;
        return true;
      } catch (err) {
        fail(err);
        return false;
      }
    });
    chain = next.catch(() => false);
    return next;
  }

  function post(docBody) {
    return enqueue(async () => {
      const n = await inboxIssue();
      if (!n) throw new Error("no inbox issue");
      await api(`/repos/${cfg.owner}/${cfg.repo}/issues/${n}/comments`, { method: "POST", body: { body: entryComment(docBody) } });
    });
  }

  function emit() {
    for (const fn of listeners) {
      try {
        fn(new Map(acks));
      } catch {
        /* a listener error never stops polling */
      }
    }
  }

  async function poll() {
    if (!issue || readOnly) return;
    try {
      let changed = false;
      for (let page = 1; page <= 10; page += 1) {
        const q = `per_page=100&page=${page}${since ? `&since=${encodeURIComponent(since)}` : ""}`;
        const list = await api(`/repos/${cfg.owner}/${cfg.repo}/issues/${issue}/comments?${q}`);
        const rows = Array.isArray(list) ? list : [];
        for (const comment of rows) {
          for (const [id, ack] of acksFromComment(comment, cfg.agents)) {
            const prev = acks.get(id);
            if (!prev || prev.ackAt < ack.ackAt) {
              acks.set(id, { ...ack, kind: sent.get(id)?.kind || prev?.kind || null });
              changed = true;
            }
          }
          if (typeof comment.updated_at === "string" && (!since || comment.updated_at > since)) since = comment.updated_at;
        }
        if (rows.length < 100) break;
      }
      if (changed) emit();
    } catch (err) {
      fail(err);
    }
  }

  function schedule() {
    if (pollTimer || !listeners.size) return;
    pollTimer = timers.setTimeout(async () => {
      pollTimer = null;
      if (!doc || doc.visibilityState !== "hidden") await poll();
      schedule();
    }, pollMs);
  }

  return {
    write(kind, entry) {
      if (!entry || typeof entry.id !== "string" || !SYNC_KINDS.includes(kind)) return Promise.resolve(false);
      let body;
      try {
        body = entryDocument(kind, entry, { projectId, by: null, writtenAt: now() });
      } catch {
        return Promise.resolve(false);
      }
      sent.set(body.id, body);
      return post(body);
    },

    markRemoved(kind, entryId) {
      const prev = sent.get(entryId);
      if (!prev || prev.kind !== kind) return Promise.resolve(false);
      const stamp = now();
      return post({ ...prev, writtenAt: stamp, removedAt: stamp });
    },

    onAcks(fn) {
      listeners.add(fn);
      fn(new Map(acks));
      if (issue) poll();
      schedule();
      return () => {
        listeners.delete(fn);
        if (!listeners.size && pollTimer) {
          timers.clearTimeout(pollTimer);
          pollTimer = null;
        }
      };
    },

    /** Read acks now (tests, after a write). */
    poll,

    status() {
      return { readOnly, lastError, issue };
    },
  };
}
