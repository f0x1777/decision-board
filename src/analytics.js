// Pure counts for the Analytics view. No DOM. The UI only reads.

import { t, tc, lazyList } from "./i18n.js";
import { explicitUrl, parseDay } from "./model.js";

export const WEEKDAYS = lazyList(["s.analytics.mon", "s.analytics.tue", "s.analytics.wed", "s.analytics.thu", "s.analytics.fri", "s.analytics.sat", "s.analytics.sun"]);
export const WEEKDAYS_LONG = lazyList(["s.analytics.monday", "s.analytics.tuesday", "s.analytics.wednesday", "s.analytics.thursday", "s.analytics.friday", "s.analytics.saturday", "s.analytics.sunday"]);

const PR_STATES = new Set(["open", "draft", "review", "queued", "merged", "closed"]);

export const EMPTY_COPY = {
  get title() { return t("s.analytics.noPrOrCommitActivity"); },
  get body() { return t("s.analytics.agentsPublishRepoactivityInThe"); },
  example: `{
  "type": "commit",
  "group": "data",
  "at": "2026-12-05T18:20:00Z",
  "url": "https://git.example.org/org/repo/commit/abc1234"
}`,
};

const fmtCache = new Map();
function zonedFormat(tz) {
  const zone = tz || "UTC";
  if (!fmtCache.has(zone)) {
    fmtCache.set(
      zone,
      new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        weekday: "short",
        hourCycle: "h23",
      }),
    );
  }
  return fmtCache.get(zone);
}

const WEEK_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

/** Local calendar parts in the project timezone. Null when `at` is not a date. */
export function zonedParts(iso, tz) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = {};
  for (const p of zonedFormat(tz).formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = p.value;
  }
  const weekday = WEEK_INDEX[parts.weekday];
  if (weekday == null || !parts.year || !parts.month || !parts.day) return null;
  let hour = Number(parts.hour);
  if (!Number.isInteger(hour)) return null;
  if (hour === 24) hour = 0;
  if (hour < 0 || hour > 23) return null;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour, weekday };
}

function cleanText(value, max = 180) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * Overlay lines that are the human deciding: confirm, answer, or a recorded
 * decision. Notes, status edits, and the agent log are not included.
 */
export function isHumanDecision(entry) {
  if (!entry?.human || typeof entry.at !== "string") return false;
  const text = entry.text || "";
  return text.startsWith("confirmed ") || text.startsWith("decided:") || text.startsWith("said not yet") || text.startsWith("answered ");
}

function inWindow(parts, start, end) {
  return Boolean(parts) && parts.day >= start && parts.day <= end;
}

const LIFECYCLE_TYPES = new Set(["pr_opened", "pr_merged", "pr_closed", "review"]);

/**
 * Lifecycle events (`pr_opened`, `pr_merged`, `pr_closed`, `review`) fold into
 * one `pr` event per pull request number, so Analytics counts a PR once: merged
 * (at its merge time), else closed, else in review, else open. `pr` and
 * `commit` events pass through. An event with no number stays on its own.
 */
export function foldRepoEvents(list) {
  const out = [];
  const byNumber = new Map();
  for (const raw of list || []) {
    if (!raw || !LIFECYCLE_TYPES.has(raw.type)) {
      out.push(raw);
      continue;
    }
    if (!Number.isInteger(raw.number)) {
      out.push(foldOne([raw]));
      continue;
    }
    if (!byNumber.has(raw.number)) byNumber.set(raw.number, []);
    byNumber.get(raw.number).push(raw);
  }
  for (const group of byNumber.values()) out.push(foldOne(group));
  return out;
}

function foldOne(events) {
  const instant = (e) => {
    const t = Date.parse(e.at);
    return Number.isNaN(t) ? 0 : t;
  };
  const sorted = events.slice().sort((a, b) => instant(a) - instant(b));
  const last = sorted[sorted.length - 1];
  const merged = sorted.find((e) => e.type === "pr_merged");
  const closed = sorted.find((e) => e.type === "pr_closed");
  const reviewed = sorted.some((e) => e.type === "review");
  const first = (key) => sorted.map((e) => e[key]).filter((v) => v != null && v !== "").pop();
  const state = merged ? "merged" : closed ? "closed" : reviewed ? "review" : "open";
  const at = merged ? merged.mergedAt || merged.at : closed ? closed.at : last.at;
  return {
    type: "pr",
    group: first("lane") || first("group") || "",
    at,
    state,
    number: first("number"),
    title: first("title"),
    url: first("url"),
    item: first("item"),
  };
}

