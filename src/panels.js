// Panels, goals and the generic item fields (rigor, deps, doneWhen).
//
// Pure. No DOM, no storage. Everything an agent writes here is plain text:
// the views turn it into text nodes, never markup. The cleaners keep what is
// valid, report the rest, and never throw.

import { t } from "./i18n.js";
import { HOME_VIEWS } from "./catalog.js";

const ID_RE = /^[A-Za-z0-9._-]+$/;

export const PANEL_KINDS = ["table", "list", "text", "cards"];
export const PLACEMENTS = ["home", "reference"];
export const GOAL_STATUSES = ["on_track", "at_risk", "behind", "achieved"];

export const GOAL_STATUS_LABEL = { get on_track() { return t("s.panels.onTrack"); }, get at_risk() { return t("s.panels.atRisk"); }, get behind() { return t("s.panels.behind"); }, get achieved() { return t("s.panels.achieved"); } };

const LIMITS = { panels: 40, columns: 12, rows: 200, items: 100, cards: 40, bullets: 20, goals: 60 };

function issue(issues, path, message) {
  issues.push({ path, message });
}

function str(value, max = 2000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cell(value) {
  if (typeof value === "string") return value.slice(0, 1000);
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? t("s.panels.yes") : t("s.panels.no");
  return null;
}

// ---------- panels ----------

function cleanTable(panel, path, issues) {
  if (!Array.isArray(panel.columns) || !panel.columns.length || !panel.columns.every((c) => typeof c === "string" && c.trim())) {
    issue(issues, `${path}/columns`, t("s.panels.aTableNeedsColumnsA"));
    return false;
  }
  panel.columns = panel.columns.slice(0, LIMITS.columns).map((c) => c.trim().slice(0, 80));
  if (!Array.isArray(panel.rows)) {
    issue(issues, `${path}/rows`, t("s.panels.aTableNeedsRowsA"));
    return false;
  }
  const rows = [];
  panel.rows.slice(0, LIMITS.rows).forEach((row, i) => {
    if (!Array.isArray(row)) {
      issue(issues, `${path}/rows/${i}`, t("s.panels.aRowMustBeA"));
      return;
    }
    rows.push(row.slice(0, panel.columns.length).map((v) => cell(v) ?? ""));
  });
  panel.rows = rows;
  return true;
}

function cleanList(panel, path, issues) {
  if (!Array.isArray(panel.items)) {
    issue(issues, `${path}/items`, t("s.panels.aListNeedsItemsA"));
    return false;
  }
  const items = [];
  panel.items.slice(0, LIMITS.items).forEach((entry, i) => {
    const text = typeof entry === "string" ? str(entry) : null;
    if (!text) issue(issues, `${path}/items/${i}`, t("s.panels.aListItemMustBe"));
    else items.push(text);
  });
  panel.items = items;
  return true;
}

function cleanText(panel, path, issues) {
  const text = str(panel.text, 20000);
  if (!text) {
    issue(issues, `${path}/text`, t("s.panels.aTextPanelNeedsText"));
    return false;
  }
  panel.text = text;
  return true;
}

function cleanCards(panel, path, issues) {
  if (!Array.isArray(panel.cards)) {
    issue(issues, `${path}/cards`, t("s.panels.aCardsPanelNeedsCards"));
    return false;
  }
  const cards = [];
  panel.cards.slice(0, LIMITS.cards).forEach((card, i) => {
    const title = card && typeof card === "object" ? str(card.title, 200) : "";
    if (!title) {
      issue(issues, `${path}/cards/${i}`, t("s.panels.aCardNeedsATitle"));
      return;
    }
    const out = { title };
    const subtitle = str(card.subtitle, 300);
    if (subtitle) out.subtitle = subtitle;
    if (Array.isArray(card.bullets)) {
      const bullets = card.bullets.filter((b) => typeof b === "string" && b.trim()).slice(0, LIMITS.bullets).map((b) => b.trim().slice(0, 500));
      if (bullets.length) out.bullets = bullets;
    }
    cards.push(out);
  });
  panel.cards = cards;
  return true;
}

const PANEL_CLEANERS = { table: cleanTable, list: cleanList, text: cleanText, cards: cleanCards };

/** Validates board.panels in place. Invalid panels are dropped and reported. */
export function cleanPanels(board, issues) {
  if (!board || board.panels == null) return;
  if (!Array.isArray(board.panels)) {
    issue(issues, "/panels", "panels must be a list.");
    delete board.panels;
    return;
  }
  const seen = new Set();
  const kept = [];
  board.panels.slice(0, LIMITS.panels).forEach((panel, i) => {
    const path = `/panels/${i}`;
    if (!panel || typeof panel !== "object" || Array.isArray(panel)) {
      issue(issues, path, t("s.panels.aPanelMustBeAn"));
      return;
    }
    const id = str(panel.id, 80);
    if (!id || !ID_RE.test(id)) {
      issue(issues, `${path}/id`, id ? t("s.panels.panelIdUsesCharactersA", { 0: id }) : t("s.panels.panelIdIsMissing"));
      return;
    }
    if (seen.has(id)) {
      issue(issues, `${path}/id`, t("s.panels.duplicatePanelId", { 0: id }));
      return;
    }
    const title = str(panel.title, 200);
    if (!title) {
      issue(issues, `${path}/title`, t("s.panels.panelTitleIsMissing"));
      return;
    }
    if (!PANEL_KINDS.includes(panel.kind)) {
      issue(issues, `${path}/kind`, t("s.panels.unknownPanelKindUseTable", { 0: panel.kind }));
      return;
    }
    panel.id = id;
    panel.title = title;
    if (panel.placement == null || panel.placement === "") panel.placement = "reference";
    else if (!PLACEMENTS.includes(panel.placement)) {
      issue(issues, `${path}/placement`, "placement must be home or reference.");
      panel.placement = "reference";
    }
    if (panel.description != null) {
      const d = str(panel.description, 400);
      if (d) panel.description = d;
      else delete panel.description;
    }
    if (panel.updatedAt != null && panel.updatedAt !== "") {
      if (!validStamp(panel.updatedAt)) {
        issue(issues, `${path}/updatedAt`, t("s.panels.updatedatMustBeADay"));
        delete panel.updatedAt;
      }
    } else delete panel.updatedAt;
    if (!PANEL_CLEANERS[panel.kind](panel, path, issues)) return;
    seen.add(id);
    kept.push(panel);
  });
  board.panels = kept;
}

export function panelsFor(state, placement) {
  const all = Array.isArray(state?.panels) ? state.panels : [];
  return placement ? all.filter((p) => p.placement === placement) : all;
}

// ---------- text: plain paragraphs, "- " bullets, **bold**, `code` ----------

/** Inline pieces of one line. Never HTML: callers build nodes from these. */
export function inlineParts(text) {
  const out = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let m;
  const s = String(text ?? "");
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ type: "text", text: s.slice(last, m.index) });
    out.push(m[1] != null ? { type: "bold", text: m[1] } : { type: "code", text: m[2] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ type: "text", text: s.slice(last) });
  return out;
}

