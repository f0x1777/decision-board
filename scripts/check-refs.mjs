#!/usr/bin/env node
// Lists broken references in a board JSON before you publish it.
//   node scripts/check-refs.mjs data/board.json [more.json ...]
// Exit 0: clean. Exit 1: problems listed on stdout. Exit 2: unreadable input.
// Resolution uses the same helpers as the page (src/model.js), so what this
// reports is what the operator would see.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readComparisons } from "../src/compare.js";
import { CONFIRM_OPTION_IDS, optionIdsOf, readContext } from "../src/context.js";
import { translate } from "../src/i18n.js";
import { nowFor, packageFor, questionFor, waitingOnProblems } from "../src/model.js";
import { ACTION_HOW, ACTION_TEXT_MAX, askedAtOf, needsOperator } from "../src/action.js";
import { parentProblems } from "../src/nested.js";
import { plannedSprintProblems } from "../src/plan.js";
import { duplicateIds, evidenceStatus, itemStaleAfterHours, staleItems } from "../src/evidence.js";

export function checkRefs(board) {
  const items = Array.isArray(board?.items) ? board.items : [];
  const questions = Array.isArray(board?.questions) ? board.questions : [];
  const packages = Array.isArray(board?.packages) ? board.packages : [];
  const state = { items, questions, packages, confirmations: board?.confirmations || [], decisions: board?.decisions || [], project: board?.project || {} };
  const itemIds = new Set(items.map((i) => i?.id));
  const qIds = new Set(questions.map((q) => q?.id));
  const pIds = new Set(packages.map((p) => p?.id));
  const problems = [];

  problems.push(...parentProblems(items));
  problems.push(...plannedSprintProblems(items, board?.sprints));
  for (const id of duplicateIds(items)) problems.push(`item id "${id}" is used more than once (ids must be unique)`);

  for (const it of items) {
    if (!it) continue;
    const ev = evidenceStatus(it);
    if (ev && ev.status !== it.status) {
      problems.push(`item ${it.id}: status "${it.status}" but its PR links say "${ev.status}" (${ev.reason}) — derive status from links, or set until: "prod" | "manual"`);
    }
    if (it.question && !qIds.has(it.question)) problems.push(`item ${it.id}: question "${it.question}" does not exist`);
    if (it.package && !pIds.has(it.package)) problems.push(`item ${it.id}: package "${it.package}" does not exist`);
    if (it.kind === "decision" && !questionFor(it, state)) {
      const named = questions.filter((q) => q.item === it.id).length;
      problems.push(
        `decision ${it.id}: no question resolves` + (named > 1 ? ` (${named} questions name it; set item.question)` : " (set item.question and add the question)"),
      );
    }
    if (it.kind === "confirm" && !packageFor(it, state)) {
      const named = packages.filter((p) => p.item === it.id).length;
      problems.push(
        `confirm ${it.id}: no package resolves` + (named > 1 ? ` (${named} packages name it; set item.package)` : " (set item.package and add the package)"),
      );
    }
    if (needsOperator(it, state)) {
      if (!askedAtOf(it, state)) problems.push(`${it.kind} ${it.id}: askedAt is missing (when the operator was asked)`);
      if (it.kind === "task") {
        const a = it.action;
        if (!a || typeof a !== "object") problems.push(`task ${it.id}: action is missing (say exactly what the operator has to do)`);
        else {
          if (typeof a.text !== "string" || !a.text.trim()) problems.push(`task ${it.id}: action.text is missing`);
          else if (a.text.length > ACTION_TEXT_MAX) problems.push(`task ${it.id}: action.text is over ${ACTION_TEXT_MAX} characters`);
          if (!ACTION_HOW.includes(a.how)) problems.push(`task ${it.id}: action.how must be one of ${ACTION_HOW.join(", ")}`);
        }
      }
    }
    if (it.waitingOn != null) {
      for (const m of waitingOnProblems(it.waitingOn)) problems.push(`item ${it.id}: ${m}`);
      const w = it.waitingOn;
      if (w && typeof w === "object" && w.kind === "card" && typeof w.ref === "string" && w.ref.trim() && !itemIds.has(w.ref.trim())) {
        problems.push(`item ${it.id}: waitingOn.ref "${w.ref}" is not an item on this board (kind card)`);
      }
      if (it.kind === "task" && it.status !== "done" && it.status !== "cancelled" && w && typeof w === "object") {
        if (it.needs === "you" && w.kind !== "operator") problems.push(`task ${it.id}: needs "you" but waitingOn.kind is "${w.kind}" (a task the operator must do waits on "operator")`);
        if (w.kind === "operator" && it.needs !== "you") problems.push(`task ${it.id}: waitingOn.kind is "operator" but needs is not "you" (set needs, askedAt and action so it shows under Open)`);
      }
    }
    // A decision's item context answers its own question; a confirmation has its two buttons.
    const ids = it.kind === "confirm" ? CONFIRM_OPTION_IDS : optionIdsOf(questionFor(it, state));
    for (const m of readContext(it.context, ids).problems) problems.push(`item ${it.id}: context: ${m}`);
    if (it.question && qIds.has(it.question)) {
      const q = questions.find((x) => x.id === it.question);
      if (q.item && q.item !== it.id) problems.push(`item ${it.id}: question "${q.id}" belongs to item "${q.item}"`);
    }
    for (const entry of readComparisons(it, questions)) {
      if (!entry.ok) {
        problems.push(`item ${it.id}: comparison ${entry.title ? `"${entry.title}" ` : ""}cannot be shown: ${translate("en", entry.key, entry.vars)}`);
        continue;
      }
      const { id, question } = entry.pair;
      if (!question) continue;
      const q = questions.find((x) => x?.id === question);
      if (!q) problems.push(`item ${it.id}: comparison "${id}" asks question "${question}", which does not exist`);
    }
    if (it.package && pIds.has(it.package)) {
      const p = packages.find((x) => x.id === it.package);
      if (p.item && p.item !== it.id) problems.push(`item ${it.id}: package "${p.id}" belongs to item "${p.item}"`);
    }
  }
  for (const q of questions) if (q && !itemIds.has(q.item)) problems.push(`question ${q.id}: item "${q.item}" does not exist`);
  for (const q of questions) for (const m of readContext(q?.context, optionIdsOf(q)).problems) problems.push(`question ${q.id}: context: ${m}`);
  for (const p of packages) if (p && !itemIds.has(p.item)) problems.push(`package ${p.id}: item "${p.item}" does not exist`);
  return problems;
}