function fromRepo(raw, tz) {
  if (!raw || (raw.type !== "pr" && raw.type !== "commit")) return null;
  const parts = zonedParts(raw.at, tz);
  if (!parts) return null;
  const number = Number.isInteger(raw.number) ? raw.number : null;
  const sha = cleanText(raw.sha, 64);
  const title =
    cleanText(raw.title) ||
    (raw.type === "pr" && number != null ? `#${number}` : sha || (raw.type === "pr" ? t("s.analytics.pullRequest") : t("s.analytics.commit")));
  return {
    type: raw.type,
    group: cleanText(raw.lane || raw.group, 40),
    at: new Date(raw.at).toISOString(),
    ...parts,
    url: explicitUrl(raw.url),
    state: raw.type === "pr" && PR_STATES.has(raw.state) ? raw.state : "",
    number,
    sha,
    title,
    item: cleanText(raw.item, 40),
    source: "repo",
  };
}

/**
 * Events inside the sprint's calendar dates, bucketed in `tz`.
 * `repoActivity` wins over a linked pull request with the same number.
 * Linked pull requests count only when `updated` is set. Commits come only
 * from `repoActivity`. Human decisions come from overlay activity.
 */
export function collectActivity(state, { start, end, tz } = {}) {
  const zone = tz || state?.project?.timezone || "UTC";
  const events = [];
  const seenPr = new Set();

  for (const raw of foldRepoEvents(state?.repoActivity)) {
    const ev = fromRepo(raw, zone);
    if (!ev || !inWindow(ev, start, end)) continue;
    if (ev.type === "pr" && ev.number != null) seenPr.add(ev.number);
    events.push(ev);
  }

  for (const item of state?.items || []) {
    for (const link of item?.links || []) {
      if (!link || link.type !== "pr" || typeof link.updated !== "string") continue;
      if (link.number != null && seenPr.has(link.number)) continue;
      const parts = zonedParts(link.updated, zone);
      if (!inWindow(parts, start, end)) continue;
      if (link.number != null) seenPr.add(link.number);
      const number = Number.isInteger(link.number) ? link.number : null;
      events.push({
        type: "pr",
        group: cleanText(link.lane || item.lane || "", 40),
        at: new Date(link.updated).toISOString(),
        ...parts,
        url: explicitUrl(link.url),
        state: PR_STATES.has(link.state) ? link.state : "",
        number,
        sha: "",
        title: cleanText(link.title) || (number != null ? `#${number}` : t("s.analytics.pullRequest")),
        item: item.id || "",
        source: "link",
      });
    }
  }

  const items = new Map((state?.items || []).map((item) => [item.id, item]));
  for (const entry of state?.activity || []) {
    if (!isHumanDecision(entry)) continue;
    const parts = zonedParts(entry.at, zone);
    if (!inWindow(parts, start, end)) continue;
    const item = items.get(entry.item);
    events.push({
      type: "you",
      group: cleanText(item?.lane || "", 40),
      at: new Date(entry.at).toISOString(),
      ...parts,
      url: null,
      state: "",
      number: null,
      sha: "",
      title: cleanText(entry.text, 200),
      item: entry.item || "",
      source: "overlay",
    });
  }

  events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return events;
}

/** `type` is `both`, `pr`, `commit`, or `you`. `group` is a lane id, or null for all. */
export function filterEvents(events, { type = "both", group = null } = {}) {
  return events.filter((ev) => {
    if (group && ev.group !== group) return false;
    if (type === "both") return true;
    return ev.type === type;
  });
}

function emptyCell() {
  return { prs: 0, commits: 0, yours: 0, total: 0 };
}

