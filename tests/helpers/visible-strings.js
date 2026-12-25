// Finds string literals in src/ that reach the screen without going through i18n.
import { readdirSync, readFileSync } from "node:fs";
import { lex } from "./lex.js";

const PROPS = /^(title|aria-label|ariaLabel|aria-description|aria-roledescription|aria-valuetext|placeholder|alt|label|text|reason|message|hint|body|lead|empty|note|summary|heading|caption)$/;
const ASSIGNS = /^(textContent|innerText|title|placeholder|alt|ariaLabel)$/;
const TRANSLATORS = new Set(["t", "tn", "tx", "tc", "translate"]);
const NOT_TEXT = /^[a-z0-9_.#:\-/]+$/; // ids, classes, keys, paths

export function visibleStrings(source) {
  const tokens = lex(source);
  const stack = [];
  const found = [];
  tokens.forEach((x, i) => {
    if (x.type === "p" && /^[([{]$/.test(x.v)) {
      const prev = tokens[i - 1];
      stack.push({ o: x.v, call: x.v === "(" && prev?.type === "id" ? prev.v : null, arg: 0 });
      return;
    }
    if (x.type === "p" && /^[)\]}]$/.test(x.v)) return void stack.pop();
    if (x.type === "p" && x.v === "," && stack.length) return void (stack.at(-1).arg += 1);
    if (x.type !== "str") return;
    const text = x.v.replace(/\{\}/g, "");
    if (!/\p{L}{2,}/u.test(text)) return;
    const prev = tokens[i - 1];
    const before = tokens[i - 2];
    const next = tokens[i + 1];
    if (/^(===|!==|==|!=)$/.test(prev?.v) || /^(===|!==|==|!=)$/.test(next?.v)) return;
    const top = stack.at(-1);
    if (top?.o === "(" && TRANSLATORS.has(top.call)) return;
    const prop = prev?.v === ":" && PROPS.test(before?.v);
    const assign = prev?.v === "=" && ASSIGNS.test(before?.v);
    // A child of h(), directly or inside an array literal of children.
    let at = stack.length - 1;
    while (at >= 0 && stack[at].o === "[") at -= 1;
    const frame = stack[at];
    const child = frame?.o === "(" && frame.call === "h" && frame.arg >= 2;
    // A sentence-like literal anywhere: a capital first letter and a second word.
    const sentence = /^\p{Lu}\p{Ll}*[’']?\p{Ll}* +\p{L}/u.test(text);
    if (!(sentence || ((prop || assign || child) && !NOT_TEXT.test(x.v)))) return;
    found.push({ text: x.v, line: source.slice(0, x.a).split("\n").length });
  });
  return found;
}

export function scanSources(srcDir) {
  const files = [...readdirSync(srcDir), ...readdirSync(`${srcDir}/views`).map((f) => `views/${f}`)];
  return files
    .filter((f) => f.endsWith(".js") && f !== "i18n.js")
    .flatMap((file) => visibleStrings(readFileSync(`${srcDir}/${file}`, "utf8")).map((hit) => ({ file, ...hit })));
}

/** Lines of translator calls that run at import time, before the board locale is known. */
export function eagerTranslations(source) {
  const tokens = lex(source);
  const stack = []; // open brackets; `fn` marks a function body
  const hits = [];
  let deferred = false; // an arrow or `function` seen in the current top-level statement
  tokens.forEach((x, i) => {
    const prev = tokens[i - 1];
    if (x.type === "id" && !stack.length && /^(const|let|export|function|class|import)$/.test(x.v) && prev?.v !== "export") deferred = false;
    if (x.v === "=>" || (x.type === "id" && x.v === "function")) deferred = true;
    if (x.type === "p" && /^[([{]$/.test(x.v)) return void stack.push({ fn: x.v === "{" && (prev?.v === ")" || prev?.v === "=>") });
    if (x.type === "p" && /^[)\]}]$/.test(x.v)) return void stack.pop();
    if (x.type !== "id" || !TRANSLATORS.has(x.v) || tokens[i + 1]?.v !== "(") return;
    if (prev?.v === "function" || prev?.v === ".") return;
    if (!deferred && !stack.some((frame) => frame.fn)) hits.push(source.slice(0, x.a).split("\n").length);
  });
  return hits;
}
