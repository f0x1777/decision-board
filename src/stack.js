// Roster and routing. The page only reads the board. An operator change is an
// overlay action, exported with the answers, until the coordinator writes it back.

import { t } from "./i18n.js";
import { clip } from "./text.js";
import { cleanApplied, cleanTaskExtras } from "./honest.js";
import { VERSION_POLICIES, cleanVersion } from "./modelguide.js";

const ID_RE = /^[A-Za-z0-9._-]+$/;
const KINDS = new Set(["model", "agent", "tool"]);
const LEVELS = new Set(["light", "standard", "strict"]);
const REVIEWS = new Set(["none", "self", "second-model", "human"]);
const COSTS = new Set(["low", "mid", "high"]);
const MEMBER_STATUS = new Set(["active", "trial", "retired"]);

export const EFFORTS = ["auto", "low", "medium", "high", "max"];
const EFFORT_SET = new Set(EFFORTS);

const CLASS_LABEL = { get audit() { return t("s.stack.audit"); }, get code() { return t("s.stack.code"); }, get review() { return t("md.classReview"); }, get research() { return t("s.stack.research"); }, get design() { return t("s.stack.design"); }, get ops() { return t("s.stack.ops"); } };
const EFFORT_LABEL = { get auto() { return t("s.stack.auto"); }, get low() { return t("s.stack.low"); }, get medium() { return t("s.stack.medium"); }, get high() { return t("s.stack.high"); }, get max() { return t("s.stack.max"); } };

function issue(issues, path, message) {
  issues.push({ path, message });
}

function cleanToken(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return ID_RE.test(text) ? text : "";
}

function cleanLine(value, max) {
  if (typeof value !== "string") return "";
  return clip(
    value
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    max,
  );
}

function cleanChoice(row, path, issues) {
  if (row.model != null && row.model !== "") {
    if (row.model === "auto") {
      /* a fixed "auto" is the coordinator leaving the choice open */
    } else {
      const id = cleanToken(row.model);
      if (!id || id === "auto") {
        issue(issues, `${path}/model`, "model must be auto or a roster id.");
        delete row.model;
      } else row.model = id;
    }
  }
  if (row.effort != null && row.effort !== "") {
    if (!EFFORT_SET.has(row.effort)) {
      issue(issues, `${path}/effort`, "effort must be auto, low, medium, high, or max.");
      delete row.effort;
    }
  }
}

function cleanResolved(row, path, issues) {
  if (row.resolved == null) return;
  const resolved = row.resolved;
  if (!resolved || typeof resolved !== "object" || Array.isArray(resolved)) {
    issue(issues, `${path}/resolved`, "resolved must be an object.");
    delete row.resolved;
    return;
  }
  if (resolved.model != null && resolved.model !== "") {
    const id = cleanToken(resolved.model);
    if (!id || id === "auto") {
      issue(issues, `${path}/resolved/model`, "resolved.model must be a roster id.");
      delete resolved.model;
    } else resolved.model = id;
  }
  if (resolved.effort != null && resolved.effort !== "") {
    if (!EFFORT_SET.has(resolved.effort) || resolved.effort === "auto") {
      issue(issues, `${path}/resolved/effort`, "resolved.effort must be low, medium, high, or max.");
      delete resolved.effort;
    }
  }
}

function cleanRigor(row, path, issues) {
  if (row.rigor == null) return;
  const rigor = row.rigor;
  if (!rigor || typeof rigor !== "object" || Array.isArray(rigor)) {
    issue(issues, `${path}/rigor`, "rigor must be an object.");
    delete row.rigor;
    return;
  }
  if (rigor.level != null && rigor.level !== "" && !LEVELS.has(rigor.level)) {
    issue(issues, `${path}/rigor/level`, "rigor.level must be light, standard, or strict.");
    delete rigor.level;
  }
  if (rigor.review != null && rigor.review !== "" && !REVIEWS.has(rigor.review)) {
    issue(issues, `${path}/rigor/review`, "rigor.review must be none, self, second-model, or human.");
    delete rigor.review;
  }
  if (rigor.tests != null && typeof rigor.tests !== "boolean") {
    issue(issues, `${path}/rigor/tests`, "rigor.tests must be true or false.");
    delete rigor.tests;
  }
  if (rigor.notes != null && rigor.notes !== "") {
    const notes = cleanLine(rigor.notes, 200);
    if (!notes) delete rigor.notes;
    else rigor.notes = notes;
  }
}

