// First-run coach marks. One flag for the whole UI, not per project.

import { h, icon } from "./h.js";
import { clearOnboarded, setOnboarded } from "./prefs.js";

export const TOUR_STEPS = [
  {
    id: "welcome",
    title: "Welcome to the board",
    body: "Agents publish questions, decisions and exact confirmations here. You decide. Skip anytime, or replay this from Sprint settings.",
    center: true,
    primary: "Start tour",
  },
  {
    id: "views",
    title: "Views",
    body: "Inbox is where work waits on you. Overview, Analytics, Who's doing what, Roadmap and Log are there for context.",
    hook: "views",
    sheet: "open",
  },
  {
    id: "search",
    title: "Search",
    body: "Jump to any item, issue or pull request. Press ⌘K or /. Type an id like DAT-7 or #137, then Enter.",
    hook: "search",
    mobile: "search-mobile",
    sheet: "close",
  },
  {
    id: "list",
    title: "The list",
    body: "Each row is one ask. j and k move, Enter opens. Open is yours. Waiting is in someone else's court, grouped by who. Resolved is done.",
    hook: "list",
    go: "inbox",
    sheet: "close",
  },
  {
    id: "detail",
    title: "Item detail",
    body: "The reading pane is the ask: what it is, who filed it, and what is expected of you.",
    hook: "detail",
    go: "item",
    sheet: "close",
  },
  {
    id: "confirm",
    title: "Exact confirmation",
    body: "Confirm as is stores a copy of this object in this browser. It stays valid only while the object does not change. Not yet leaves it open.",
    hook: "confirm",
    go: "confirm",
    sheet: "close",
  },
  {
    id: "attachments",
    title: "Attachments",
    body: "The paperclip adds a file for the agent. It stays in this browser and goes out when you send your answers.",
    hook: "attachments",
    go: "item",
    sheet: "close",
  },
  {
    id: "send",
    title: "Send answers to agent",
    body: "This copies your confirmations, answers, notes and files. Agents cannot read this browser. This is how they receive what you decided.",
    hook: "send",
    mobile: "send-mobile",
    sheet: "close",
  },
  {
    id: "analytics",
    title: "Analytics",
    body: "Pull requests, commits and your decisions, by lane and by hour. Agents fill repoActivity. You only read it.",
    hook: "analytics",
    go: "analytics",
    sheet: "close",
  },
  {
    id: "settings",
    title: "Settings",
    body: "Sprint length and the key date live here. Replay this tour, or clear local decisions, under Local data. The board file is not edited.",
    hook: "settings",
    go: "settings",
    sheet: "close",
  },
  {
    id: "done",
    title: "You are set",
    body: "When something needs you, it lands in Inbox and on Overview. Replay this tour anytime from Sprint settings.",
    center: true,
    primary: "Done",
  },
];

/** Next index in `dir` (+1 / -1). `steps.length` means finish. Going back from 0 stays put. */
export function nextIndex(steps, index, dir) {
  const next = index + dir;
  if (next >= steps.length) return steps.length;
  if (next < 0) return index;
  return next;
}

let tour = null;
let hooks = null;

export function isTourOpen() {
  return Boolean(tour);
}

export function bindTour(api) {
  hooks = api;
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("resize", () => tour && measure({ keepFocus: true }));
  document.addEventListener("scroll", () => tour && measure({ keepFocus: true }), true);
}

export function startTour() {
  if (!hooks) return;
  hooks.closePalette?.();
  hooks.closeKeys?.();
  tour = { index: 0, hops: 0, returnFocus: document.activeElement };
  enter(0);
}

export function replayTour() {
  clearOnboarded();
  startTour();
}

function finish() {
  setOnboarded();
  try {
    hooks?.onFinish?.();
  } catch {
    /* the browser flags above still remember it */
  }
  const back = tour?.returnFocus;
  tour = null;
  document.getElementById("tour")?.remove();
  if (back && back.isConnected && typeof back.focus === "function") back.focus();
  else hooks?.focusMain?.();
}

function enter(index) {
  if (!tour) return;
  tour.index = index;
  const step = TOUR_STEPS[index];
  const before = location.hash;
  prepare(step);
  if (location.hash === before) measure({ scroll: true });
}