function addEvent(bucket, ev) {
  if (ev.type === "pr") bucket.prs += 1;
  else if (ev.type === "commit") bucket.commits += 1;
  else bucket.yours += 1;
  bucket.total += 1;
}

/**
 * Linked pull requests on items in `sprintId` that have no usable `updated`
 * time. They cannot be placed on a day or hour, but they still count in the
 * sprint totals and the per-group bars. A number already seen in the dated
 * events (or earlier in this list) is skipped.
 */
export function collectUndated(state, sprintId, dated = []) {
  const seen = new Set(dated.filter((ev) => ev.type === "pr" && ev.number != null).map((ev) => ev.number));
  const out = [];
  for (const item of state?.items || []) {
    if (!item || item.sprint !== sprintId) continue;
    for (const link of item.links || []) {
      if (!link || link.type !== "pr") continue;
      if (typeof link.updated === "string" && zonedParts(link.updated, "UTC")) continue;
      const number = Number.isInteger(link.number) ? link.number : null;
      if (number != null) {
        if (seen.has(number)) continue;
        seen.add(number);
      }
      out.push({
        type: "pr",
        group: cleanText(link.lane || item.lane || "", 40),
        state: PR_STATES.has(link.state) ? link.state : "",
        number,
        title: cleanText(link.title) || (number != null ? `#${number}` : t("s.analytics.pullRequest")),
        url: explicitUrl(link.url),
        item: cleanText(item.id, 40),
        undated: true,
      });
    }
  }
  return out;
}

/**
 * Pull request totals by state for a sprint window, counted exactly as the
 * Analytics view counts them (`repoActivity` plus linked PRs, de-duplicated by
 * number), so the Overview card and Analytics always agree.
 */
export function prTotals(state, sprintId, { start, end, tz } = {}) {
  const dated = collectActivity(state, { start, end, tz });
  const all = [...dated, ...collectUndated(state, sprintId, dated)].filter((ev) => ev.type === "pr");
  const byState = { draft: 0, open: 0, review: 0, queued: 0, merged: 0, closed: 0 };
  for (const ev of all) if (ev.state in byState) byState[ev.state] += 1;
  return { byState, total: all.length };
}

/**
 * `undated` (from collectUndated) adds to the KPIs and groups only: it has no
 * day or hour, so the day bars, hour bars and heatmap ignore it.
 */
export function summarize(events, undated = []) {
  const kpis = { open: 0, merged: 0, review: 0, commits: 0, yours: 0 };
  const groups = new Map();
  const days = new Map();
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, emptyCell));

  for (const ev of events) {
    if (ev.type === "pr") {
      if (ev.state === "open") kpis.open += 1;
      else if (ev.state === "merged") kpis.merged += 1;
      else if (ev.state === "review") kpis.review += 1;
    } else if (ev.type === "commit") kpis.commits += 1;
    else if (ev.type === "you") kpis.yours += 1;

    const group = groups.get(ev.group) || { id: ev.group, open: 0, merged: 0, review: 0, other: 0, prs: 0, commits: 0, yours: 0, total: 0 };
    if (ev.type === "pr") {
      group.prs += 1;
      if (ev.state === "open") group.open += 1;
      else if (ev.state === "merged") group.merged += 1;
      else if (ev.state === "review") group.review += 1;
      else group.other += 1;
    } else if (ev.type === "commit") group.commits += 1;
    else group.yours += 1;
    group.total += 1;
    groups.set(ev.group, group);

    const day = days.get(ev.day) || { day: ev.day, weekday: ev.weekday, ...emptyCell() };
    addEvent(day, ev);
    days.set(ev.day, day);

    if (ev.weekday >= 0 && ev.weekday < 7 && ev.hour >= 0 && ev.hour < 24) addEvent(heat[ev.weekday][ev.hour], ev);
  }

  for (const ev of undated) {
    if (!ev || ev.type !== "pr") continue;
    if (ev.state === "open") kpis.open += 1;
    else if (ev.state === "merged") kpis.merged += 1;
    else if (ev.state === "review") kpis.review += 1;
    const group = groups.get(ev.group) || { id: ev.group, open: 0, merged: 0, review: 0, other: 0, prs: 0, commits: 0, yours: 0, total: 0 };
    group.prs += 1;
    if (ev.state === "open") group.open += 1;
    else if (ev.state === "merged") group.merged += 1;
    else if (ev.state === "review") group.review += 1;
    else group.other += 1;
    group.total += 1;
    groups.set(ev.group, group);
  }

  let hottest = null;
  const ranked = [];
  for (let weekday = 0; weekday < 7; weekday += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const cell = heat[weekday][hour];
      if (!cell.total) continue;
      const row = { weekday, hour, ...cell };
      ranked.push(row);
      const better =
        !hottest ||
        cell.total > hottest.total ||
        (cell.total === hottest.total && (weekday < hottest.weekday || (weekday === hottest.weekday && hour < hottest.hour)));
      if (better) hottest = row;
    }
  }
  ranked.sort((a, b) => b.total - a.total || a.weekday - b.weekday || a.hour - b.hour);

  const undatedCount = undated.filter((ev) => ev?.type === "pr").length;
  return { kpis, groups: [...groups.values()], days, heat, hottest, top: ranked.slice(0, 5), undated: undatedCount, caption: hottestCaption(hottest, undatedCount) };
}