function cleanMember(member, path, issues) {
  if (!member || typeof member !== "object" || Array.isArray(member)) {
    issue(issues, path, t("s.stack.aRosterEntryMustBe"));
    return false;
  }
  const id = cleanToken(member.id);
  if (!id || id === "auto") {
    issue(issues, `${path}/id`, t("s.stack.aRosterIdIsRequired"));
    return false;
  }
  member.id = id;
  if (!KINDS.has(member.kind)) {
    issue(issues, `${path}/kind`, "kind must be model, agent, or tool.");
    return false;
  }
  const name = cleanLine(member.name, 80);
  member.name = name || id;
  if (member.provider != null && member.provider !== "") {
    const provider = cleanLine(member.provider, 80);
    if (!provider) delete member.provider;
    else member.provider = provider;
  }
  if (member.role != null && member.role !== "") {
    const role = cleanLine(member.role, 400);
    if (!role) delete member.role;
    else member.role = role;
  }
  if (member.usedFor != null) {
    if (!Array.isArray(member.usedFor)) {
      issue(issues, `${path}/usedFor`, t("s.stack.usedforMustBeAList"));
      delete member.usedFor;
    } else {
      const used = [];
      let dropped = false;
      for (const entry of member.usedFor) {
        const token = cleanToken(entry);
        if (!token || token === "auto") dropped = true;
        else used.push(token);
      }
      if (dropped) issue(issues, `${path}/usedFor`, t("s.stack.aTaskClassMustBe"));
      if (used.length) member.usedFor = used;
      else delete member.usedFor;
    }
  }
  cleanRigor(member, path, issues);
  if (member.fallback != null && member.fallback !== "") {
    const fallback = cleanToken(member.fallback);
    if (!fallback || fallback === "auto" || fallback === member.id) {
      issue(issues, `${path}/fallback`, "fallback must be a different roster id.");
      delete member.fallback;
    } else member.fallback = fallback;
  }
  if (member.costTier != null && member.costTier !== "" && !COSTS.has(member.costTier)) {
    issue(issues, `${path}/costTier`, t("s.stack.costtierMustBeLowMid"));
    delete member.costTier;
  }
  if (member.status != null && member.status !== "" && !MEMBER_STATUS.has(member.status)) {
    issue(issues, `${path}/status`, "status must be active, trial, or retired.");
    delete member.status;
  }
  cleanChoice(member, path, issues);
  cleanResolved(member, path, issues);
  return true;
}

function cleanRoute(row, path, issues) {
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    issue(issues, path, t("s.stack.aRoutingRowMustBe"));
    return false;
  }
  const taskClass = cleanToken(row.taskClass);
  if (!taskClass || taskClass === "auto") {
    issue(issues, `${path}/taskClass`, t("s.stack.taskclassIsRequired"));
    return false;
  }
  row.taskClass = taskClass;
  cleanTaskExtras(row, path, issues);
  const primary = cleanToken(row.primary);
  if (!primary || primary === "auto") {
    issue(issues, `${path}/primary`, "primary must be a roster id.");
    return false;
  }
  row.primary = primary;
  for (const key of ["fallback", "reviewer"]) {
    if (row[key] == null || row[key] === "") continue;
    const id = cleanToken(row[key]);
    if (!id || id === "auto") {
      issue(issues, `${path}/${key}`, `${key} must be a roster id.`);
      delete row[key];
    } else row[key] = id;
  }
  cleanRigor(row, path, issues);
  cleanChoice(row, path, issues);
  cleanResolved(row, path, issues);
  return true;
}

function cleanBy(item, path, issues) {
  if (item.by == null || item.by === "") return;
  if (typeof item.by === "string") {
    const id = cleanToken(item.by);
    if (!id || id === "auto") {
      issue(issues, `${path}/by`, "by must be a roster id.");
      delete item.by;
    } else item.by = id;
    return;
  }
  if (!Array.isArray(item.by)) {
    issue(issues, `${path}/by`, "by must be a roster id or a list of them.");
    delete item.by;
    return;
  }
  const ids = [];
  let dropped = false;
  for (const entry of item.by) {
    const id = cleanToken(entry);
    if (!id || id === "auto") dropped = true;
    else ids.push(id);
  }
  if (dropped) issue(issues, `${path}/by`, "by must be a list of roster ids.");
  if (ids.length) item.by = ids;
  else delete item.by;
}

/**
 * Drop roster and routing rows the page cannot show. Absent stays absent.
 * Does not invent model or effort: a missing choice displays as auto.
 */
