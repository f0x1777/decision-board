// Tiny DOM helpers. Strings always become text nodes, never markup,
// because board data can be written by agents.

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * h("a.item", { href, onclick, aria: { current: "true" } }, "text", child)
 * - tag may carry classes: "div.card.c-hero"
 * - props: class, style (object or string), dataset, aria, on* handlers,
 *   boolean attributes, and anything else as an attribute.
 */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  apply(el, props);
  append(el, children);
  return el;
}

function apply(el, props) {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = [el.className, v].filter(Boolean).join(" ");
    else if (k === "style") {
      if (typeof v === "string") el.setAttribute("style", v);
      else for (const [sk, sv] of Object.entries(v)) sk.startsWith("--") ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    } else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k === "aria") for (const [ak, av] of Object.entries(v)) av != null && el.setAttribute(`aria-${ak}`, String(av));
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = Boolean(v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, String(v));
  }
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === "") continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---------- icons ----------
// Static path data only. Each entry is a list of [element, attributes].

const ICONS = {
  search: [["circle", { cx: 11, cy: 11, r: 6 }], ["path", { d: "m20 20-4.2-4.2" }]],
  inbox: [["path", { d: "M4 13h4l2 3h4l2-3h4" }], ["path", { d: "M5.5 6.5 4 13v5h16v-5l-1.5-6.5A2 2 0 0 0 16.6 5H7.4a2 2 0 0 0-1.9 1.5Z" }]],
  layers: [["rect", { x: 7, y: 7, width: 12, height: 12, rx: 2 }], ["path", { d: "M5 15V5h10" }]],
  overview: [["rect", { x: 4, y: 4, width: 7, height: 9, rx: 1.5 }], ["rect", { x: 13, y: 4, width: 7, height: 5, rx: 1.5 }], ["rect", { x: 13, y: 11, width: 7, height: 9, rx: 1.5 }], ["rect", { x: 4, y: 15, width: 7, height: 5, rx: 1.5 }]],
  analytics: [["path", { d: "M4 19V5" }], ["path", { d: "M4 19h16" }], ["path", { d: "M8 16v-4" }], ["path", { d: "M12 16V8" }], ["path", { d: "M16 16v-2" }]],
  team: [["circle", { cx: 9, cy: 8, r: 3 }], ["path", { d: "M3.5 19a5.5 5.5 0 0 1 11 0" }], ["circle", { cx: 17, cy: 9, r: 2.4 }], ["path", { d: "M15.5 14.2A4.5 4.5 0 0 1 21 18.5" }]],
  roadmap: [["path", { d: "M4 6h9M4 12h14M4 18h6" }], ["circle", { cx: 16, cy: 6, r: 1.6 }], ["circle", { cx: 13, cy: 18, r: 1.6 }]],
  reference: [["path", { d: "M6 4h10a2 2 0 0 1 2 2v14H8a2 2 0 0 1-2-2Z" }], ["path", { d: "M6 18a2 2 0 0 1 2-2h10" }], ["path", { d: "M10 8h5" }]],
  goals: [["circle", { cx: 12, cy: 12, r: 8 }], ["circle", { cx: 12, cy: 12, r: 4 }], ["circle", { cx: 12, cy: 12, r: 1, fill: "currentColor" }]],
  log: [["circle", { cx: 12, cy: 12, r: 8 }], ["path", { d: "M12 8v4l2.5 2" }]],
  settings: [["circle", { cx: 12, cy: 12, r: 3 }], ["path", { d: "M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2-1.2L14.2 3h-4.4l-.4 2.6a7 7 0 0 0-2 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2 1.2l.4 2.6h4.4l.4-2.6a7 7 0 0 0 2-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z" }]],
  confirm: [["path", { d: "M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6Z" }], ["path", { d: "m9 12 2 2 4-4" }]],
  decision: [["path", { d: "M6 4v5a4 4 0 0 0 4 4h8" }], ["path", { d: "m15 10 3 3-3 3" }], ["path", { d: "M6 20v-3" }]],
  you: [["circle", { cx: 12, cy: 8, r: 3.5 }], ["path", { d: "M5 20a7 7 0 0 1 14 0" }]],
  wait: [["circle", { cx: 12, cy: 12, r: 8, "stroke-dasharray": "3 3" }]],
  todo: [["circle", { cx: 12, cy: 12, r: 8, "stroke-dasharray": "3 3" }]],
  in_progress: [["circle", { cx: 12, cy: 12, r: 8 }], ["path", { d: "M12 4a8 8 0 0 1 0 16Z", fill: "currentColor" }]],
  in_review: [["circle", { cx: 12, cy: 12, r: 8 }], ["circle", { cx: 12, cy: 12, r: 3, fill: "currentColor" }]],
  blocked: [["circle", { cx: 12, cy: 12, r: 8 }], ["path", { d: "M8 12h8" }]],
  done: [["circle", { cx: 12, cy: 12, r: 8, fill: "currentColor" }], ["path", { d: "m8.5 12 2.5 2.5 4.5-5", stroke: "var(--panel)" }]],
  pr: [["circle", { cx: 6, cy: 6, r: 2 }], ["circle", { cx: 6, cy: 18, r: 2 }], ["circle", { cx: 18, cy: 18, r: 2 }], ["path", { d: "M6 8v8M18 16V9a3 3 0 0 0-3-3h-4" }], ["path", { d: "m13 4-2 2 2 2" }]],
  issue: [["circle", { cx: 12, cy: 12, r: 8 }], ["circle", { cx: 12, cy: 12, r: 1.5, fill: "currentColor" }]],
  out: [["path", { d: "M14 5h5v5" }], ["path", { d: "M19 5 11 13" }], ["path", { d: "M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4" }]],
  back: [["path", { d: "m14 6-6 6 6 6" }]],
  next: [["path", { d: "m10 6 6 6-6 6" }]],
  menu: [["path", { d: "M4 7h16M4 12h16M4 17h16" }]],
  close: [["path", { d: "M6 6l12 12M18 6 6 18" }]],
  copy: [["rect", { x: 8, y: 8, width: 12, height: 12, rx: 2 }], ["path", { d: "M4 16V6a2 2 0 0 1 2-2h10" }]],
  chevron: [["path", { d: "m7 10 5 5 5-5" }]],
  lock: [["rect", { x: 5, y: 11, width: 14, height: 9, rx: 2 }], ["path", { d: "M8 11V8a4 4 0 0 1 8 0v3" }]],
  clip: [["path", { d: "M16.5 7.5v8a4.5 4.5 0 0 1-9 0V8a3 3 0 0 1 6 0v7.5a1.5 1.5 0 0 1-3 0V9" }]],
  link: [["path", { d: "M10 13a5 5 0 0 0 7.54.54l2-2a5 5 0 0 0-7.07-7.07l-1.13 1.13" }], ["path", { d: "M14 11a5 5 0 0 0-7.54-.54l-2 2a5 5 0 0 0 7.07 7.07l1.13-1.13" }]],
  focus: [["path", { d: "M4 9V5h4" }], ["path", { d: "M16 5h4v4" }], ["path", { d: "M20 15v4h-4" }], ["path", { d: "M8 19H4v-4" }], ["circle", { cx: 12, cy: 12, r: 3 }]],
  check: [["path", { d: "m5 12 5 5L20 7" }]],
  linear: [["path", { d: "M5 19 19 5" }]],
};

export function icon(name, cls = "i") {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", cls);
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const [tag, attrs] of ICONS[name] || []) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  return svg;
}

/** Progress ring, 0..1 */
export function ring(fraction, color) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ring");
  svg.setAttribute("viewBox", "0 0 36 36");
  svg.setAttribute("aria-hidden", "true");
  const c = 2 * Math.PI * 15;
  const mk = (stroke, dash) => {
    const el = document.createElementNS(SVG_NS, "circle");
    for (const [k, v] of Object.entries({ cx: 18, cy: 18, r: 15, fill: "none", stroke, "stroke-width": 3, "stroke-linecap": "round", transform: "rotate(-90 18 18)" })) el.setAttribute(k, String(v));
    if (dash != null) el.setAttribute("stroke-dasharray", `${dash} ${c}`);
    return el;
  };
  svg.append(mk("var(--wash2)"));
  const f = Math.max(0, Math.min(1, fraction || 0));
  if (f > 0) svg.append(mk(color, f * c));
  return svg;
}
