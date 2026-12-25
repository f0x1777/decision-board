// Pure PR-flow derivations: stages, the stage funnel, cycle/queue/CI times,
// merged per day, throughput per lane, and the burn-up. No DOM. The UI reads.

import { t } from "./i18n.js";
import { zonedParts } from "./analytics.js";
import { addDays, explicitUrl, isoDay, parseDay, sanitizeColor } from "./model.js";
import { formatNumber } from "./num.js";

/** Used when `project.stages` is absent. Ids are what a link's `stage` names. */
export const DEFAULT_STAGES = [
  { id: "draft", get label() { return t("s.flow.draft"); }, color: "mute" },
  { id: "review", get label() { return t("s.flow.review"); }, color: "violet" },
  { id: "queue", get label() { return t("s.flow.queue"); }, color: "amber" },
  { id: "integrated", get label() { return t("s.flow.integrated"); }, color: "blue" },
  { id: "released", get label() { return t("s.flow.released"); }, color: "green" },
  { id: "closed", get label() { return t("s.flow.closed"); }, color: "red" },
];

/** Link `state` to the default stage id, when a link has no `stage`. */
export const STATE_TO_STAGE = { draft: "draft", open: "review", review: "review", queued: "queue", merged: "integrated", closed: "closed" };

export const UNSTAGED = { id: "", get label() { return t("s.flow.noStage"); }, color: "faint" };

const ID_RE = /^[A-Za-z0-9._-]{1,40}$/;

function cleanText(value, max = 80) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** `project.stages` when it has at least one usable entry, else the defaults. */
export function resolveStages(state) {
  const raw = state?.project?.stages;
  if (Array.isArray(raw)) {
    const seen = new Set();
    const out = [];
    for (const s of raw) {
      const id = typeof s?.id === "string" ? s.id.trim() : "";
      if (!ID_RE.test(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, label: cleanText(s.label) || id, color: sanitizeColor(s.color) || "mute" });
    }
    if (out.length) return out;
  }
  return DEFAULT_STAGES.map((s) => ({ ...s }));
}

/**
 * Stage id for a link or PR record: its own `stage` when the board declares
 * it, else a stage whose id equals its `state`, else the default mapping when
 * that id exists, else "" (no stage).
 */
export function stageOf(entry, stages) {
  const ids = new Set(stages.map((s) => s.id));
  const own = typeof entry?.stage === "string" ? entry.stage.trim() : "";
  if (own && ids.has(own)) return own;
  const state = typeof entry?.state === "string" ? entry.state : "";
  if (state && ids.has(state)) return state;
  const mapped = STATE_TO_STAGE[state];
  return mapped && ids.has(mapped) ? mapped : "";
}

export function stageInfo(stages, id) {
  return stages.find((s) => s.id === id) || UNSTAGED;
}

/** One key per pull request: its number, else its URL, else a unique key. */
export function prKey(entry, fallback) {
  if (Number.isInteger(entry?.number)) return `n${entry.number}`;
  const url = explicitUrl(entry?.url);
  return url ? `u${url}` : `x${fallback}`;
}

/** Pull request links of an item or lane, in order. */
export function prLinks(owner) {
  return (owner?.links || []).filter((link) => link && link.type === "pr");
}

/**
 * Funnel counts, one row per stage in order (zero rows kept), plus a "No stage"
 * row when some PR matches none. A PR listed twice (same number) counts once.
 */
export function funnelOf(entries, stages) {
  const counts = new Map(stages.map((s) => [s.id, 0]));
  let unstaged = 0;
  const seen = new Set();
  entries.forEach((entry, i) => {
    const key = prKey(entry, i);
    if (seen.has(key)) return;
    seen.add(key);
    const id = stageOf(entry, stages);
    if (id) counts.set(id, counts.get(id) + 1);
    else unstaged += 1;
  });
  const rows = stages.map((s) => ({ ...s, count: counts.get(s.id) }));
  if (unstaged) rows.push({ ...UNSTAGED, count: unstaged });
  return { rows, total: seen.size };
}

/** Keep PRs whose stage is in `selected` (a Set of stage ids, "" for none). Empty set keeps all. */
export function filterByStage(entries, stages, selected) {
  if (!selected || !selected.size) return entries;
  return entries.filter((entry) => selected.has(stageOf(entry, stages)));
}

