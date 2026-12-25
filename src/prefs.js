// Browser-only flags. The board JSON is never written.
// A thrown storage (private mode, some canvases) falls back to this session.

import { sanitizeColor } from "./model.js";
import { normalizeChartPrefs } from "./chartaxis.js";
import { parseLaneSort } from "./lanesort.js";

const ONBOARD_KEY = "decision-board:onboarded";
const SOUND_KEY = "decision-board:sound";
const MERMAID_KEY = "decision-board:mermaid";
const CHECK_KEY = "decision-board:checklist";
const PING_KEY = "decision-board:pings";
const COLOR_KEY = "decision-board:project-colors";
const ROADMAP_GROUP_KEY = "decision-board:roadmap-group";
const ROADMAP_SCOPE_KEY = "decision-board:roadmap-scope";
const SECTIONS_KEY = "decision-board:collapsed-sections";
const CHART_KEY = "decision-board:delivery-chart";
const VIEWS_KEY = "decision-board:project-views";
const DENSITY_KEY = "decision-board:density";
export const LAST_PROJECT_KEY = "decision-board:last-project";

const memory = { onboarded: false, sound: false, mermaid: null, check: { dismissed: false, inbox: false, sent: false }, lastProject: null, lastSet: false, pings: null, colors: null, roadmapGroup: null, roadmapScope: null, sections: null, chart: null, views: null, density: null };

