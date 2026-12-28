import { getLocale, t, tc } from "./i18n.js";
// Pure derivations over the resolved board state. No DOM in here.

import { confirmOf } from "./confirmbtn.js";
import { readComparisons } from "./compare.js";

export const STATUSES = {
  get todo() { return t("s.model.toDo"); },
  get in_progress() { return t("s.model.inProgress"); },
  get in_review() { return t("s.model.inReview"); },
  get blocked() { return t("s.model.blocked"); },
  get done() { return t("s.model.done"); },
  get cancelled() { return t("s.model.cancelled"); },
};

export const LINK_STATES = {
  get open() { return t("an.state.open"); },
  get draft() { return t("s.flow.draft"); },
  get review() { return t("s.model.inReview"); },
  get queued() { return t("s.model.queued"); },
  get merged() { return t("s.model.merged"); },
  get closed() { return t("s.flow.closed"); },
};

// Order used for summaries ("2 merged / 1 in review").
export const LINK_ORDER = ["merged", "queued", "review", "draft", "open", "closed"];

// ---------- JSON equality ----------

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = sortKeys(v[k]);
    return out;
  }
  return v;
}

/** Stable JSON: object keys sorted, arrays kept in order. */
export const canonical = (v) => JSON.stringify(sortKeys(v));
export const jsonEqual = (a, b) => canonical(a) === canonical(b);

/** Top-level keys whose values differ between two objects. */
export function changedKeys(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  return [...keys].filter((k) => canonical(a?.[k]) !== canonical(b?.[k])).sort();
}

// ---------- dates ----------

const DAY = 86400000;
export const parseDay = (s) => {
  const [y, m, d] = String(s).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
export const isoDay = (d) => d.toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(d.getTime() + n * DAY);
export const daysBetween = (a, b) => Math.round((b.getTime() - a.getTime()) / DAY);

export function nowFor(state) {
  const asOf = state.project?.asOf;
  const d = asOf ? new Date(asOf) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
}
export const todayFor = (state) => parseDay(isoDay(nowFor(state)));

const fmtCache = new Map();
function fmt(tz, opts) {
  const lang = getLocale() === "es" ? "es" : "en-US";
  const k = lang + tz + JSON.stringify(opts);
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat(lang, { timeZone: tz || "UTC", ...opts }));
  return fmtCache.get(k);
}
export const fmtDay = (d) => fmt("UTC", { month: "short", day: "numeric" }).format(d);
export const fmtDayLong = (d) => fmt("UTC", { month: "short", day: "numeric", year: "numeric" }).format(d);
export const fmtStamp = (iso, tz) => {
  const d = new Date(iso);
  return `${fmt(tz, { month: "short", day: "numeric" }).format(d)} ${fmt(tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d)}`;
};

/** "4m", "2h", "3d", or "Dec 3" for anything older than a week. */
export function ago(iso, now) {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (now.getTime() - t) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return fmtDay(new Date(t));
}

// ---------- sprints ----------

export function sprintRange(sprint) {
  const start = parseDay(sprint.start);
  let end;
  if (sprint.length === "month") {
    const next = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));
    end = addDays(next, -1);
  } else {
    end = addDays(start, Number(sprint.length) * 7 - 1);
  }
  const days = daysBetween(start, end) + 1;
  const weeks = [];
  for (let i = 0; i < days; i += 7) weeks.push({ index: weeks.length, start: addDays(start, i), days: Math.min(7, days - i) });
  return { start, end, days, weeks };
}

/**
 * One range that covers every sprint and every dated item: the "Everything" roadmap window.
 * Same shape as sprintRange. Null when nothing has a usable date.
 */