// ---------- PR records from repoActivity, links, and lane links ----------

const LIFECYCLE = new Set(["pr", "pr_opened", "pr_merged", "pr_closed", "review"]);

function ms(iso) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function atOf(value) {
  return typeof value === "string" && ms(value) != null ? new Date(value).toISOString() : null;
}

function minutes(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function mergeRecord(rec, src) {
  for (const key of ["openedAt", "mergedAt", "closedAt", "queueEnteredAt"]) if (src[key]) rec[key] = src[key];
  if (src.ciMinutes != null) rec.ciMinutes = src.ciMinutes;
  if (src.lane) rec.lane = src.lane;
  if (src.stage) rec.stage = src.stage;
  if (src.state) rec.state = src.state;
  if (src.title) rec.title = src.title;
  if (src.url) rec.url = src.url;
  if (src.number != null) rec.number = src.number;
  if (src.reviews) rec.reviews += src.reviews;
}

function fromLink(link, lane) {
  const state = typeof link.state === "string" ? link.state : "";
  return {
    number: Number.isInteger(link.number) ? link.number : null,
    title: cleanText(link.title, 200),
    url: explicitUrl(link.url),
    lane: cleanText(link.lane || lane || "", 40),
    state,
    stage: typeof link.stage === "string" ? link.stage.trim() : "",
    openedAt: atOf(link.openedAt),
    // A merged link's `updated` stands in for the merge time when nothing better is published.
    mergedAt: atOf(link.mergedAt) || (state === "merged" ? atOf(link.updated) : null),
    closedAt: state === "closed" ? atOf(link.updated) : null,
    queueEnteredAt: atOf(link.queueEnteredAt),
    ciMinutes: minutes(link.ciMinutes),
    reviews: 0,
  };
}

function fromEvent(ev) {
  const at = atOf(ev.at);
  const base = {
    number: Number.isInteger(ev.number) ? ev.number : null,
    title: cleanText(ev.title, 200),
    url: explicitUrl(ev.url),
    lane: cleanText(ev.lane || ev.group || "", 40),
    state: "",
    stage: typeof ev.stage === "string" ? ev.stage.trim() : "",
    openedAt: atOf(ev.openedAt),
    mergedAt: atOf(ev.mergedAt),
    closedAt: null,
    queueEnteredAt: atOf(ev.queueEnteredAt),
    ciMinutes: minutes(ev.ciMinutes),
    reviews: 0,
    at,
  };
  if (ev.type === "pr_opened") {
    base.openedAt = base.openedAt || at;
    base.state = "open";
  } else if (ev.type === "pr_merged") {
    base.mergedAt = base.mergedAt || at;
    base.state = "merged";
  } else if (ev.type === "pr_closed") {
    base.closedAt = at;
    base.state = "closed";
  } else if (ev.type === "review") {
    base.reviews = 1;
    base.state = "review";
  } else if (ev.type === "pr") {
    // The older shape: `state` says what the PR was at `at`.
    const state = typeof ev.state === "string" ? ev.state : "";
    base.state = state;
    if (state === "merged") base.mergedAt = base.mergedAt || at;
    if (state === "closed") base.closedAt = at;
  }
  return base;
}

/**
 * One record per pull request. Sources, weakest first: links on lanes, links on
 * items, then `repoActivity` events (type pr, pr_opened, pr_merged, pr_closed,
 * review), sorted by `at`. A later source fills or overrides a field. The final
 * state is merged when `mergedAt` is set, closed when `closedAt` is set, else
 * the latest state seen.
 */
export function collectPrRecords(state) {
  const map = new Map();
  let n = 0;
  const put = (src) => {
    const key = prKey(src, n++);
    if (!map.has(key)) map.set(key, { key, number: null, title: "", url: null, lane: "", state: "", stage: "", openedAt: null, mergedAt: null, closedAt: null, queueEnteredAt: null, ciMinutes: null, reviews: 0 });
    mergeRecord(map.get(key), src);
  };
  for (const lane of state?.lanes || []) for (const link of prLinks(lane)) put(fromLink(link, lane.id));
  for (const item of state?.items || []) for (const link of prLinks(item)) put(fromLink(link, item.lane));
  const events = (state?.repoActivity || []).filter((ev) => ev && LIFECYCLE.has(ev.type) && atOf(ev.at)).map(fromEvent);
  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  for (const ev of events) put(ev);
  const out = [];
  for (const rec of map.values()) {
    if (rec.mergedAt) rec.state = "merged";
    else if (rec.closedAt && rec.state !== "merged") rec.state = "closed";
    else if (!rec.state) rec.state = "open";
    out.push(rec);
  }
  return out;
}

// ---------- statistics ----------

/** Median of a list (mean of the two middle values for an even count). Null when empty. */
export function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Nearest-rank percentile, `p` in (0, 1]. Null when empty. */
export function percentile(values, p) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

function stats(values) {
  return { n: values.length, median: median(values), p90: percentile(values, 0.9) };
}

/** "45m", "6.5h", "3.2d". */
export function fmtHours(hours) {
  if (hours == null || !Number.isFinite(hours)) return t("flow.na");
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
  if (hours < 48) return `${formatNumber(Math.round(hours * 10) / 10)}h`;
  return `${formatNumber(Math.round((hours / 24) * 10) / 10)}d`;
}

export function fmtMinutes(min) {
  if (min == null || !Number.isFinite(min)) return t("flow.na");
  if (min < 90) return `${formatNumber(Math.round(min * 10) / 10)}m`;
  return `${formatNumber(Math.round((min / 60) * 10) / 10)}h`;
}

const HOUR = 3600000;

/**
 * Everything Analytics shows about flow, for the days `start`..`end`
 * (YYYY-MM-DD in `tz`). `lane` narrows to one lane id. Every section carries
 * `missing`: the field names that would fill it, or "" when it has data.
 */
export function computeFlow(state, { start, end, tz, lane = null, live = null, sprint = null } = {}) {
  const zone = tz || state?.project?.timezone || "UTC";
  const stages = resolveStages(state);
  let records = collectPrRecords(state);
  if (lane) records = records.filter((r) => r.lane === lane);
  const dayOf = (iso) => (iso ? zonedParts(iso, zone)?.day || null : null);
  const inWindow = (day) => Boolean(day) && day >= start && day <= end;

  // merged per day, with a trailing 7-day average over all history.
  const mergedAll = new Map();
  for (const r of records) {
    const day = dayOf(r.mergedAt);
    if (day) mergedAll.set(day, (mergedAll.get(day) || 0) + 1);
  }
  const days = [];
  for (let d = parseDay(start); isoDay(d) <= end; d = addDays(d, 1)) days.push(isoDay(d));
  const perDay = days.map((day) => {
    let sum = 0;
    for (let i = 0; i < 7; i += 1) sum += mergedAll.get(isoDay(addDays(parseDay(day), -i))) || 0;
    return { day, merged: mergedAll.get(day) || 0, avg7: Math.round((sum / 7) * 100) / 100 };
  });
  const mergedInWindow = records.filter((r) => inWindow(dayOf(r.mergedAt)));
  const merged = {
    days: perDay,
    total: mergedInWindow.length,
    missing: mergedAll.size ? "" : t("s.flow.aMergeTimeMergedatOn"),
  };

  // cycle, queue, CI. Only merged PRs in the window with both ends present.
  const cycleHours = [];
  const queueHours = [];
  const ci = [];
  for (const r of mergedInWindow) {
    const end_ = ms(r.mergedAt);
    const open = ms(r.openedAt);
    if (open != null && end_ >= open) cycleHours.push((end_ - open) / HOUR);
    const q = ms(r.queueEnteredAt);
    if (q != null && end_ >= q) queueHours.push((end_ - q) / HOUR);
    if (r.ciMinutes != null) ci.push(r.ciMinutes);
  }
  const cycle = { ...stats(cycleHours), missing: cycleHours.length ? "" : t("s.flow.openedatAndMergedatOnThe") };
  const queue = { ...stats(queueHours), missing: queueHours.length ? "" : t("s.flow.queueenteredatAndMergedatOnThe") };
  const ciStats = { ...stats(ci), total: ci.reduce((a, b) => a + b, 0), missing: ci.length ? "" : t("s.flow.ciminutesOnMergedPullRequests") };

  // throughput per lane: merged in the window, plus the lane's median cycle time.
  const byLane = new Map();
  for (const r of mergedInWindow) {
    const row = byLane.get(r.lane) || { lane: r.lane, merged: 0, cycle: [] };
    row.merged += 1;
    const open = ms(r.openedAt);
    if (open != null && ms(r.mergedAt) >= open) row.cycle.push((ms(r.mergedAt) - open) / HOUR);
    byLane.set(r.lane, row);
  }
  const lanes = [...byLane.values()]
    .map((row) => ({ lane: row.lane, merged: row.merged, cycleMedian: median(row.cycle) }))
    .sort((a, b) => b.merged - a.merged || a.lane.localeCompare(b.lane));
  const throughput = { lanes, missing: lanes.length ? "" : t("s.flow.aMergeTimeAndA") };

  const funnel = { ...funnelOf(records, stages), missing: records.length ? "" : t("s.flow.pullRequestLinksWithStage") };

  return { stages, records, merged, cycle, queue, ci: ciStats, throughput, funnel, burnup: burnup(state, { start, end, live, sprint }) };
}

/**
 * Burn-up from `snapshots` ([{date, counts: {status: n}, total?}]): total scope
 * and done per snapshot day, for dates inside `start`..`end`. Newest snapshot
 * wins when a date repeats.
 */
export function burnup(state, { start, end, live = null, sprint = null } = {}) {
  const all = Array.isArray(state?.snapshots) ? state.snapshots : [];
  // A snapshot that names its sprint counts that sprint only. Older ones do not say what they count
  // (usually every sprint), so they are used only when the sprint has none of its own.
  const own = sprint ? all.filter((snap) => snap?.sprint === sprint) : [];
  const scoped = own.length > 0;
  const raw = scoped ? own : sprint ? all.filter((snap) => !snap?.sprint) : all;
  const byDate = new Map();
  for (const snap of raw) {
    const date = typeof snap?.date === "string" ? snap.date.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (start && date < start) continue;
    if (end && date > end) continue;
    const counts = snap.counts && typeof snap.counts === "object" ? snap.counts : null;
    if (!counts) continue;
    // The same scope as sprintProgress: cancelled items are neither done nor part of the total.
    let sum = 0;
    // Cancelled items are out of scope, as in sprintProgress().
    for (const [k, v] of Object.entries(counts)) if (k !== "cancelled" && Number.isFinite(v) && v >= 0) sum += v;
    const cancelled = Number.isFinite(counts.cancelled) && counts.cancelled >= 0 ? counts.cancelled : 0;
    // A stored total that adds up to every status, cancelled included, drops the cancelled ones too.
    const total = Number.isFinite(snap.total) && snap.total >= 0 && snap.total !== sum + cancelled ? snap.total : sum;
    const done = Number.isFinite(counts.done) && counts.done >= 0 ? counts.done : 0;
    const at = typeof snap.at === "string" && !Number.isNaN(Date.parse(snap.at)) ? snap.at : null;
    const n = (status) => (Number.isFinite(counts[status]) && counts[status] >= 0 ? counts[status] : 0);
    const byState = { done, review: n("in_review"), progress: n("in_progress"), blocked: n("blocked"), todo: n("todo") };
    byDate.set(date, at ? { date, total, done, at, byState } : { date, total, done, byState });
  }
  // Today is counted live, with sprintProgress, like every headline on the page: a snapshot taken
  // earlier today (or counting a different set) must not contradict it. Past days stay as recorded.
  if (raw.length && live && /^\d{4}-\d{2}-\d{2}$/.test(live.date || "") && (!start || live.date >= start) && (!end || live.date <= end)) {
    byDate.set(live.date, { date: live.date, total: live.total, done: live.done, live: true, byState: live.byState || byDate.get(live.date)?.byState });
  }
  const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  // `t`: position between the first and last snapshot by elapsed days (0..1), so gaps look like gaps.
  const span = points.length > 1 ? parseDay(points[points.length - 1].date) - parseDay(points[0].date) : 0;
  for (const p of points) p.t = span > 0 ? (parseDay(p.date) - parseDay(points[0].date)) / span : 0.5;
  let missing = "";
  if (!raw.length) missing = t("s.flow.snapshotsOneEntryPerDay");
  else if (!points.length) missing = t("s.flow.snapshotsDatedInsideThisSprint");
  return { points, max: Math.max(1, ...points.map((p) => p.total)), missing, scoped };
}