function readRaw(key) {
  try {
    return { ok: true, value: localStorage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

function writeRaw(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// The tour flag also lives in a cookie: some hosts (sandboxed frames, strict
// privacy modes) drop localStorage between visits but keep cookies, and the
// reverse. Either one is enough to skip the tour.
const ONBOARD_COOKIE = "decision-board-onboarded";
const ONBOARD_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function readCookie(name) {
  try {
    const all = typeof document === "undefined" ? "" : String(document.cookie || "");
    return all.split(/;\s*/u).some((part) => part === `${name}=1`);
  } catch {
    return false;
  }
}

function writeCookie(name, on) {
  try {
    if (typeof document === "undefined") return false;
    document.cookie = on
      ? `${name}=1; Max-Age=${ONBOARD_COOKIE_MAX_AGE}; Path=/; SameSite=Lax`
      : `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    return true;
  } catch {
    return false;
  }
}

export function isOnboarded() {
  if (memory.onboarded) return true;
  const raw = readRaw(ONBOARD_KEY);
  if (raw.ok && raw.value === "1") return true;
  return readCookie(ONBOARD_COOKIE);
}

export function setOnboarded() {
  memory.onboarded = true;
  writeRaw(ONBOARD_KEY, "1");
  writeCookie(ONBOARD_COOKIE, true);
}

export function clearOnboarded() {
  memory.onboarded = false;
  writeRaw(ONBOARD_KEY, null);
  writeCookie(ONBOARD_COOKIE, false);
}

export function readLastProject() {
  if (memory.lastSet) return memory.lastProject;
  const raw = readRaw(LAST_PROJECT_KEY);
  if (!raw.ok) return memory.lastProject;
  if (raw.value && /^[A-Za-z0-9._-]+$/.test(raw.value)) return raw.value;
  return null;
}

export function writeLastProject(id) {
  if (!/^[A-Za-z0-9._-]+$/.test(id || "")) return;
  memory.lastProject = id;
  memory.lastSet = true;
  writeRaw(LAST_PROJECT_KEY, id);
}

export function soundEnabled() {
  const raw = readRaw(SOUND_KEY);
  if (!raw.ok) return memory.sound;
  return raw.value === "on";
}

export function setSoundEnabled(on) {
  memory.sound = Boolean(on);
  writeRaw(SOUND_KEY, on ? "on" : "off");
}

function pingSeconds(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 60;
  return Math.min(300, Math.max(15, Math.round(n)));
}

/** Opt-in board polling. Off until the operator turns it on. The board JSON is not written. */
export function readPings() {
  const raw = readRaw(PING_KEY);
  if (!raw.ok) return memory.pings ? { ...memory.pings } : { on: false, seconds: 60 };
  if (!raw.value) return { on: false, seconds: 60 };
  try {
    const parsed = JSON.parse(raw.value);
    return { on: parsed.on === true, seconds: pingSeconds(parsed.seconds) };
  } catch {
    return { on: false, seconds: 60 };
  }
}

export function writePings(patch) {
  const next = { ...readPings(), ...patch };
  next.on = next.on === true;
  next.seconds = pingSeconds(next.seconds);
  memory.pings = next;
  writeRaw(PING_KEY, JSON.stringify(next));
  return next;
}

/** `"on"`, `"off"`, or null when this browser has not chosen. */
export function mermaidChoice() {
  const raw = readRaw(MERMAID_KEY);
  if (!raw.ok) return memory.mermaid;
  if (raw.value === "on" || raw.value === "off") return raw.value;
  return null;
}

export function setMermaidChoice(on) {
  memory.mermaid = on ? "on" : "off";
  writeRaw(MERMAID_KEY, memory.mermaid);
}

function checkMemory() {
  return { ...memory.check };
}

export function readChecklist() {
  const raw = readRaw(CHECK_KEY);
  if (!raw.ok) return checkMemory();
  if (!raw.value) return { dismissed: false, inbox: false, sent: false };
  try {
    const parsed = JSON.parse(raw.value);
    return {
      dismissed: parsed.dismissed === true,
      inbox: parsed.inbox === true,
      sent: parsed.sent === true,
    };
  } catch {
    return { dismissed: false, inbox: false, sent: false };
  }
}

export function writeChecklist(patch) {
  const next = { ...readChecklist(), ...patch };
  memory.check = next;
  writeRaw(CHECK_KEY, JSON.stringify(next));
  return next;
}

export function noteChecklist(key) {
  const cur = readChecklist();
  if (cur[key]) return cur;
  return writeChecklist({ [key]: true });
}

/** Needs-you count in the tab title. Zero stays unbadged. */
function colorMap(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw)) {
    if (!/^[A-Za-z0-9._-]+$/.test(id)) continue;
    const color = sanitizeColor(value);
    if (color) out[id] = color;
  }
  return out;
}

const ROADMAP_GROUPS = new Set(["lane", "agent", "none"]);

/** Lane, agent, or none. Local only. Not part of the answers export. */
export function readRoadmapGroup() {
  const raw = readRaw(ROADMAP_GROUP_KEY);
  if (!raw.ok) return memory.roadmapGroup || "lane";
  if (ROADMAP_GROUPS.has(raw.value)) return raw.value;
  return memory.roadmapGroup || "lane";
}

export function writeRoadmapGroup(value) {
  const next = ROADMAP_GROUPS.has(value) ? value : "lane";
  memory.roadmapGroup = next;
  writeRaw(ROADMAP_GROUP_KEY, next);
  return next;
}

const ROADMAP_SCOPES = new Set(["sprint", "all"]);

/** "sprint" (the sprint in view, dated items) or "all" (every item on the board). Local only. */
export function readRoadmapScope() {
  const raw = readRaw(ROADMAP_SCOPE_KEY);
  if (!raw.ok) return memory.roadmapScope || "sprint";
  if (ROADMAP_SCOPES.has(raw.value)) return raw.value;
  return memory.roadmapScope || "sprint";
}

export function writeRoadmapScope(value) {
  const next = ROADMAP_SCOPES.has(value) ? value : "sprint";
  memory.roadmapScope = next;
  writeRaw(ROADMAP_SCOPE_KEY, next);
  return next;
}

/** Delivery chart settings: range, series shown, hour average, table. Local only. */
export function readChartPrefs() {
  const raw = readRaw(CHART_KEY);
  if (raw.ok && raw.value) {
    try {
      return normalizeChartPrefs(JSON.parse(raw.value));
    } catch {
      // A broken value falls through to the defaults.
    }
  }
  return normalizeChartPrefs(memory.chart);
}

export function writeChartPrefs(value) {
  const next = normalizeChartPrefs(value);
  memory.chart = next;
  writeRaw(CHART_KEY, JSON.stringify(next));
  return next;
}

const SECTION_ID = /^[A-Za-z0-9._-]{1,128}$/;

function sectionMap(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [projectId, keys] of Object.entries(raw)) {
    if (!SECTION_ID.test(projectId)) continue;
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) continue;
    const collapsed = {};
    for (const [key, value] of Object.entries(keys)) {
      if (value === true && SECTION_ID.test(key)) collapsed[key] = true;
    }
    if (Object.keys(collapsed).length) out[projectId] = collapsed;
  }
  return out;
}

function cloneSections(map) {
  const out = {};
  for (const [id, keys] of Object.entries(map || {})) out[id] = { ...keys };
  return out;
}

/** Collapsed inbox sections, per project. Local only. The board JSON is not written. */
export function readCollapsedSections() {
  const raw = readRaw(SECTIONS_KEY);
  if (!raw.ok) return cloneSections(memory.sections);
  if (!raw.value) return {};
  try {
    return sectionMap(JSON.parse(raw.value));
  } catch {
    return {};
  }
}

export function isSectionCollapsed(projectId, sectionKey) {
  if (!SECTION_ID.test(projectId || "") || !SECTION_ID.test(sectionKey || "")) return false;
  return readCollapsedSections()[projectId]?.[sectionKey] === true;
}

function storeSections(next) {
  memory.sections = cloneSections(next);
  writeRaw(SECTIONS_KEY, Object.keys(next).length ? JSON.stringify(next) : null);
  return cloneSections(next);
}

export function writeSectionCollapsed(projectId, sectionKey, collapsed) {
  if (!SECTION_ID.test(projectId || "") || !SECTION_ID.test(sectionKey || "")) return readCollapsedSections();
  const next = readCollapsedSections();
  const bucket = { ...(next[projectId] || {}) };
  if (collapsed) bucket[sectionKey] = true;
  else delete bucket[sectionKey];
  if (Object.keys(bucket).length) next[projectId] = bucket;
  else delete next[projectId];
  return storeSections(next);
}

/** Set the same collapsed state on every named section of one project. */
export function writeSectionsCollapsed(projectId, sectionKeys, collapsed) {
  if (!SECTION_ID.test(projectId || "")) return readCollapsedSections();
  const next = readCollapsedSections();
  const bucket = { ...(next[projectId] || {}) };
  for (const sectionKey of sectionKeys || []) {
    if (!SECTION_ID.test(sectionKey || "")) continue;
    if (collapsed) bucket[sectionKey] = true;
    else delete bucket[sectionKey];
  }
  if (Object.keys(bucket).length) next[projectId] = bucket;
  else delete next[projectId];
  return storeSections(next);
}

const VIEW_FIELDS = ["sprint", "lane", "agent", "rigor"];
// eslint-disable-next-line no-control-regex
const ROUTE_VALUE = /^[^\u0000-\u001f\u007f]{1,128}$/;

function viewMap(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, view] of Object.entries(raw)) {
    if (!SECTION_ID.test(id) || !view || typeof view !== "object" || Array.isArray(view)) continue;
    const clean = {};
    // Any value the address accepts (sprint ids with spaces, rigor labels like "A+B"); the route re-checks it on use.
    for (const field of VIEW_FIELDS) if (typeof view[field] === "string" && ROUTE_VALUE.test(view[field])) clean[field] = view[field];
    if (Object.keys(clean).length) out[id] = clean;
  }
  return out;
}

/** Per project: the sprint in view and the lane, agent and rigor filters. Local only. */
export function readProjectViews() {
  const raw = readRaw(VIEWS_KEY);
  if (raw.ok && raw.value) {
    try {
      return viewMap(JSON.parse(raw.value));
    } catch {
      return {};
    }
  }
  return viewMap(memory.views);
}

/** Null fields are forgotten. Returns true when something changed. */
export function writeProjectView(projectId, view) {
  if (!SECTION_ID.test(projectId || "")) return false;
  const all = readProjectViews();
  const next = viewMap({ [projectId]: view || {} })[projectId];
  if (JSON.stringify(all[projectId] || null) === JSON.stringify(next || null)) return false;
  if (next) all[projectId] = next;
  else delete all[projectId];
  memory.views = all;
  writeRaw(VIEWS_KEY, Object.keys(all).length ? JSON.stringify(all) : null);
  return true;
}

/** Per-project color overrides. Local only. Not part of the answers export. */
export function readProjectColors() {
  if (memory.colors) return { ...memory.colors };
  const raw = readRaw(COLOR_KEY);
  if (!raw.ok) return memory.colors ? { ...memory.colors } : {};
  if (!raw.value) return {};
  try {
    return colorMap(JSON.parse(raw.value));
  } catch {
    return {};
  }
}

/** Empty color clears the override and the board color shows again. */
export function writeProjectColor(id, color) {
  if (!/^[A-Za-z0-9._-]+$/.test(id || "")) return readProjectColors();
  const next = readProjectColors();
  const clean = sanitizeColor(color);
  if (clean) next[id] = clean;
  else delete next[id];
  memory.colors = next;
  writeRaw(COLOR_KEY, JSON.stringify(next));
  return { ...next };
}

export function formatTitle(count, viewTitle, projectName) {
  const badge = count > 0 ? `(${count}) ` : "";
  return `${badge}${viewTitle} · ${projectName}`;
}

/**
 * Overview checklist. Confirmations and notes count only from this browser's
 * overlay (`human` activity), not from history in the board file.
 */
export function checklistItems(state, flags) {
  const human = (state?.activity || []).filter((entry) => entry?.human);
  const decided = human.some((entry) => {
    const text = entry.text || "";
    return text.startsWith("confirmed ") || text.startsWith("decided:") || text.startsWith("said not yet") || text.startsWith("answered ");
  });
  const noted = human.some((entry) => entry.kind === "note");
  return [
    { id: "inbox", label: "Open Inbox", done: Boolean(flags.inbox), href: "#inbox" },
    { id: "decide", label: "Confirm or decide once", done: decided, href: "#inbox" },
    { id: "note", label: "Leave a note", done: noted, href: "#inbox" },
    { id: "send", label: "Send answers to the agent", done: Boolean(flags.sent) },
  ];
}

/** This browser's own choice of "compact" or "full", or null when it has not chosen (the board's project.density applies). */
export function readDensityPref() {
  const raw = readRaw(DENSITY_KEY);
  const value = raw.ok ? raw.value : memory.density;
  return value === "compact" || value === "full" ? value : null;
}

export function writeDensityPref(value) {
  const next = value === "compact" || value === "full" ? value : null;
  memory.density = next;
  writeRaw(DENSITY_KEY, next);
  return next;
}

const LANE_SORT_KEY = "decision-board:lane-sort";
let laneSort = null;

/** The lane table's sort ("left:desc"), shared by Overview and Analytics. Local only. */
export function readLaneSort() {
  const raw = readRaw(LANE_SORT_KEY);
  return parseLaneSort(raw.ok && raw.value ? raw.value : laneSort);
}

export function writeLaneSort(sort) {
  laneSort = `${sort.key}:${sort.dir}`;
  writeRaw(LANE_SORT_KEY, laneSort);
}