export function cleanStack(board, issues) {
  if (!board || typeof board !== "object") return;
  const project = board.project;
  if (project && typeof project === "object" && project.routingEditable != null && typeof project.routingEditable !== "boolean") {
    issue(issues, "/project/routingEditable", t("s.stack.routingeditableMustBeTrueOr"));
    delete project.routingEditable;
  }
  if (board.roster != null) {
    if (!Array.isArray(board.roster)) {
      issue(issues, "/roster", "roster must be a list.");
      delete board.roster;
    } else {
      const seen = new Set();
      const kept = [];
      board.roster.forEach((member, index) => {
        const path = `/roster/${index}`;
        if (!cleanMember(member, path, issues)) return;
        cleanApplied(member, path, issues);
        if (seen.has(member.id)) {
          issue(issues, path, t("s.stack.duplicateRosterId", { 0: member.id }));
          return;
        }
        seen.add(member.id);
        kept.push(member);
      });
      board.roster = kept;
    }
  }
  if (board.routing != null) {
    if (!Array.isArray(board.routing)) {
      issue(issues, "/routing", "routing must be a list.");
      delete board.routing;
    } else {
      const seen = new Set();
      const kept = [];
      board.routing.forEach((row, index) => {
        const path = `/routing/${index}`;
        if (!cleanRoute(row, path, issues)) return;
        if (seen.has(row.taskClass)) {
          issue(issues, path, t("s.stack.duplicateTaskClass", { 0: row.taskClass }));
          return;
        }
        seen.add(row.taskClass);
        kept.push(row);
      });
      board.routing = kept;
    }
  }
  if (Array.isArray(board.items)) {
    board.items.forEach((item, index) => {
      if (item && typeof item === "object") cleanBy(item, `/items/${index}`, issues);
    });
  }
}

export function hasStack(state) {
  return (Array.isArray(state?.roster) && state.roster.length > 0) || (Array.isArray(state?.routing) && state.routing.length > 0);
}

export function byList(item) {
  if (!item || item.by == null || item.by === "") return [];
  const raw = Array.isArray(item.by) ? item.by : [item.by];
  const out = [];
  for (const entry of raw) {
    const id = cleanToken(entry);
    if (id && id !== "auto" && !out.includes(id)) out.push(id);
  }
  return out;
}

export function rosterName(state, id) {
  const member = (state?.roster || []).find((entry) => entry && entry.id === id);
  return member?.name || id || "";
}

export function shown(row, key) {
  const value = row?.[key];
  if (typeof value !== "string" || !value.trim()) return "auto";
  return value.trim();
}

export function latestOverride(overrides, target) {
  let found = null;
  for (const entry of overrides || []) {
    // A version-policy change is its own override (modelguide.js), not a model or effort choice.
    // Default/backup and provider requests (honest.js) are not either.
    if (!entry || typeof entry.versionPolicy === "string") continue;
    if (typeof entry.model !== "string" && typeof entry.effort !== "string") continue;
    if (target?.taskClass && entry.taskClass === target.taskClass) found = entry;
    if (target?.agentId && entry.agentId === target.agentId) found = entry;
  }
  return found;
}

/** "pending" until the board row shows the same model and effort, then "applied". */
export function overrideStatus(row, override) {
  if (!override) return "";
  const model = override.model || "auto";
  const effort = override.effort || "auto";
  return shown(row, "model") === model && shown(row, "effort") === effort ? "applied" : "pending";
}

export function classLabel(taskClass) {
  return CLASS_LABEL[taskClass] || taskClass || "";
}

export function effortLabel(effort) {
  return EFFORT_LABEL[effort] ? t(`effort.${effort}`) : effort || "";
}

export function rigorLabels(rigor) {
  if (!rigor || typeof rigor !== "object") return [];
  const out = [];
  if (typeof rigor.level === "string" && rigor.level) out.push(rigor.level);
  if (rigor.review && rigor.review !== "none") out.push(rigor.review === "second-model" ? "second model" : rigor.review);
  if (rigor.tests === true) out.push("tests");
  return out;
}

/** Subtle hint for a choice that is still auto. Empty when the choice is fixed. */
export function resolvedHint(state, row, model, effort) {
  const resolved = row?.resolved;
  if (!resolved || typeof resolved !== "object" || Array.isArray(resolved)) return "";
  const bits = [];
  if (model === "auto" && typeof resolved.model === "string" && resolved.model && resolved.model !== "auto") {
    bits.push(rosterName(state, resolved.model));
  }
  if (effort === "auto" && typeof resolved.effort === "string" && resolved.effort && resolved.effort !== "auto") {
    bits.push(t("models.resolvedEffort", { effort: effortLabel(resolved.effort).toLowerCase() }));
  }
  return bits.length ? t("models.using", { what: bits.join(", ") }) : "";
}