function prepare(step) {
  const ctx = hooks.ctx();
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  if (step.sheet === "open" && narrow) hooks.sheet(true);
  if (step.sheet === "close") hooks.sheet(false);
  let hash = null;
  if (step.go === "inbox") hash = ctx.href("inbox", null, { lane: null, tab: null });
  if (step.go === "item" || step.go === "confirm") {
    const it = pickItem(ctx, step.go);
    if (it) hash = ctx.href("inbox", it.id, { lane: null, tab: null });
  }
  if (step.go === "analytics") hash = ctx.href("analytics", null, { lane: null, tab: null });
  if (step.go === "settings") hash = ctx.href("settings", null, { lane: null, tab: null });
  if (hash && location.hash !== hash) location.hash = hash;
}

function pickItem(ctx, go) {
  const items = ctx.sprintItems || [];
  if (go === "confirm") {
    return items.find((it) => it.kind === "confirm" && ctx.turn(it) === "you")
      || items.find((it) => it.kind === "confirm")
      || null;
  }
  return items.find((it) => ctx.turn(it) === "you") || items[0] || null;
}

/** Reposition after a render the tour itself caused. */
export function tourAfterRender() {
  if (tour) measure({ scroll: true });
}

export function measure(opts = {}) {
  if (!tour) return;
  const step = TOUR_STEPS[tour.index];
  if (!step) return finish();
  let rect = null;
  if (!step.center) {
    rect = locate(step, Boolean(opts.scroll));
    if (!rect) {
      if (opts.keepFocus) return;
      return skipAuto(1);
    }
  }
  if (opts.keepFocus && tour.placed === tour.index && sameRect(tour.rect, rect)) return;
  tour.placed = tour.index;
  tour.rect = rect;
  draw(step, rect, opts);
}

function skipAuto(dir) {
  tour.hops += 1;
  if (tour.hops > TOUR_STEPS.length) return finish();
  const next = tour.index + dir;
  if (next >= TOUR_STEPS.length) return finish();
  if (next < 0) return;
  enter(next);
}

function locate(step, scroll) {
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  const names = [];
  if (narrow && step.mobile) names.push(step.mobile);
  if (step.hook) names.push(step.hook);
  if (step.mobile) names.push(step.mobile);
  const seen = new Set();
  for (const name of names) {
    if (seen.has(name)) continue;
    seen.add(name);
    const el = document.querySelector(`[data-tour="${name}"]`);
    if (!el) continue;
    if (scroll) bringIntoView(el);
    const rect = visibleRect(el);
    if (rect) return rect;
  }
  return null;
}

function bringIntoView(el) {
  const r = el.getBoundingClientRect();
  const inView = r.width >= 2 && r.height >= 2 && r.bottom > 8 && r.top < window.innerHeight - 8 && r.left < window.innerWidth && r.right > 0;
  if (!inView) el.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function sameRect(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a.top - b.top) < 2 && Math.abs(a.left - b.left) < 2 && Math.abs(a.width - b.width) < 2 && Math.abs(a.height - b.height) < 2;
}

function visibleRect(el) {
  const r = el.getBoundingClientRect();
  const top = Math.max(r.top, 0);
  const left = Math.max(r.left, 0);
  const bottom = Math.min(r.bottom, window.innerHeight);
  const right = Math.min(r.right, window.innerWidth);
  if (right - left < 2 || bottom - top < 2) return null;
  return { top, left, width: right - left, height: bottom - top };
}