export function spanRange(sprints, items) {
  let start = null;
  let end = null;
  const take = (a, b) => {
    if (!a || !b || Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return;
    if (!start || a < start) start = a;
    if (!end || b > end) end = b;
  };
  for (const sprint of sprints || []) {
    if (!sprint?.start) continue;
    const r = sprintRange(sprint);
    take(r.start, r.end);
  }
  for (const item of items || []) {
    if (item?.start && item?.due) take(parseDay(item.start), parseDay(item.due));
  }
  if (!start) return null;
  const days = daysBetween(start, end) + 1;
  const weeks = [];
  for (let i = 0; i < days; i += 7) weeks.push({ index: weeks.length, start: addDays(start, i), days: Math.min(7, days - i) });
  return { start, end, days, weeks };
}

/** Status buckets for a progress bar, in drawing order. Unknown statuses count as to do. */
export const PROGRESS_ORDER = ["done", "in_review", "in_progress", "blocked", "todo"];

/**
 * Progress of a group of items: counts per status bucket, done of total, and a percent.
 * The percent rounds down, so 100% means every item is done.
 */
export function progressOf(items) {
  const p = sprintProgress(items);
  return { total: p.total, done: p.done, pct: p.pct, counts: { done: p.done, in_review: p.review, in_progress: p.progress, blocked: p.blocked, todo: p.todo } };
}

export function sprintPhase(sprint, today) {
  const r = sprintRange(sprint);
  if (today < r.start) return "upcoming";
  if (today > r.end) return "closed";
  return "current";
}

export function lengthLabel(len) {
  if (len === "month") return t("s.model.wholeMonth");
  return tc("count.week", Number(len));
}

export function validateSprint(s) {
  const errors = [];
  if (!s || typeof s !== "object") return [t("s.model.sprintIsMissing")];
  if (!String(s.name || "").trim()) errors.push(t("s.model.nameIsRequired"));
  if (String(s.name || "").length > 60) errors.push(t("s.model.nameIs60CharactersAt"));
  if (!(s.length === "month" || (Number.isInteger(s.length) && s.length >= 1 && s.length <= 8))) errors.push(t("s.model.lengthIs18Weeks"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.start || "")) errors.push(t("s.model.startDateMustBeYyyy"));
  if (s.keyDate?.date && !/^\d{4}-\d{2}-\d{2}$/.test(s.keyDate.date)) errors.push(t("s.model.keyDateMustBeYyyy"));
  return errors;
}

// ---------- items ----------

export function lastBy(list, itemId) {
  let last = null;
  for (const x of list || []) if (x.item === itemId && (!last || x.at >= last.at)) last = x;
  return last;
}

/**
 * Confirmation state of a confirm item.
 *   none     no package yet
 *   pending  package ready, never confirmed
 *   valid    confirmed, and the stored copy equals the current object
 *   expired  confirmed, but the object changed afterwards
 */
export function confirmation(item, state) {
  const pkg = packageFor(item, state);
  if (!pkg) return { state: "none" };
  const c = lastBy(state.confirmations, item.id);
  if (!c) return { state: "pending", pkg };
  if (jsonEqual(c.object, pkg.object)) return { state: "valid", pkg, c };
  return { state: "expired", pkg, c, changed: changedKeys(c.object, pkg.object) };
}

/** The one-line summary, for the detail view when there is no lede (a lede already says more). */
export function detailBrief(item) {
  const s = typeof item?.summary === "string" ? item.summary.trim() : "";
  if (!s) return null;
  const lede = typeof item?.lede === "string" ? item.lede.trim() : "";
  return lede ? null : s;
}

/** "owner · summary" for a list row, leaving out whichever part is missing. */
export function subline(owner, summary) {
  return [owner, summary].filter((v) => typeof v === "string" && v.trim()).join(" · ");
}

/** A task with status "blocked", and the open items it lists in `deps` (the only blocker the data can name). */
export function taskBlockers(item, state) {
  if (item?.status !== "blocked") return { blocked: false, by: [] };
  const byId = new Map((state?.items || []).map((i) => [i.id, i]));
  const by = (Array.isArray(item.deps) ? item.deps : [])
    .filter((id) => byId.get(id)?.status !== "done")
    .map((id) => ({ id, title: byId.get(id)?.title || "" }));
  return { blocked: true, by };
}


/**
 * Resolve the record an item points at, the one way every caller does it.
 * `item[field]` wins. Only when that field is absent do we use the back
 * reference (`record.item === item.id`), and only when exactly one record
 * names the item and no other item claims it. Anything ambiguous is null, so
 * the operator never confirms or answers something other than what is shown.
 */
function resolveRef(item, list, field, items) {
  if (!item) return null;
  const records = Array.isArray(list) ? list : [];
  if (item[field]) return records.find((r) => r.id === item[field]) || null;
  const claimed = new Set((items || []).filter((i) => i && i.id !== item.id && i[field]).map((i) => i[field]));
  const named = records.filter((r) => r.item === item.id && !claimed.has(r.id));
  return named.length === 1 ? named[0] : null;
}

export const questionFor = (item, state) => resolveRef(item, state?.questions, "question", state?.items);
export const packageFor = (item, state) => resolveRef(item, state?.packages, "package", state?.items);

/**
 * Every question the operator answers on an item: its own, then those of its
 * valid comparison pairs. A pair that cannot be drawn cannot ask anything.
 */
export function itemQuestions(item, state) {
  const own = questionFor(item, state);
  const out = own ? [own] : [];
  for (const entry of readComparisons(item, state?.questions)) {
    const q = entry.ok && entry.pair.question ? (state?.questions || []).find((x) => x.id === entry.pair.question) : null;
    if (q && !out.includes(q)) out.push(q);
  }
  return out;
}

/** The first of them still waiting for an answer, else the item's own. */
export function openQuestionFor(item, state) {
  return itemQuestions(item, state).find((q) => !q.answer) || questionFor(item, state) || null;
}

/**
 * Who or what an open item waits on. `waitingOn.kind` names it; the page groups the Waiting tab by it.
 * Order here is display order.
 */
export const WAIT_KINDS = ["operator", "third", "card", "pr", "codex", "promotion", "agent", "queued"];
/** Derived group for an item with no `waitingOn`: it cannot say more than its status does. */
export const WAIT_UNSPECIFIED = "unspecified";
export const WAIT_REF_MAX = 200;
export const WAIT_NOTE_MAX = 300;
export const WAIT_NEEDS_REF = ["card", "pr"];

/** The valid `waitingOn` of an item, or null. Never throws; callers that need the reasons use waitingOnProblems. */
export function waitingOnOf(item) {
  const w = item?.waitingOn;
  if (!w || typeof w !== "object" || Array.isArray(w) || !WAIT_KINDS.includes(w.kind)) return null;
  const ref = typeof w.ref === "string" && w.ref.trim() ? w.ref.trim().slice(0, WAIT_REF_MAX) : "";
  const note = typeof w.note === "string" && w.note.trim() ? w.note.trim().slice(0, WAIT_NOTE_MAX) : "";
  return { kind: w.kind, ...(ref ? { ref } : {}), ...(note ? { note } : {}) };
}

/** Why a `waitingOn` value is not usable, as short messages. Empty means valid (or absent). */
export function waitingOnProblems(w) {
  if (w == null) return [];
  if (typeof w !== "object" || Array.isArray(w)) return [t("s.model.waitingonMustBeAnObject")];
  const out = [];
  if (!WAIT_KINDS.includes(w.kind)) out.push(t("s.model.waitingonKindMustBeOne", { 0: WAIT_KINDS.join(", ") }));
  for (const key of Object.keys(w)) if (!["kind", "ref", "note"].includes(key)) out.push(t("s.model.waitingonIsNotAKnown", { 0: key }));
  if (w.ref != null && (typeof w.ref !== "string" || w.ref.length > WAIT_REF_MAX)) out.push(t("s.model.waitingonRefMustBeText", { 0: WAIT_REF_MAX }));
  if (w.note != null && (typeof w.note !== "string" || w.note.length > WAIT_NOTE_MAX)) out.push(t("s.model.waitingonNoteMustBeText", { 0: WAIT_NOTE_MAX }));
  if (WAIT_NEEDS_REF.includes(w.kind) && !(typeof w.ref === "string" && w.ref.trim())) out.push(t("s.model.waitingonRefIsRequiredWhen", { 0: w.kind }));
  return out;
}

/**
 * The wait group of an item the page lists as waiting. An explicit `waitingOn` wins; without one the group comes from
 * status only ("agent" when work started, "queued" when it did not, "unspecified" for a blocked item that says nothing).
 */
export function waitKind(item) {
  const w = waitingOnOf(item);
  if (w) return w.kind;
  if (item?.status === "blocked") return WAIT_UNSPECIFIED;
  if (item?.status === "todo") return "queued";
  return "agent";
}

/**
 * Whose turn is it?  "you" | "waiting" | "resolved" | "cancelled" (never in the inbox)
 * Drives the inbox tabs and every "needs you" count.
 */
export function turn(item, state) {
  if (item.status === "cancelled") return "cancelled";
  if (item.status === "done") return "resolved";
  if (item.kind === "confirm") {
    const cs = confirmation(item, state);
    if (cs.state === "none") return "waiting";
    if (cs.state === "valid") return "resolved";
    const d = lastBy(state.decisions, item.id);
    if (cs.state === "pending" && d && d.decision === "not_yet" && d.at >= (cs.pkg.preparedAt || "")) return "waiting";
    return "you";
  }
  if (item.kind === "task" && confirmOf(item)) {
    const response = lastBy(state.decisions || [], item.id);
    if (response && ["not_yet", "request_changes"].includes(response.decision) &&
        response.at >= (item.askedAt || item.updatedAt || "")) return "waiting";
  }
  if (item.kind === "decision") {
    const asked = itemQuestions(item, state);
    // No question resolves: there is nothing to answer yet, so it waits on the agent (like a confirm without a package).
    if (!asked.length) return "waiting";
    if (asked.every((x) => x.answer)) return "resolved";
    return item.needs === "agent" ? "waiting" : "you";
  }
  return item.needs === "you" ? "you" : "waiting";
}

/**
 * Steps on a task, split by who does them. A step with `who: "agent"` is agent
 * side work; any other step (including no `who`) belongs to the person.
 */
export function stepsByWho(item) {
  const steps = Array.isArray(item?.steps) ? item.steps : [];
  return { yours: steps.filter((s) => s?.who !== "agent"), agent: steps.filter((s) => s?.who === "agent") };
}

/** What the operator has to do on a card that is their turn. Order is display order. */
export const ACTION_TYPES = ["answer", "confirm", "do"];

/**
 * What a card asks of the operator.
 *   answer   a decision whose question has no answer yet
 *   confirm  an exact confirmation that is pending, or expired because the object changed
 *   do       a plain task the operator performs
 *   null     not the operator's turn
 */
export function actionType(item, state) {
  if (!item || turn(item, state) !== "you") return null;
  if (item.kind === "decision") return "answer";
  if (item.kind === "confirm" || (item.kind === "task" && confirmOf(item))) return "confirm";
  return "do";
}

/** { answer, confirm, do, total } over the items that are the operator's turn. */
export function actionCounts(items, state) {
  const counts = { answer: 0, confirm: 0, do: 0, total: 0 };
  for (const item of items || []) {
    const type = actionType(item, state);
    if (!type) continue;
    counts[type] += 1;
    counts.total += 1;
  }
  return counts;
}

export function linkCounts(item) {
  const w = workCounts(item);
  return { prs: w.prs.total, issues: w.issues.total };
}

/** One key per pull request: its URL without fragment, query or trailing slash (origin lowercased), else `#number`. */
function prKeyOf(link) {
  if (typeof link.url === "string" && link.url.trim()) {
    try {
      const url = new URL(link.url.trim());
      return `${url.origin.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`;
    } catch {
      return link.url.trim();
    }
  }
  return Number.isInteger(link.number) ? `#${link.number}` : Symbol("pr");
}

/**
 * Linked work, one definition for the roadmap list, its bars and the detail:
 * pull requests merged of all pull requests (one per number), and issues
 * resolved (closed, or with a merged PR) of all issues (a comment link is its issue).
 */
export function workCounts(items) {
  const list = Array.isArray(items) ? items : [items];
  const prs = new Map();
  for (const item of list) {
    for (const link of item?.links || []) {
      if (!link || linkKind(link) !== "pr") continue;
      const key = prKeyOf(link);
      if (!prs.has(key) || link.state === "merged") prs.set(key, link.state);
    }
  }
  const cov = issueCoverage(list);
  return {
    prs: { merged: [...prs.values()].filter((st) => st === "merged").length, total: prs.size },
    issues: { resolved: cov.counts.closed + cov.counts.merged, total: cov.total },
  };
}

export function linkCountLabel(item) {
  const { prs, issues } = linkCounts(item);
  const parts = [];
  if (prs) parts.push(tc("count.prShort", prs));
  if (issues) parts.push(tc("count.issue", issues));
  return parts.join(" · ");
}

/**
 * Merge mark for a roadmap bar, from pull-request links only.
 * Every PR merged → Merged. Some merged → "2/3 merged".
 * An open, draft, review, or queued PR with none merged → In review.
 * No pull requests, or only closed ones → nothing.
 */
export function prMergeStatus(item) {
  const prs = (item?.links || []).filter((link) => link && linkKind(link) === "pr");
  if (!prs.length) return null;
  const { merged, total } = workCounts(item).prs;
  const label = t("rm.prsLabel", { merged, total });
  if (merged === total) return { kind: "merged", label, merged, total };
  if (merged > 0) return { kind: "partial", label, merged, total };
  const moving = prs.some((link) => link.state === "open" || link.state === "draft" || link.state === "review" || link.state === "queued");
  if (moving) return { kind: "review", label, merged, total };
  return null;
}

/** GitHub issue/PR and Linear identifiers taken from the URL text. No network. */
export function detectWorkUrl(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "github.com") {
    const match = url.pathname.match(/^\/[^/]+\/([^/]+)\/(issues|pull)\/(\d+)\/?$/);
    if (!match) return null;
    return { type: match[2] === "pull" ? "pr" : "issue", label: `${match[1]}#${match[3]}` };
  }
  if (host === "linear.app") {
    const match = url.pathname.match(/([A-Za-z][A-Za-z0-9]+-\d+)/);
    if (!match) return { type: "linear", label: "Linear" };
    return { type: "linear", label: match[1].toUpperCase() };
  }
  return null;
}

