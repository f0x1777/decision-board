// Several writers, one project. Each file is merged by id. The page only reads.

import { t } from "./i18n.js";
import { itemQuestions, turn, nowFor, questionFor } from "./model.js";
import { isStuck } from "./decide.js";

const LISTS = ["items", "packages", "questions", "people", "lanes", "sprints", "milestones", "activity", "confirmations", "decisions", "roster", "routing", "providers", "usage", "register", "panels", "goals"];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function rowId(row) {
  return row && typeof row.id === "string" ? row.id.trim() : "";
}

function rowKey(key, row) {
  if (key === "routing" && row && typeof row.taskClass === "string") return row.taskClass.trim();
  if (key === "usage" && row && typeof row.date === "string" && typeof row.member === "string") return `${row.date}|${row.member}|${row.kind || ""}`;
  return rowId(row);
}

/**
 * Merge board files in order. The first file is the project. Later files add
 * rows. The same id in a later file is reported and dropped, so one writer
 * cannot overwrite another.
 */
export function mergeBoards(parts) {
  const issues = [];
  const list = Array.isArray(parts) ? parts.filter((part) => part && part.board && typeof part.board === "object" && !Array.isArray(part.board)) : [];
  if (!list.length) {
    issues.push({ path: "/", message: t("s.writers.noBoardFileToMerge") });
    return { board: {}, issues };
  }
  for (const part of parts || []) {
    if (!part || !part.board || typeof part.board !== "object" || Array.isArray(part.board)) {
      issues.push({ path: String(part?.src || "/"), message: t("s.writers.isNotABoardObject", { 0: part?.src || t("writers.aSource") }) });
    }
  }
  const board = clone(list[0].board);
  const seen = new Map(LISTS.map((key) => [key, new Map()]));
  for (const key of LISTS) board[key] = [];
  const times = [];
  let snapshots = null;
  let issueDays = null;
  for (const part of list) {
    const src = String(part.src || "board");
    const source = part.board;
    if (source !== list[0].board && source.project?.id && board.project?.id && source.project.id !== board.project.id) {
      issues.push({ path: src, message: t("s.writers.saysProjectThisProjectIs", { 0: src, 1: source.project.id, 2: board.project.id }) });
    }
    const stamp = source.project?.updatedAt;
    if (typeof stamp === "string" && !Number.isNaN(Date.parse(stamp))) times.push(Date.parse(stamp));
    for (const key of LISTS) {
      const rows = Array.isArray(source[key]) ? source[key] : [];
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) continue;
        const id = rowKey(key, row);
        if (!id) {
          board[key].push(clone(row));
          continue;
        }
        const prior = seen.get(key).get(id);
        if (prior) {
          issues.push({ path: `/${key}/${id}`, message: t("s.writers.duplicateIdInKeptThe", { 0: id, 1: src, 2: prior }) });
          continue;
        }
        seen.get(key).set(id, src);
        board[key].push(clone(row));
      }
    }
    // Snapshots from every writer, in source order; burnup keeps the last entry for a repeated date.
    if (Array.isArray(source.snapshots)) snapshots = (snapshots || []).concat(clone(source.snapshots));
    if (Array.isArray(source.issueDays)) issueDays = (issueDays || []).concat(clone(source.issueDays));
    if (!board.repoActivity && source.repoActivity) board.repoActivity = clone(source.repoActivity);
  }
  if (snapshots) board.snapshots = snapshots;
  else delete board.snapshots;
  if (issueDays) board.issueDays = issueDays;
  else delete board.issueDays;
  if (times.length && board.project && typeof board.project === "object") {
    board.project.updatedAt = new Date(Math.min(...times)).toISOString();
  }
  return { board, issues };
}

function personName(state, id) {
  const person = (state?.people || []).find((entry) => entry && entry.id === id);
  return person?.name || id;
}