export function memberStats(state) {
  const roster = Array.isArray(state?.roster) ? state.roster : [];
  const counts = new Map(roster.map((member) => [member.id, { id: member.id, items: 0, prs: 0 }]));
  for (const item of state?.items || []) {
    const ids = byList(item);
    const prs = (item?.links || []).filter((link) => link && link.type === "pr").length;
    const seen = new Set();
    for (const id of ids) {
      if (seen.has(id) || !counts.has(id)) continue;
      seen.add(id);
      const row = counts.get(id);
      row.items += 1;
      row.prs += prs;
    }
  }
  return roster.map((member) => counts.get(member.id));
}

/** Members that actually did or proposed something. Empty when `by` is absent. */
export function rosterBreakdown(state) {
  if (!Array.isArray(state?.roster) || !state.roster.length) return [];
  return memberStats(state).filter((row) => row.items || row.prs);
}

/**
 * One operator change. Names a task class or a roster member, never both.
 * model is "auto" or a roster id. effort is auto, low, medium, high, or max.
 * With versionPolicy instead, it names a roster member and sets its version
 * policy: latest, or pinned to a version (default: the version the board shows).
 */
export function routingChange(board, input) {
  if (board?.project?.routingEditable !== true) throw new Error(t("s.stack.routingOnThisBoardIs"));
  if (input?.versionPolicy != null) return versionChange(board, input);
  if (input?.providerId != null) return switchChange(board, input);
  if (input?.primary != null) return assignmentChange(board, input);
  const taskClass = cleanToken(input?.taskClass);
  const agentId = cleanToken(input?.agentId);
  if (Boolean(taskClass) === Boolean(agentId)) throw new Error(t("s.stack.nameATaskClassOr"));
  const roster = new Set((board.roster || []).map((member) => member && member.id).filter(Boolean));
  const routes = new Set((board.routing || []).map((row) => row && row.taskClass).filter(Boolean));
  if (taskClass && !routes.has(taskClass)) throw new Error(t("s.stack.unknownTaskClass", { 0: taskClass }));
  if (agentId && !roster.has(agentId)) throw new Error(t("s.stack.unknownRosterMember", { 0: agentId }));
  const model = input?.model === "auto" ? "auto" : cleanToken(input?.model);
  if (!model || (model !== "auto" && !roster.has(model))) throw new Error(t("s.stack.pickAutoOrARoster"));
  if (!EFFORT_SET.has(input?.effort)) throw new Error(t("s.stack.pickAnEffort"));
  const out = { model, effort: input.effort };
  if (taskClass) out.taskClass = taskClass;
  else out.agentId = agentId;
  return out;
}

function switchChange(board, input) {
  const providerId = cleanToken(input.providerId);
  if (!(board.providers || []).some((p) => p && p.id === providerId)) throw new Error(t("stack.unknownProvider"));
  if (typeof input.enabled !== "boolean") throw new Error(t("stack.onOff"));
  return { providerId, enabled: input.enabled };
}

/** Default and backup model of a task. An empty fallback means no backup. */
function assignmentChange(board, input) {
  const taskClass = cleanToken(input.taskClass);
  if (!(board.routing || []).some((row) => row && row.taskClass === taskClass)) throw new Error(t("s.stack.unknownTaskClass", { 0: taskClass }));
  const roster = new Set((board.roster || []).map((member) => member && member.id).filter(Boolean));
  const primary = cleanToken(input.primary);
  const fallback = cleanToken(input.fallback);
  if (!roster.has(primary) || (fallback && !roster.has(fallback))) throw new Error(t("stack.pickId"));
  if (primary === fallback) throw new Error(t("stack.differ"));
  return { taskClass, primary, fallback };
}

function versionChange(board, input) {
  const agentId = cleanToken(input?.agentId);
  const member = agentId ? (board.roster || []).find((m) => m && m.id === agentId) : null;
  if (!member || input?.taskClass) throw new Error(t("s.stack.aVersionPolicyNamesOne"));
  if (!VERSION_POLICIES.includes(input.versionPolicy)) throw new Error(t("s.stack.pickLatestOrPinned"));
  if (input.versionPolicy === "latest") return { agentId, versionPolicy: "latest" };
  // The published version stands in only when the request names none; a bad explicit value is refused.
  const named = input.version != null;
  const version = named ? cleanVersion(input.version) : cleanVersion(member.version);
  if (named && !version) throw new Error(t("s.stack.isNotAValidVersion", { 0: String(input.version).trim().slice(0, 60) }));
  if (!version) throw new Error(t("s.stack.nameTheVersionToPin"));
  return { agentId, versionPolicy: "pinned", version };
}