export function linkKind(link) {
  const explicit = link?.type;
  if (explicit === "pr" || explicit === "issue" || explicit === "linear") return explicit;
  return detectWorkUrl(link?.url)?.type || "url";
}

/** One key per issue: a URL without its fragment or trailing slash (a comment link is its issue; the query stays, as some trackers put the id there), else `#number`. */
function issueKey(link) {
  if (typeof link.url === "string" && link.url.trim()) {
    try {
      const url = new URL(link.url.trim());
      return `${url.origin.toLowerCase()}${url.pathname.replace(/\/+$/, "")}${url.search}`;
    } catch {
      return link.url.trim();
    }
  }
  return Number.isInteger(link.number) ? `#${link.number}` : null;
}

/** Issue coverage buckets, most advanced first. */
export const ISSUE_ORDER = ["closed", "merged", "in_pr", "no_pr"];
const MOVING_PR = new Set(["open", "draft", "review", "queued"]);

/**
 * Where one issue link stands: `closed` when the issue is closed; else `merged` when one of its
 * pull requests (`link.prs`) merged; else `in_pr` when one is still open; else `no_pr`
 * (no pull request, only closed ones, or `prs` absent).
 */
export function issueStatus(link) {
  if (link?.state === "closed") return "closed";
  const prs = Array.isArray(link?.prs) ? link.prs : [];
  if (prs.some((pr) => pr?.state === "merged")) return "merged";
  if (prs.some((pr) => MOVING_PR.has(pr?.state))) return "in_pr";
  return "no_pr";
}