/** Blank-line separated blocks: a paragraph, or a bullet list when every line starts with "- " or "* ". */
export function textBlocks(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n(?:[ \t]*\n)*/)
    .map((block) => block.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length)
    .map((lines) => (lines.every((l) => /^[-*]\s+/.test(l)) ? { type: "ul", items: lines.map((l) => l.replace(/^[-*]\s+/, "")) } : { type: "p", text: lines.join(" ") }));
}

// ---------- goals ----------

const GOAL_VALUES = ["baseline", "target", "milestone", "final", "current"];

function goalValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 200);
  return null;
}

export function validStamp(value) {
  if (typeof value !== "string") return false;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (day) {
    const d = new Date(Date.UTC(+day[1], +day[2] - 1, +day[3]));
    return d.getUTCFullYear() === +day[1] && d.getUTCMonth() === +day[2] - 1 && d.getUTCDate() === +day[3];
  }
  return !Number.isNaN(Date.parse(value));
}

/** Validates board.goals in place. */
export function cleanGoals(board, issues) {
  if (!board || board.goals == null) return;
  if (!Array.isArray(board.goals)) {
    issue(issues, "/goals", "goals must be a list.");
    delete board.goals;
    return;
  }
  const seen = new Set();
  const kept = [];
  board.goals.slice(0, LIMITS.goals).forEach((goal, i) => {
    const path = `/goals/${i}`;
    if (!goal || typeof goal !== "object" || Array.isArray(goal)) {
      issue(issues, path, t("s.panels.aGoalMustBeAn"));
      return;
    }
    const id = str(goal.id, 80);
    if (!id || !ID_RE.test(id)) {
      issue(issues, `${path}/id`, id ? t("s.panels.goalIdUsesCharactersA", { 0: id }) : t("s.panels.goalIdIsMissing"));
      return;
    }
    if (seen.has(id)) {
      issue(issues, `${path}/id`, t("s.panels.duplicateGoalId", { 0: id }));
      return;
    }
    const label = str(goal.label, 200);
    if (!label) {
      issue(issues, `${path}/label`, t("s.panels.goalLabelIsMissing"));
      return;
    }
    goal.id = id;
    goal.label = label;
    for (const key of GOAL_VALUES) {
      if (goal[key] == null || goal[key] === "") {
        delete goal[key];
        continue;
      }
      const v = goalValue(goal[key]);
      if (v == null) {
        issue(issues, `${path}/${key}`, `${key} must be a number or a short string.`);
        delete goal[key];
      } else goal[key] = v;
    }
    for (const key of ["unit", "note", "milestoneLabel"]) {
      if (goal[key] == null) continue;
      const v = str(goal[key], key === "note" ? 500 : 40);
      if (v) goal[key] = v;
      else delete goal[key];
    }
    if (goal.lane != null) {
      const lane = str(goal.lane, 80);
      if (lane) goal.lane = lane;
      else delete goal.lane;
    }
    if (goal.previous != null) {
      const prev = goal.previous;
      const value = prev && typeof prev === "object" && !Array.isArray(prev) ? goalValue(prev.value) : null;
      if (value == null) {
        issue(issues, `${path}/previous`, "previous must be an object with a value (a number or a short string) and an optional at.");
        delete goal.previous;
      } else goal.previous = validStamp(prev.at) ? { value, at: prev.at } : { value };
    }
    if (goal.updatedAt != null && goal.updatedAt !== "" && !validStamp(goal.updatedAt)) {
      issue(issues, `${path}/updatedAt`, t("s.panels.updatedatMustBeADay"));
      delete goal.updatedAt;
    } else if (goal.updatedAt === "") delete goal.updatedAt;
    if (goal.status != null && goal.status !== "" && !GOAL_STATUSES.includes(goal.status)) {
      issue(issues, `${path}/status`, "status must be on_track, at_risk, behind or achieved.");
      delete goal.status;
    } else if (goal.status === "") delete goal.status;
    seen.add(id);
    kept.push(goal);
  });
  board.goals = kept;
}

