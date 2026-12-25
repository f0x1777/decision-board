#!/usr/bin/env node
// Reports open cards, questions and packages whose text is not written in the board locale.
// Node built-ins only, no network. When the language cannot be told, it says nothing.
//
//   node scripts/check-locale.mjs <board.json> [--baseline <file>] [--init-baseline | --update-baseline]
//
// Exit: 0 clean, 1 findings, 2 wrong use or unreadable input.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Common words that belong to one language only. Words the two share ("no", "a", "me", "has", "son")
// and engineering terms used in both ("merge", "deploy", "review") are left out on purpose.
const WORDS = {
  en: new Set(
    ("the and of to is are was were be been being with for this that these those not will would can could should must " +
      "from by on when after before while which what who how why if then than only its your their our we you they it " +
      "an at or but so because into onto over under without within until each every all any some more most new now " +
      "still already yet again also just does did doing done have had needs need waiting wait ready missing keep " +
      "make makes use uses using do one two both same other next first last there here where whether").split(" "),
  ),
  es: new Set(
    ("el la los las de del que y en un una unos unas con para por se es al lo su sus como más pero sin ya esta este " +
      "esto estos estas cuando hasta si qué cómo porque donde dónde desde entre sobre antes después según cada todo " +
      "toda todos todas otro otra mismo misma falta faltan hay queda quedan está están ser estar fue puede pueden debe " +
      "deben tiene tienen hace hacer solo sólo también aún todavía ahora luego mientras aunque ni le les nos vos usted " +
      "tu tus quién cuál nada algo muy así").split(" "),
  ),
};

const MIN_HITS = 3; // distinct-language words a sentence needs before it is judged

// Short words that also live inside names ("Municipalidad de la Costa", "Bank of the West").
const PARTICLES = new Set(["de", "la", "del", "el", "los", "las", "y", "the", "of", "and"]);