/**
 * Issue coverage over one item or many: how many issue links, and how many are closed,
 * have a merged pull request, have only open ones, or have none. An issue linked from two
 * items counts once, at its most advanced bucket. Cancelled items add nothing.
 */
export function issueCoverage(items) {
  const list = Array.isArray(items) ? items : [items];
  const best = new Map();
  for (const item of list) {
    if (item?.status === "cancelled") continue; // a cancelled item drops out of every count
    for (const link of item?.links || []) {
      if (!link || linkKind(link) !== "issue") continue;
      const key = issueKey(link);
      const status = issueStatus(link);
      if (!key) {
        best.set(Symbol("issue"), status);
        continue;
      }
      const prev = best.get(key);
      if (!prev || ISSUE_ORDER.indexOf(status) < ISSUE_ORDER.indexOf(prev)) best.set(key, status);
    }
  }
  const counts = { closed: 0, merged: 0, in_pr: 0, no_pr: 0 };
  for (const status of best.values()) counts[status] += 1;
  return { total: best.size, counts };
}

/** "2 merged / 1 in review" */
export function linkStateSummary(item) {
  const counts = {};
  for (const l of item.links || []) {
    if (!l?.state || !(l.state in LINK_STATES)) continue;
    counts[l.state] = (counts[l.state] || 0) + 1;
  }
  return LINK_ORDER.filter((s) => counts[s]).map((s) => `${counts[s]} ${LINK_STATES[s].toLowerCase()}`).join(" / ");
}