export function hottestCaption(hot, undated = 0) {
  if (!hot?.total) {
    if (undated > 0) return t("an.undatedWithout", { list: tc("count.linkedPr", undated) });
    return t("s.analytics.noEventsInThisSprint");
  }
  const hour = String(hot.hour).padStart(2, "0");
  const noun = hot.total === 1 ? "event" : "events";
  return t("s.analytics.hottestHour00", { 0: WEEKDAYS[hot.weekday], 1: hour, 2: hot.total, 3: noun });
}

export function hoursFor(events, day) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, ...emptyCell() }));
  for (const ev of events) {
    if (ev.day !== day) continue;
    addEvent(hours[ev.hour], ev);
  }
  return hours;
}

/** Four steps. 0 is empty. The lightest non-zero step is still distinct. */
export function heatLevel(count, max) {
  if (!count || count <= 0) return 0;
  if (!max || max <= 1) return 4;
  const t = count / max;
  if (t <= 0.25) return 1;
  if (t <= 0.5) return 2;
  if (t <= 0.75) return 3;
  return 4;
}

export function slotLabel(weekday, hour, cell) {
  const name = WEEKDAYS_LONG[weekday] || t("s.analytics.day");
  const hh = String(hour).padStart(2, "0");
  const commits = cell?.commits || 0;
  const prs = cell?.prs || 0;
  const yours = cell?.yours || 0;
  const bits = [`${commits} commit${commits === 1 ? "" : "s"}`, `${prs} pull request${prs === 1 ? "" : "s"}`];
  if (yours) bits.push(`${yours} decision${yours === 1 ? "" : "s"}`);
  return `${name} ${hh}:00, ${bits.join(", ")}`;
}

/** Mon = 0 … Sun = 6 for a sprint calendar date. */
export function weekdayOf(day) {
  return (parseDay(day).getUTCDay() + 6) % 7;
}



/**
 * Part-to-whole slices from a Map of key → count: zeros dropped, largest first
 * (ties by key), at most six named slices. With more than six groups the
 * rest fold into one slice marked `other: true`, so the slices always add up to `total`.
 * `pct` is rounded for labels only.
 */
export function shareSlices(counts, max = 6) {
  const rows = [...counts].filter(([, n]) => Number.isFinite(n) && n > 0).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  const total = rows.reduce((n, [, c]) => n + c, 0);
  if (!total) return { total: 0, slices: [] };
  const named = rows.length > max ? rows.slice(0, max) : rows;
  const rest = rows.slice(named.length).reduce((n, [, c]) => n + c, 0);
  const slices = named.map(([key, count]) => ({ key, count, other: false }));
  if (rest) slices.push({ key: null, count: rest, other: true });
  for (const s of slices) s.pct = Math.round((s.count / total) * 100);
  return { total, slices };
}