/** Open items with no update for project.itemStaleAfterHours (default 24). A warning: it never fails the check. */
export function staleWarnings(board, now = nowFor({ project: board?.project })) {
  const project = board?.project || {};
  const h = itemStaleAfterHours(project);
  return staleItems(board?.items, project, now).map(
    (it) => `stale: ${it.id} (${it.status}) has had no update for over ${h} h (last ${it.updatedAt})`,
  );
}

/** Blocked items that do not say what they wait on. A warning: boards without `waitingOn` stay valid. */
export function waitingWarnings(board) {
  return (Array.isArray(board?.items) ? board.items : [])
    .filter((it) => it && it.status === "blocked" && it.waitingOn == null)
    .map((it) => `blocked: ${it.id} has no waitingOn (say who or what it waits on, or the Waiting tab lists it as "no reason given")`);
}

function main(files) {
  if (!files.length) {
    console.error("usage: node scripts/check-refs.mjs <board.json> [more.json ...]");
    return 2;
  }
  let failed = false;
  for (const file of files) {
    let board;
    try {
      board = JSON.parse(readFileSync(file, "utf8"));
    } catch (err) {
      console.error(`${file}: cannot read as JSON (${err.message})`);
      return 2;
    }
    const problems = checkRefs(board);
    const stale = staleWarnings(board);
    if (stale.length) {
      console.log(`${file}: ${stale.length} stale open item${stale.length === 1 ? "" : "s"} (warning)`);
      for (const w of stale) console.log(`  - ${w}`);
    }
    const waits = waitingWarnings(board);
    if (waits.length) {
      console.log(`${file}: ${waits.length} blocked item${waits.length === 1 ? "" : "s"} without waitingOn (warning)`);
      for (const w of waits) console.log(`  - ${w}`);
    }
    if (problems.length) {
      failed = true;
      console.log(`${file}: ${problems.length} broken reference${problems.length === 1 ? "" : "s"}`);
      for (const p of problems) console.log(`  - ${p}`);
    } else {
      console.log(`${file}: references ok`);
    }
  }
  return failed ? 1 : 0;
}

// Compare real paths: run through a symlinked directory, argv[1] keeps the link while import.meta.url resolves it,
// and the check used to exit 0 without checking anything.
const isMain = () => {
  try {
    return Boolean(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