export function itemsInSprint(state, sprintId) {
  return state.items.filter((it) => it.sprint === sprintId);
}

/**
 * The one definition of sprint progress, shared by the Overview, Analytics and the Roadmap:
 * items by status, with `cancelled` items left out of the numerator and the denominator. Done means `status: "done"`; a missing or unknown status counts as to do.
 * The percentage is done over all items, rounded DOWN, so 100% means every item is done
 * (199 of 200 reads 99%).
 */
export function sprintProgress(items) {
  // Cancelled items (descoped or superseded) are out of scope: neither done nor part of the total.
  const list = (Array.isArray(items) ? items : []).filter((i) => i?.status !== "cancelled");
  const n = (s) => list.filter((i) => i?.status === s).length;
  const total = list.length;
  const done = n("done");
  const review = n("in_review");
  const progress = n("in_progress");
  const blocked = n("blocked");
  return { total, done, review, progress, moving: progress + review, blocked, todo: total - done - review - progress - blocked, pct: total ? Math.floor((done / total) * 100) : 0 };
}

const OPEN_PR_STATES = new Set(["open", "draft", "review", "queued"]);

/**
 * sprintProgress per group (lane), plus the linked work still open: issue links with `state: "open"`
 * and PR links in `open`, `draft`, `review` or `queued`. Lanes with no items are left out. Groups are
 * ordered by remaining work (items not done), most first, then by name. Items on no known lane go
 * under their own `lane` id (or "").
 */
