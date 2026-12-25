// Lite boards and freshness.
//
// A minimal document is project.id, project.name, and items of id + title.
// Everything else is filled here so the views can render. Problems are
// reported and the valid items are kept. This module does not touch the clock
// that nowFor uses: project.asOf stays the frozen "today", and project.updatedAt
// is only a liveness stamp.

import { t } from "./i18n.js";
import { isoDay, sanitizeColor, waitingOnOf, waitingOnProblems, WAIT_NEEDS_REF } from "./model.js";
import { ACTION_HOW, ACTION_TEXT_MAX } from "./action.js";
import { cleanStack } from "./stack.js";
import { cleanModels } from "./providers.js";
import { cleanModelGuide } from "./modelguide.js";
import { HOME_VIEWS } from "./catalog.js";
import { cleanGoals, cleanItemExtras, cleanPanels } from "./panels.js";

const KINDS = new Set(["task", "decision", "confirm"]);
const STATUSES = new Set(["todo", "in_progress", "in_review", "blocked", "done", "cancelled"]);
const ID_RE = /^[A-Za-z0-9._-]+$/;
const LISTS = ["packages", "questions", "confirmations", "decisions", "activity", "milestones"];

function issue(issues, path, message) {
  issues.push({ path, message });
}

function clone(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function defaultSprint(now) {
  const start = isoDay(now);
  return {
    id: `s-${start}`,
    name: t("s.lite.currentSprint"),
    start,
    length: 2,
    weeks: [t("s.lite.thisWeek"), t("s.lite.nextWeek")],
  };
}

const RISKS = new Set(["low", "medium", "high"]);

function checkDecideFields(item, path, issues) {
  if (item.blocks != null) {
    const ok = Array.isArray(item.blocks) && item.blocks.every((entry) => typeof entry === "string" && entry.trim());
    if (!ok) {
      issue(issues, `${path}/blocks`, "blocks must be a list of item ids or agent names.");
      delete item.blocks;
    } else item.blocks = item.blocks.map((entry) => entry.trim());
  }
  if (item.blockedSince != null && item.blockedSince !== "") {
    if (typeof item.blockedSince !== "string" || Number.isNaN(Date.parse(item.blockedSince))) {
      issue(issues, `${path}/blockedSince`, t("s.lite.blockedsinceMustBeAnIso"));
      delete item.blockedSince;
    }
  }
  if (item.waitingOn != null) {
    const problems = waitingOnProblems(item.waitingOn);
    if (problems.length) {
      for (const m of problems) issue(issues, `${path}/waitingOn`, m);
      const kept = waitingOnOf(item);
      // An unusable value is dropped; the item then lists by status, like any item without the field.
      // waitingOnOf is null for an unknown kind; a kind that needs a ref is unusable without one.
      if (kept && !(WAIT_NEEDS_REF.includes(kept.kind) && !kept.ref)) item.waitingOn = kept;
      else delete item.waitingOn;
    } else item.waitingOn = waitingOnOf(item);
  }
  if (item.askedAt != null && item.askedAt !== "") {
    if (typeof item.askedAt !== "string" || Number.isNaN(Date.parse(item.askedAt))) {
      issue(issues, `${path}/askedAt`, t("s.lite.askedatMustBeAnIso"));
      delete item.askedAt;
    }
  }
  if (item.action != null) {
    const a = item.action;
    const ok = a && typeof a === "object" && !Array.isArray(a) && typeof a.text === "string" && a.text.trim() && ACTION_HOW.includes(a.how);
    if (!ok) {
      issue(issues, `${path}/action`, `action needs a text and a how (${ACTION_HOW.join(", ")}).`);
      delete item.action;
    } else if (a.text.length > ACTION_TEXT_MAX) {
      issue(issues, `${path}/action/text`, `action.text is cut to ${ACTION_TEXT_MAX} characters.`);
      a.text = a.text.slice(0, ACTION_TEXT_MAX);
    }
  }
  const rec = item.recommendation;
  if (rec == null) return;
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) {
    issue(issues, `${path}/recommendation`, "recommendation must be an object.");
    delete item.recommendation;
    return;
  }
  if (rec.risk != null && rec.risk !== "" && !RISKS.has(rec.risk)) {
    issue(issues, `${path}/recommendation/risk`, "risk must be low, medium, or high.");
    delete rec.risk;
  }
  if (rec.reversible != null && typeof rec.reversible !== "boolean") {
    issue(issues, `${path}/recommendation/reversible`, "reversible must be true or false.");
    delete rec.reversible;
  }
}