function draw(step, rect, opts) {
  tour.hops = 0;
  const root = ensureRoot();
  const focused = opts.keepFocus ? document.activeElement?.getAttribute?.("data-tour-act") : null;
  const pad = 6;
  root.replaceChildren();
  if (!rect) {
    root.append(h("div.tour-shade", null));
  } else {
    const hole = {
      top: rect.top - pad,
      left: rect.left - pad,
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    };
    root.append(h("div.tour-hole", { style: holeStyle(hole) }));
    for (const band of bands(hole)) root.append(h("div.tour-band", { style: band }));
  }
  const last = tour.index === TOUR_STEPS.length - 1;
  const primary = step.primary || "Next";
  const card = h(
    "div.tour-card",
    { role: "dialog", "aria-modal": "true", "aria-labelledby": "tour-title", "aria-describedby": "tour-body" },
    h("button.tour-x", { type: "button", "data-tour-act": "close", "aria-label": "Skip tour", onclick: finish }, icon("close")),
    h("p.tour-k", null, `${tour.index + 1} of ${TOUR_STEPS.length}`),
    h("h2", { id: "tour-title" }, step.title),
    h("p", { id: "tour-body" }, step.body),
    h(
      "div.tour-actions",
      null,
      h("button.btn.ghost", { type: "button", "data-tour-act": "skip", onclick: finish }, "Skip"),
      h("span.sp", null),
      h("button.btn", { type: "button", "data-tour-act": "back", disabled: tour.index === 0, onclick: () => userMove(-1) }, "Back"),
      h("button.btn.sig", { type: "button", "data-tour-act": "next", "data-tour-next": "1", onclick: () => (last ? finish() : userMove(1)) }, primary),
    ),
  );
  root.append(card);
  placeCard(card, rect);
  const restore = focused && card.querySelector(`[data-tour-act="${focused}"]`);
  if (restore && !restore.disabled) restore.focus({ preventScroll: true });
  else if (!opts.keepFocus) card.querySelector("[data-tour-next]")?.focus({ preventScroll: true });
  hooks.announce?.(step.title);
}

function userMove(dir) {
  if (!tour) return;
  tour.hops = 0;
  const next = nextIndex(TOUR_STEPS, tour.index, dir);
  if (next === tour.index) return;
  if (next >= TOUR_STEPS.length) return finish();
  enter(next);
}

function ensureRoot() {
  let root = document.getElementById("tour");
  if (!root) {
    root = h("div", { id: "tour" });
    document.body.append(root);
  }
  return root;
}

function holeStyle(hole) {
  return { top: `${hole.top}px`, left: `${hole.left}px`, width: `${hole.width}px`, height: `${hole.height}px` };
}

function bands(hole) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const right = hole.left + hole.width;
  const bottom = hole.top + hole.height;
  return [
    { top: "0px", left: "0px", width: `${vw}px`, height: `${Math.max(0, hole.top)}px` },
    { top: `${hole.top}px`, left: "0px", width: `${Math.max(0, hole.left)}px`, height: `${Math.max(0, hole.height)}px` },
    { top: `${hole.top}px`, left: `${right}px`, width: `${Math.max(0, vw - right)}px`, height: `${Math.max(0, hole.height)}px` },
    { top: `${bottom}px`, left: "0px", width: `${vw}px`, height: `${Math.max(0, vh - bottom)}px` },
  ];
}

function placeCard(card, rect) {
  const narrow = window.matchMedia("(max-width: 900px)").matches;
  const margin = 16;
  const width = Math.min(320, window.innerWidth - margin * 2);
  card.style.width = `${width}px`;
  if (!rect) {
    card.style.top = "50%";
    card.style.left = "50%";
    card.style.transform = "translate(-50%, -50%)";
    return;
  }
  card.style.transform = "none";
  const height = card.offsetHeight || 200;
  const gap = 12;
  let top = rect.top + rect.height + gap;
  let left = Math.min(Math.max(margin, rect.left), window.innerWidth - width - margin);
  const minTop = narrow ? 60 : margin;
  if (top + height > window.innerHeight - margin) top = rect.top - gap - height;
  if (top < minTop) {
    top = Math.max(minTop, Math.min(rect.top, window.innerHeight - height - margin));
    left = rect.left + rect.width + gap;
    if (left + width > window.innerWidth - margin) left = rect.left - gap - width;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
  }
  top = Math.max(minTop, Math.min(top, window.innerHeight - height - margin));
  card.style.top = `${top}px`;
  card.style.left = `${left}px`;
}

function onKey(e) {
  if (!tour) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    finish();
    return;
  }
  if (e.key === "ArrowRight" || e.key === "Enter") {
    e.preventDefault();
    e.stopPropagation();
    if (tour.index === TOUR_STEPS.length - 1) finish();
    else userMove(1);
    return;
  }
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    e.stopPropagation();
    userMove(-1);
    return;
  }
  if (e.key === "Tab") {
    const card = document.querySelector(".tour-card");
    const items = [...(card?.querySelectorAll("button:not(:disabled)") || [])];
    e.preventDefault();
    e.stopPropagation();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : i < 0 || i >= items.length - 1 ? 0 : i + 1;
    items[next].focus();
    return;
  }
  if (!e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    e.stopPropagation();
  }
}