export function groupProgress(items, lanes) {
  const list = Array.isArray(items) ? items : [];
  const names = new Map((lanes || []).map((l) => [l.id, l]));
  const byLane = new Map();
  for (const it of list) {
    const id = it.lane || "";
    if (!byLane.has(id)) byLane.set(id, []);
    byLane.get(id).push(it);
  }
  const rows = [...byLane.entries()].map(([id, group]) => {
    const links = group.flatMap((it) => (Array.isArray(it.links) ? it.links : []));
    const lane = names.get(id) || { id, name: id || t("s.model.other"), color: "" };
    return {
      lane,
      ...sprintProgress(group),
      remaining: group.filter((i) => i.status !== "done" && i.status !== "cancelled").length,
      openIssues: links.filter((l) => l?.type === "issue" && l.state === "open").length,
      openPrs: links.filter((l) => l?.type === "pr" && OPEN_PR_STATES.has(l.state)).length,
    };
  });
  return rows.sort((a, b) => b.remaining - a.remaining || String(a.lane.name).localeCompare(String(b.lane.name)));
}

export function dueIn(item, today) {
  if (!item.due) return null;
  return daysBetween(today, parseDay(item.due));
}

/** Item titles longer than this still render. The list clamps them with an ellipsis. */
export const TITLE_MAX = 140;

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_TOKENS = {
  ink: "var(--ink)",
  faint: "var(--faint)",
  mute: "var(--mute)",
  signal: "var(--signal)",
  panel: "var(--panel)",
  green: "var(--green)",
  red: "var(--red)",
  amber: "var(--amber)",
  violet: "var(--violet)",
  blue: "var(--blue)",
};
const NEUTRAL_COLOR = "var(--faint)";

/**
 * Colors from the board may only be #rgb, #rrggbb, #rrggbbaa, or a known token.
 * Anything else, including url(), becomes a neutral color. No network request.
 */
export function safeColor(value) {
  if (typeof value !== "string") return NEUTRAL_COLOR;
  const s = value.trim();
  if (HEX_COLOR.test(s)) return s;
  return COLOR_TOKENS[s.toLowerCase()] || NEUTRAL_COLOR;
}

/** Curated project accents. Stable, distinct, and safe as a small dot on either theme. */
export const PROJECT_PALETTE = ["#2231dd", "#0b7a55", "#b45309", "#7e22ce", "#0f766e", "#be123c", "#1d4ed8", "#a16207"];

/**
 * Hex or a named token, or empty. The same allowlist as safeColor.
 * A bad value, including url(), is dropped. No network request.
 */
export function sanitizeColor(value) {
  if (typeof value !== "string") return "";
  const s = value.trim();
  if (HEX_COLOR.test(s)) return s.toLowerCase();
  const key = s.toLowerCase();
  return Object.prototype.hasOwnProperty.call(COLOR_TOKENS, key) ? key : "";
}

/** Same id, same color, in this process and the next. */
export function hashProjectColor(id) {
  let hash = 2166136261;
  const text = String(id ?? "");
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return PROJECT_PALETTE[(hash >>> 0) % PROJECT_PALETTE.length];
}

/**
 * Local override, then project.color, then the index color, then the palette.
 * Each input is sanitized. A bad value is skipped.
 */
export function resolveProjectColor({ id, board, index, override } = {}) {
  return sanitizeColor(override) || sanitizeColor(board) || sanitizeColor(index) || hashProjectColor(id);
}