function tally(item, state, now) {
  if (!item || item.sprint !== state?.currentSprint || item.status === "done" || item.status === "cancelled") return { pending: 0, blocked: 0 };
  return {
    pending: turn(item, state) === "you" ? 1 : 0,
    blocked: item.status === "blocked" || isStuck(item, state?.project, now) ? 1 : 0,
  };
}

function place(roots, chain) {
  let map = roots;
  let node = null;
  for (const id of chain) {
    node = map.get(id);
    if (!node) {
      node = { id, pending: 0, blocked: 0, kids: new Map() };
      map.set(id, node);
    }
    map = node.kids;
  }
  return node;
}

function freeze(node, state) {
  const children = [...node.kids.values()].map((kid) => freeze(kid, state)).sort((a, b) => a.name.localeCompare(b.name));
  return {
    id: node.id,
    name: personName(state, node.id),
    pending: node.pending + children.reduce((sum, kid) => sum + kid.pending, 0),
    blocked: node.blocked + children.reduce((sum, kid) => sum + kid.blocked, 0),
    children,
  };
}

/**
 * coordinator, then group, then the agent that filed the item.
 * Empty when no item carries agent, group, or parentAgent.
 */
export function agentTree(state, now) {
  const clock = now instanceof Date ? now : nowFor(state);
  const items = (state?.items || []).filter((item) => item && (item.agent || item.group || item.parentAgent));
  if (!items.length) return [];
  const roots = new Map();
  for (const item of items) {
    const chain = [];
    if (item.parentAgent) chain.push(item.parentAgent);
    if (item.group && item.group !== item.parentAgent && item.group !== item.agent) chain.push(item.group);
    if (item.agent && item.agent !== item.group && item.agent !== item.parentAgent) chain.push(item.agent);
    if (!chain.length && item.agent) chain.push(item.agent);
    if (!chain.length && item.group) chain.push(item.group);
    const node = place(roots, chain);
    if (!node) continue;
    const count = tally(item, state, clock);
    node.pending += count.pending;
    node.blocked += count.blocked;
  }
  return [...roots.values()].map((node) => freeze(node, state)).sort((a, b) => a.name.localeCompare(b.name));
}

export function flattenAgents(nodes, out = []) {
  for (const node of nodes || []) {
    out.push(node);
    flattenAgents(node.children, out);
  }
  return out;
}

export function countLabel(node) {
  const parts = [];
  if (node?.pending) parts.push(t("tree.pending", { n: node.pending }));
  if (node?.blocked) parts.push(t("tree.blocked", { n: node.blocked }));
  return parts.join(" · ");
}

/** Items on the current sprint that are holding other work up. */
export function blockingItems(state) {
  return (state?.items || []).filter((item) => {
    if (!item || item.sprint !== state?.currentSprint || item.status === "done" || item.status === "cancelled") return false;
    return Array.isArray(item.blocks) && item.blocks.some((entry) => String(entry ?? "").trim());
  });
}

/**
 * Stamp `agent` onto the export when the item names one.
 * Absent means the field is left off.
 */
export function annotateAnswers(payload, board) {
  const items = Array.isArray(board?.items) ? board.items : [];
  const byQuestion = new Map();
  const byId = new Map();
  for (const item of items) {
    if (!item || !item.agent) continue;
    if (item.id) byId.set(item.id, item.agent);
    const qid = item.question || questionFor(item, board)?.id;
    if (qid) byQuestion.set(qid, item.agent);
    for (const q of itemQuestions(item, board)) byQuestion.set(q.id, item.agent);
  }
  const out = payload && typeof payload === "object" ? payload : {};
  for (const answer of out.answers || []) {
    const agent = byQuestion.get(answer?.question);
    if (agent) answer.agent = agent;
  }
  for (const key of ["confirmations", "decisions", "notes", "attachments", "revocations"]) {
    for (const entry of out[key] || []) {
      const agent = byId.get(entry?.item);
      if (agent) entry.agent = agent;
    }
  }
  return out;
}