export function goalTarget(goal) {
  return goal.final ?? goal.target ?? goal.milestone ?? null;
}

/** "42 %" or "1200 items"; a string value is shown as written. */
export function goalValueText(value, unit) {
  if (value == null) return "—";
  if (typeof value !== "number") return String(value);
  const shown = String(value);
  if (!unit) return shown;
  return unit === "%" ? `${shown}%` : `${shown} ${unit}`;
}

/** The target column: "milestone → final", or the single target. */
export function goalTargetText(goal) {
  const unit = goal.unit;
  if (goal.milestone != null && goal.final != null) return `${goalValueText(goal.milestone, unit)} → ${goalValueText(goal.final, unit)}`;
  return goalValueText(goalTarget(goal), unit);
}

/**
 * Progress from baseline to the final target, 0 to 100, when all three are
 * numbers. Works for targets below the baseline (a cost to cut). Null otherwise.
 */
export function goalProgress(goal) {
  const base = goal.baseline;
  const cur = goal.current;
  const target = goalTarget(goal);
  if (![base, cur, target].every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  if (target === base) return null;
  const clamp = (n) => Math.max(0, Math.min(100, n));
  const pct = clamp(((cur - base) / (target - base)) * 100);
  const mark = typeof goal.milestone === "number" && goal.final != null ? clamp(((goal.milestone - base) / (target - base)) * 100) : null;
  return { pct: Math.round(pct), mark: mark == null ? null : Math.round(mark) };
}

/**
 * Change since the previous measurement, when both are numbers. `better` is
 * true when the change moves toward the target (down for a target below the
 * baseline). Null without a previous number.
 */
export function goalTrend(goal) {
  const cur = goal?.current;
  const prev = goal?.previous?.value;
  if (typeof cur !== "number" || typeof prev !== "number") return null;
  const delta = Math.round((cur - prev) * 1000) / 1000;
  const target = goalTarget(goal);
  const at = goal.previous.at || null;
  // With no distance between baseline and target there is no better direction.
  if (typeof target === "number" && typeof goal.baseline === "number" && target === goal.baseline) return { delta, at, better: null };
  const down = typeof target === "number" && typeof goal.baseline === "number" && target < goal.baseline;
  return { delta, at, better: down ? delta < 0 : delta > 0 };
}

// ---------- item fields ----------

/** rigor (alias tier), rigorNote, deps, doneWhen. Invalid values are dropped and reported. */
export function cleanItemExtras(item, path, issues) {
  if (item.rigor == null && item.tier != null) item.rigor = item.tier;
  delete item.tier;
  if (item.rigor != null && item.rigor !== "") {
    const label = typeof item.rigor === "string" || typeof item.rigor === "number" ? String(item.rigor).trim() : "";
    if (!label || label.length > 40) {
      issue(issues, `${path}/rigor`, "rigor must be a short label (up to 40 characters).");
      delete item.rigor;
    } else item.rigor = label;
  } else delete item.rigor;
  if (item.rigorNote != null) {
    const note = str(item.rigorNote, 500);
    if (note && item.rigor) item.rigorNote = note;
    else delete item.rigorNote;
  }
  if (item.doneWhen != null) {
    const text = str(item.doneWhen, 1000);
    if (text) item.doneWhen = text;
    else delete item.doneWhen;
  }
  if (item.deps != null) {
    const ok = Array.isArray(item.deps) && item.deps.every((d) => typeof d === "string" && ID_RE.test(d.trim()));
    if (!ok) {
      issue(issues, `${path}/deps`, "deps must be a list of item ids.");
      delete item.deps;
    } else {
      const own = typeof item.id === "string" ? item.id : null;
      item.deps = [...new Set(item.deps.map((d) => d.trim()))].filter((d) => d !== own);
      if (!item.deps.length) delete item.deps;
    }
  }
}

/** Distinct rigor labels in first-seen order. */
export function rigorValues(items) {
  const seen = [];
  for (const it of items || []) if (it.rigor && !seen.includes(it.rigor)) seen.push(it.rigor);
  return seen.sort((a, b) => a.localeCompare(b));
}

// ---------- home ----------

/** project.home: a view id. Otherwise the Overview when the board has content, else the Inbox. */
export function homeViewFor(state) {
  if (!state || typeof state !== "object") return "inbox";
  const named = state.project?.home;
  if (HOME_VIEWS.includes(named)) {
    const models = (state.roster || []).length || (state.routing || []).length || (state.providers || []).length;
    if (named === "reference" && models) return "models";
    if (named === "reference" && !(state.panels || []).length) return defaultHome(state);
    if (named === "goals" && !(state.goals || []).length) return defaultHome(state);
    if ((named === "stack" || named === "models") && !models) return defaultHome(state);
    return named === "stack" ? "models" : named;
  }
  return defaultHome(state);
}

function defaultHome(state) {
  const content = (state.items || []).length || (state.panels || []).length || (state.goals || []).length;
  return content ? "overview" : "inbox";
}