function checkWriterFields(item, path, issues) {
  for (const key of ["agent", "group", "parentAgent"]) {
    if (item[key] == null || item[key] === "") continue;
    const value = typeof item[key] === "string" ? item[key].trim() : "";
    if (!value || !ID_RE.test(value)) {
      issue(issues, `${path}/${key}`, t("s.lite.mustBeAnIdLike", { 0: key }));
      delete item[key];
    } else item[key] = value;
  }
}

function positiveHours(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Fill defaults and collect problems. `now` is only used when the board has
 * no sprint, so tests can pin the day. It is not the freshness clock.
 */
export function normalizeBoard(raw, now = new Date()) {
  const issues = [];
  const clock = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  let source = raw;
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    issue(issues, "/", t("s.lite.boardJsonMustBeAn"));
    source = {};
  }
  const board = clone(source);
  if (!board.project || typeof board.project !== "object" || Array.isArray(board.project)) {
    issue(issues, "/project", t("s.lite.projectMustBeAnObject"));
    board.project = {};
  }
  const project = board.project;
  if (typeof project.id !== "string" || !project.id.trim()) {
    issue(issues, "/project/id", t("s.lite.projectIdIsMissing"));
    project.id = "board";
  } else project.id = project.id.trim();
  if (typeof project.name !== "string" || !project.name.trim()) {
    issue(issues, "/project/name", t("s.lite.projectNameIsMissing"));
    project.name = t("s.app.board");
  } else project.name = project.name.trim();
  if (typeof project.operator !== "string" || !project.operator.trim()) project.operator = "you";
  if (project.updatedAt != null && project.updatedAt !== "") {
    if (typeof project.updatedAt !== "string" || Number.isNaN(Date.parse(project.updatedAt))) {
      issue(issues, "/project/updatedAt", t("s.lite.updatedatMustBeAnIso"));
      delete project.updatedAt;
    }
  }
  if (project.staleAfterHours != null && project.staleAfterHours !== "") {
    if (positiveHours(project.staleAfterHours) == null) {
      issue(issues, "/project/staleAfterHours", t("s.lite.staleafterhoursMustBeAPositive"));
      delete project.staleAfterHours;
    }
  }
  if (project.density != null && project.density !== "compact" && project.density !== "full") {
    issue(issues, "/project/density", 'density must be "compact" or "full".');
    delete project.density;
  }
  if (project.blockedAfterHours != null && project.blockedAfterHours !== "") {
    if (positiveHours(project.blockedAfterHours) == null) {
      issue(issues, "/project/blockedAfterHours", t("s.lite.blockedafterhoursMustBeAPositive"));
      delete project.blockedAfterHours;
    }
  }
  if (project.color != null && project.color !== "") {
    const color = sanitizeColor(project.color);
    if (!color) {
      issue(issues, "/project/color", "color must be a hex color or a named token.");
      delete project.color;
    } else project.color = color;
  } else if (project.color != null) delete project.color;
  if (project.home != null && project.home !== "") {
    if (!HOME_VIEWS.includes(project.home)) {
      issue(issues, "/project/home", `home must be one of ${HOME_VIEWS.join(", ")}.`);
      delete project.home;
    }
  } else if (project.home != null) delete project.home;
  if (board.version == null) board.version = 1;

  if (!Array.isArray(board.sprints) || board.sprints.length === 0) {
    if (board.sprints != null && !Array.isArray(board.sprints)) issue(issues, "/sprints", t("s.lite.sprintsMustBeAList"));
    const sprint = defaultSprint(clock);
    board.sprints = [sprint];
    if (board.currentSprint != null && board.currentSprint !== "" && board.currentSprint !== sprint.id) {
      issue(issues, "/currentSprint", t("s.lite.sprintIsNotOnThis", { 0: board.currentSprint }));
    }
    board.currentSprint = sprint.id;
  } else if (typeof board.currentSprint !== "string" || !board.sprints.some((s) => s && s.id === board.currentSprint)) {
    if (board.currentSprint != null && board.currentSprint !== "") {
      issue(issues, "/currentSprint", t("s.lite.sprintIsNotOnThis", { 0: board.currentSprint }));
    }
    board.currentSprint = board.sprints[0].id;
  }

  if (!Array.isArray(board.lanes)) {
    if (board.lanes != null) issue(issues, "/lanes", t("s.lite.lanesMustBeAList"));
    board.lanes = [];
  }
  if (!Array.isArray(board.people)) {
    if (board.people != null) issue(issues, "/people", t("s.lite.peopleMustBeAList"));
    board.people = [];
  }
  if (!board.people.some((p) => p && p.id === project.operator)) {
    board.people.unshift({ id: project.operator, name: t("s.lite.you"), kind: "human", initials: "Y" });
  }
  for (const key of LISTS) {
    if (board[key] == null) continue;
    if (!Array.isArray(board[key])) {
      issue(issues, `/${key}`, `${key} must be a list.`);
      board[key] = [];
    }
  }
  if (!Array.isArray(board.items)) {
    if (board.items != null) issue(issues, "/items", t("s.lite.itemsMustBeAList"));
    board.items = [];
  }

  const seen = new Set();
  const sprintIds = new Set(board.sprints.map((s) => s && s.id).filter(Boolean));
  const items = [];
  board.items.forEach((item, index) => {
    const path = `/items/${index}`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      issue(issues, path, t("s.lite.itemMustBeAnObject"));
      return;
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!id || !ID_RE.test(id)) {
      issue(issues, `${path}/id`, id ? t("s.lite.itemIdUsesCharactersA", { 0: id }) : t("s.lite.itemIdIsMissing"));
      return;
    }
    if (seen.has(id)) {
      issue(issues, `${path}/id`, t("s.lite.duplicateItemId", { 0: id }));
      return;
    }
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) {
      issue(issues, `${path}/title`, t("s.lite.itemTitleIsMissing"));
      return;
    }
    seen.add(id);
    item.id = id;
    item.title = title;
    if (item.kind == null || item.kind === "") item.kind = "task";
    else if (!KINDS.has(item.kind)) {
      issue(issues, `${path}/kind`, t("s.lite.unknownKind", { 0: item.kind }));
      item.kind = "task";
    }
    if (item.status == null || item.status === "" || item.status === "open") item.status = "todo";
    else if (!STATUSES.has(item.status)) {
      issue(issues, `${path}/status`, t("s.lite.unknownStatus", { 0: item.status }));
      item.status = "todo";
    }
    if (item.kind === "task" || item.kind === "decision") {
      if (item.needs == null || item.needs === "") item.needs = "you";
      else if (item.needs !== "you" && item.needs !== "agent") {
        issue(issues, `${path}/needs`, t("s.lite.unknownNeeds", { 0: item.needs }));
        item.needs = "you";
      }
    }
    if (item.sprint == null || item.sprint === "") item.sprint = board.currentSprint;
    else if (!sprintIds.has(item.sprint)) {
      issue(issues, `${path}/sprint`, t("s.lite.sprintIsNotOnThis", { 0: item.sprint }));
    }
    checkDecideFields(item, path, issues);
    checkWriterFields(item, path, issues);
    cleanItemExtras(item, path, issues);
    items.push(item);
  });
  board.items = items;
  cleanStack(board, issues);
  cleanModels(board, issues);
  cleanModelGuide(board, issues);
  cleanPanels(board, issues);
  cleanGoals(board, issues);
  return { board, issues };
}

function agoPhrase(hours) {
  if (hours < 48) {
    const n = Math.max(1, Math.round(hours));
    return n === 1 ? "1 hour ago" : `${n} hours ago`;
  }
  const days = Math.max(2, Math.round(hours / 24));
  return `${days} days ago`;
}

/**
 * Header hint from the wall clock. Null when updatedAt is missing, unparseable,
 * in the future, or newer than the threshold. Default threshold is 24 hours.
 */
export function staleHint(project, now = new Date()) {
  if (!project || project.updatedAt == null || project.updatedAt === "") return null;
  const at = Date.parse(project.updatedAt);
  if (Number.isNaN(at)) return null;
  const clock = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : Date.now();
  const hours = (clock - at) / 3600000;
  if (hours <= 0) return null;
  const threshold = positiveHours(project.staleAfterHours) ?? 24;
  if (hours <= threshold) return null;
  return t("s.lite.boardLastUpdated", { 0: agoPhrase(hours) });
}
