// Current-vs-proposed comparisons on an item: validation, safe sources and the word diff.
// Pure: no DOM here. The view is src/views/compare.js.

export const MAX_COMPARISONS = 12;
export const MAX_COMPARE_TEXT = 4000;
export const VIEWPORTS = ["desktop", "mobile"];
const KINDS = ["text", "image", "html"];

// Plain ASCII only: no ":", "%", "?", "#", "\" or whitespace, so a URL parser
// cannot turn the string into a scheme or into an encoded "..".
const RELATIVE = /^compare\/[A-Za-z0-9._~@+/-]+$/;

const dotSegment = (path) => path.split(/[/\\]/).some((part) => /^(?:\.|%2e)(?:\.|%2e)$/i.test(part));

/** A relative path under compare/, or null. */
export function compareRelative(src) {
  return typeof src === "string" && RELATIVE.test(src) && !dotSegment(src) ? src : null;
}

/** An image source: a path under compare/ or an https URL. */
export function compareImageSrc(src) {
  if (compareRelative(src)) return src;
  if (typeof src !== "string" || !/^https:\/\//i.test(src) || /[\s\u0000-\u001f\\]/.test(src)) return null;
  if (dotSegment(src.split(/[?#]/)[0])) return null;
  try {
    return new URL(src).protocol === "https:" ? src : null;
  } catch {
    return null;
  }
}

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const short = (v, max) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : "");
const size = (v) => (Number.isInteger(v) && v > 0 && v <= 20000 ? v : null);

/** Thrown inside validation only; `key` is an i18n key. */
class Invalid extends Error {
  constructor(key, vars) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

function readSide(raw, kind, name) {
  if (raw === null) return null;
  if (!isObject(raw)) throw new Invalid("cmp.bad.side", { side: name });
  const side = {
    label: short(raw.label, 80),
    source: short(raw.source, 500),
    capturedAt: "",
  };
  if (raw.capturedAt != null) {
    const at = raw.capturedAt;
    if (typeof at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(at) || Number.isNaN(Date.parse(at))) throw new Invalid("cmp.bad.date", { side: name });
    side.capturedAt = at;
  }
  if (kind === "text") {
    if (!short(raw.text, MAX_COMPARE_TEXT)) throw new Invalid("cmp.bad.text", { side: name, max: MAX_COMPARE_TEXT });
    side.text = raw.text;
  } else if (kind === "html") {
    side.src = compareRelative(raw.src);
    if (!side.src) throw new Invalid("cmp.bad.html", { side: name });
  } else {
    const list = Array.isArray(raw.images) ? raw.images : [];
    if (!list.length || list.length > VIEWPORTS.length) throw new Invalid("cmp.bad.images", { side: name });
    side.images = {};
    for (const image of list) {
      if (!VIEWPORTS.includes(image?.viewport) || side.images[image.viewport]) throw new Invalid("cmp.bad.images", { side: name });
      const src = compareImageSrc(image.src);
      if (!src) throw new Invalid("cmp.bad.src", { side: name });
      side.images[image.viewport] = { src, width: size(image.width), height: size(image.height) };
    }
  }
  return side;
}

/** { ok: true, pair } or { ok: false, title, key, vars }. Never throws. */
export function validateComparison(spec, seen = new Set()) {
  const title = short(spec?.title, 140);
  try {
    if (!isObject(spec)) throw new Invalid("cmp.bad.object");
    const id = short(spec.id, 80);
    if (!id) throw new Invalid("cmp.bad.id");
    if (seen.has(id)) throw new Invalid("cmp.bad.duplicate", { id });
    seen.add(id);
    if (!title) throw new Invalid("cmp.bad.title");
    if (!KINDS.includes(spec.kind)) throw new Invalid("cmp.bad.kind");
    const current = readSide(spec.current, spec.kind, "current");
    const proposed = readSide(spec.proposed, spec.kind, "proposed");
    if (!current && !proposed) throw new Invalid("cmp.bad.bothNull");
    const question = typeof spec.question === "string" ? spec.question : "";
    return { ok: true, pair: { id, title, kind: spec.kind, current, proposed, question } };
  } catch (err) {
    if (!(err instanceof Invalid)) return { ok: false, title, key: "cmp.bad.object" };
    return { ok: false, title, key: err.key, vars: err.vars };
  }
}

/**
 * Every entry of `item.comparisons`, validated. Entries past the cap are reported, not dropped silently.
 * With the board's `questions`, a pair linking another item's question is invalid: it must not answer it.
 */
export function readComparisons(item, questions = []) {
  const list = Array.isArray(item?.comparisons) ? item.comparisons : [];
  const seen = new Set();
  const out = list.slice(0, MAX_COMPARISONS).map((spec) => {
    const entry = validateComparison(spec, seen);
    const q = entry.ok && entry.pair.question ? questions.find((x) => x?.id === entry.pair.question) : null;
    if (!q || q.item === item.id) return entry;
    return { ok: false, title: entry.pair.title, key: "cmp.bad.foreign", vars: { id: q.id, item: q.item } };
  });
  if (list.length > MAX_COMPARISONS) out.push({ ok: false, title: "", key: "cmp.bad.tooMany", vars: { max: MAX_COMPARISONS, n: list.length } });
  return out;
}

const TOKEN = /\s+|[\p{L}\p{M}\p{N}_'’]+|[^\s\p{L}\p{M}\p{N}_'’]/gu;

/**
 * Word-level diff as [{ type: "same" | "del" | "ins", text }]. Within one
 * changed stretch every removal comes before every addition, so a rewritten
 * phrase reads as one phrase rather than alternating words.
 */
export function diffWords(before, after) {
  const a = String(before).match(TOKEN) || [];
  const b = String(after).match(TOKEN) || [];
  const width = b.length + 1;
  const lcs = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i * width + j] = a[i] === b[j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }
  const out = [];
  let del = "";
  let ins = "";
  let same = "";
  const flushChange = () => {
    if (del) out.push({ type: "del", text: del });
    if (ins) out.push({ type: "ins", text: ins });
    del = "";
    ins = "";
  };
  const flushSame = () => {
    if (same) out.push({ type: "same", text: same });
    same = "";
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      // A space between two changed words belongs to the change, on both sides.
      if ((del || ins) && /^\s+$/.test(a[i]) && !(i + 1 < a.length && a[i + 1] === b[j + 1])) {
        del += a[i];
        ins += b[j];
      } else {
        flushChange();
        same += a[i];
      }
      i += 1;
      j += 1;
    } else {
      flushSame();
      if (j >= b.length || (i < a.length && lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) del += a[i++];
      else ins += b[j++];
    }
  }
  flushChange();
  flushSame();
  return out;
}