/** Empty when the title is within the cap. The item still renders either way. */
export function titleWarning(title) {
  const text = title == null ? "" : String(title);
  if (text.length <= TITLE_MAX) return "";
  return t("s.model.titleIsCharactersTheCap", { 0: text.length, 1: TITLE_MAX });
}

/** One line, trimmed, cut with an ellipsis past `max` characters. */
export function excerpt(text, max = 280) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trimEnd()}…`;
}

/** Text for the hover card. Title is complete. Body is a summary or lede excerpt. */
export function previewDataset(item) {
  const title = item?.title == null ? "" : String(item.title);
  if (!title) return {};
  const data = {
    previewTitle: title,
    previewBody: excerpt(item?.summary || item?.lede || ""),
  };
  if (item?.id) data.previewId = String(item.id);
  const warning = titleWarning(title);
  if (warning) data.previewWarn = warning;
  return data;
}

const DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|gif|webp)(?:;charset=[A-Za-z0-9._-]+)?(?:;base64)?$/i;
const DATA_FILE = /^data:(?:image\/(?:png|jpeg|jpg|gif|webp)|application\/pdf|text\/plain|text\/csv|application\/json)(?:;charset=[A-Za-z0-9._-]+)?(?:;base64)?$/i;
const IMAGE_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp"]);

function dataHeader(value) {
  const raw = String(value ?? "").trim();
  const comma = raw.indexOf(",");
  if (comma < 0) return "";
  return raw.slice(0, comma);
}

/** Raster image data URLs only. SVG and every other data: type stay closed. */
export function isPreviewDataImage(value) {
  const header = dataHeader(value);
  if (!header || /[\s"'<>]/.test(header) || /svg/i.test(header)) return false;
  return DATA_IMAGE.test(header);
}

/** Data URLs a person may store. Still not a link unless isPreviewDataImage. */
export function isAllowedDataUrl(value) {
  const header = dataHeader(value);
  if (!header || /[\s"'<>]/.test(header) || /svg/i.test(header)) return false;
  return DATA_FILE.test(header);
}

/**
 * Only http(s) links are rendered as links.
 * `{ allowDataImage: true }` also accepts data:image png, jpeg, gif, and webp.
 * SVG and any other data: URL stay null.
 */
export function safeUrl(u, options) {
  const raw = String(u ?? "").trim();
  if (options?.allowDataImage && isPreviewDataImage(raw)) return raw;
  try {
    const url = new URL(raw, location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** An http(s) URL the author wrote out in full. Empty, missing, or relative text is null, not the board's own URL. */
export function explicitUrl(u) {
  const raw = String(u ?? "").trim();
  return /^https?:\/\//i.test(raw) ? safeUrl(raw) : null;
}

/** File name from an absolute URL path, or "link". The result is plain text. */
export function linkAttachmentName(url) {
  try {
    const last = new URL(url).pathname.split("/").filter(Boolean).pop() || "";
    const name = decodeURIComponent(last).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (name) return name.slice(0, 180);
  } catch {
    /* fall through */
  }
  return "link";
}

/**
 * Image preview src, or null.
 * http(s) only when the type or the path is png, jpeg, gif, or webp.
 * data: only for those same image types. Never SVG.
 */
export function attachmentPreviewUrl(url, type) {
  const raw = String(url ?? "").trim();
  const mime = String(type || "").split(";")[0].trim().toLowerCase();
  if (/svg/i.test(mime) || /\.svg(?:[?#]|$)/i.test(raw)) return null;
  if (isPreviewDataImage(raw)) return raw;
  const href = safeUrl(raw);
  if (!href || /\.svg(?:[?#]|$)/i.test(href)) return null;
  if (IMAGE_MIME.has(mime)) return href;
  if (!mime && /\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(href)) return href;
  return null;
}

/** "400 KB", "2.0 MB". Rounds KB up so a byte over the cap does not display as the cap. */
export function formatByteCount(n) {
  const bytes = Math.round(Number(n));
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.ceil(bytes / 1024)} KB`;
  const mb = bytes / 1048576;
  return `${mb >= 10 ? Math.ceil(mb) : mb.toFixed(1)} MB`;
}

/** How much the board shows. "compact" (default): what the operator needs to decide and to see progress. "full": every panel. */
export const DENSITIES = ["compact", "full"];

/** The viewer's own choice wins over project.density; anything unknown is "compact". */
export function densityOf(project, pref = null) {
  if (DENSITIES.includes(pref)) return pref;
  return project?.density === "full" ? "full" : "compact";
}