/** Blanks what says nothing about the author's language. The length is kept, so offsets still match. */
export function mask(text) {
  const blank = (match) => match.replace(/[^\n]/g, " ");
  return String(text)
    .replace(/```[\s\S]*?```|`[^`]*`/g, blank)
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|‘[^’\n]*’/g, blank)
    .replace(/(?<=^|[\s([])'[^'\n]+'(?=$|[\s).,;:\]!?])/g, blank)
    .replace(/\[[^\]]*\]\([^)]*\)/g, blank)
    .replace(/\b(?:https?:\/\/|www\.)\S+/g, blank)
    // Anything with a digit, slash, underscore, inner dot, @, # or = is an identifier, path or version.
    .replace(/\S*(?:[0-9_/\\@#=<>{}]|\p{L}\.\p{L}|\p{Ll}\p{Lu}|--)\S*/gu, blank);
}

function judge(segment, locale) {
  const other = locale === "es" ? "en" : "es";
  // Capitalized words after the first are likely names ("The Guardian", "La Nación").
  const words = (segment.match(/\p{L}+(?:['’]\p{L}+)?/gu) || []).filter((w, i) => i === 0 || !/^\p{Lu}/u.test(w)).map((w) => w.toLowerCase());
  const foreign = words.filter((w) => WORDS[other].has(w));
  let own = words.filter((w) => WORDS[locale].has(w)).length;
  if (locale === "es") own += words.filter((w) => !WORDS.es.has(w) && /[áéíóúñ]/.test(w)).length;
  // Two words are enough only when nothing speaks for the board locale and they are not just name particles.
  if (own === 0) return foreign.length >= 3 || (foreign.length === 2 && foreign.some((w) => !PARTICLES.has(w)));
  return foreign.length >= 3 && foreign.length >= 3 * own + 1;
}

/** The first sentence written in the other language, as authored, or null when none can be told. */
export function otherLanguage(text, locale) {
  if (typeof text !== "string") return null;
  const masked = mask(text);
  let from = 0;
  for (const cut of [...masked.matchAll(/(?<=[.!?;])\s+|\n+| [—–|·] /g), { index: masked.length, 0: "" }]) {
    if (judge(masked.slice(from, cut.index), locale)) return text.slice(from, cut.index).replace(/\s+/g, " ").trim();
    from = cut.index + cut[0].length;
  }
  return null;
}

const CLOSED = new Set(["done", "cancelled"]);

/** [{ id, field, text }] for every human-readable string of the open board. Link titles are left out. */
export function fields(board) {
  const out = [];
  const add = (id, field, text) => typeof text === "string" && text && out.push({ id, field, text });
  const items = new Map((board.items || []).map((it) => [it.id, it]));
  const open = (itemId) => !CLOSED.has(items.get(itemId)?.status);
  for (const it of board.items || []) {
    if (CLOSED.has(it.status)) continue;
    for (const key of ["title", "summary", "lede", "doneWhen", "rigorNote", "modelWhy", "exclusive"]) add(it.id, key, it[key]);
    add(it.id, "action.text", it.action?.text);
    add(it.id, "action.where", it.action?.where);
    (it.steps || []).forEach((step, i) => add(it.id, `steps.${i}.label`, step?.label));
    add(it.id, "waitingOn.note", it.waitingOn?.note);
    add(it.id, "recommendation.reason", it.recommendation?.reason);
    add(it.id, "recommendation.option", it.recommendation?.option);
  }
  for (const q of board.questions || []) {
    if (!open(q.item)) continue;
    add(q.id, "prompt", q.prompt);
    (q.options || []).forEach((option) => {
      for (const key of ["label", "detail", "description", "consequence"]) add(q.id, `options.${option?.id}.${key}`, option?.[key]);
    });
  }
  for (const p of board.packages || []) {
    if (!open(p.item)) continue;
    for (const key of ["what", "changes", "irreversible", "undo", "plain", "policy"]) add(p.id, key, p[key]);
  }
  return out;
}

export function localeOf(board) {
  const base = String(board?.project?.locale || "en").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es" : "en";
}

/** A finding's baseline key. It carries a hash of the text, so an edited field is checked again. */
const keyOf = (f) => `${f.id} ${f.field} ${createHash("sha256").update(f.text).digest("hex").slice(0, 12)}`;

export function check(board) {
  const locale = localeOf(board);
  return fields(board).flatMap((f) => {
    const found = otherLanguage(f.text, locale);
    return found ? [{ id: f.id, field: f.field, key: keyOf(f), excerpt: found.length > 80 ? `${found.slice(0, 77)}...` : found }] : [];
  });
}

export function run(argv, log = console.log, err = console.error) {
  const args = [...argv];
  const flag = (name) => args.includes(name) && Boolean(args.splice(args.indexOf(name), 1));
  const init = flag("--init-baseline");
  const update = flag("--update-baseline");
  let baselinePath = null;
  const at = args.indexOf("--baseline");
  if (at >= 0) [, baselinePath] = args.splice(at, 2);
  const usage = "usage: check-locale.mjs <board.json> [--baseline <file>] [--init-baseline | --update-baseline]";
  if (args.length !== 1 || args[0].startsWith("--") || (at >= 0 && !baselinePath) || ((init || update) && !baselinePath) || (init && update)) return void err(usage) ?? 2;

  let board;
  let baseline = null;
  try {
    board = JSON.parse(readFileSync(args[0], "utf8"));
    if (baselinePath && !init) baseline = new Set(JSON.parse(readFileSync(baselinePath, "utf8")).entries);
  } catch (error) {
    err(`check-locale: ${error.message}`);
    return 2;
  }
  const found = check(board);
  if (init) {
    if (existsSync(baselinePath)) {
      err(`check-locale: ${baselinePath} already exists. A baseline only shrinks; use --update-baseline.`);
      return 2;
    }
    writeFileSync(baselinePath, `${JSON.stringify({ version: 1, entries: found.map((f) => f.key).sort() }, null, 2)}\n`);
    log(`check-locale: baseline written with ${found.length} entries.`);
    return 0;
  }
  const fresh = baseline ? found.filter((f) => !baseline.has(f.key)) : found;
  if (update) {
    const kept = found.filter((f) => baseline.has(f.key)).map((f) => f.key).sort();
    writeFileSync(baselinePath, `${JSON.stringify({ version: 1, entries: kept }, null, 2)}\n`);
    log(`check-locale: baseline has ${kept.length} entries (was ${baseline.size}).`);
  }
  for (const f of fresh) log(`${f.id}\t${f.field}\t${f.excerpt}`);
  const stale = baseline ? baseline.size - (found.length - fresh.length) : 0;
  const note = stale && !update ? `, ${stale} baseline entries fixed (--update-baseline removes them)` : "";
  log(`check-locale: board locale ${localeOf(board)}, ${fresh.length} findings${baseline ? `, ${found.length - fresh.length} in the baseline` : ""}${note}.`);
  return fresh.length ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2));
}
