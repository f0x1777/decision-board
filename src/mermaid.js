// Optional Mermaid drawing. The source is always text first.
// A pinned CDN script loads only when Sprint settings allow it, the host
// can make a network request, and the figure is on screen. Any failure
// leaves the copyable code block in place.

import { t } from "./i18n.js";
import { h } from "./h.js";
import { mermaidChoice } from "./prefs.js";

const MERMAID_SRC = "https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.min.js";
const TIMEOUT_MS = 4000;

let loadPromise = null;
let loadFailed = false;
const watchers = new WeakMap();

export function mermaidHostAllowsNetwork() {
  try {
    if (typeof location === "undefined") return false;
    if (location.protocol !== "http:" && location.protocol !== "https:") return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    return true;
  } catch {
    return false;
  }
}

export function mermaidDefaultOn() {
  try {
    return document.documentElement.getAttribute("data-mermaid-default") === "on";
  } catch {
    return false;
  }
}

/** True only when this host may load the CDN and the toggle resolves to on. */
export function mermaidRenderingEnabled() {
  if (!mermaidHostAllowsNetwork()) return false;
  const choice = mermaidChoice();
  if (choice === "off") return false;
  if (choice === "on") return true;
  return mermaidDefaultOn();
}

function copyButton(text) {
  let btn;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = t("s.mermaid.copied");
    } catch {
      btn.textContent = t("s.mermaid.copyFailed");
    }
    setTimeout(() => {
      btn.textContent = t("s.mermaid.copy");
    }, 1600);
  };
  btn = h("button.copy", { type: "button", onclick: copy, "aria-label": t("s.mermaid.copyDiagramSource") }, t("s.mermaid.copy"));
  return btn;
}

function sourceBlock(text) {
  return h("div.mermaid-code", null, copyButton(text), h("pre.mermaid-src", null, h("code", null, text)));
}

function adoptSvg(markup) {
  if (typeof markup !== "string" || !markup.includes("<svg")) return null;
  const doc = new DOMParser().parseFromString(markup, "image/svg+xml");
  const root = doc.documentElement;
  if (!root || root.localName !== "svg") return null;
  if (root.querySelector("parsererror")) return null;
  const svg = document.importNode(root, true);
  svg.querySelectorAll("script").forEach((node) => node.remove());
  for (const el of svg.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim().toLowerCase();
      if (name.startsWith("on") || value.startsWith("javascript:")) el.removeAttribute(attr.name);
    }
  }
  svg.setAttribute("role", "img");
  return svg;
}

function loadMermaid() {
  if (loadFailed) return Promise.reject(new Error("unavailable"));
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    let settled = false;
    const done = (ok, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(value);
      else reject(value);
    };
    const timer = setTimeout(() => done(false, new Error("timeout")), TIMEOUT_MS);
    const script = document.createElement("script");
    script.src = MERMAID_SRC;
    script.async = true;
    script.onload = () => {
      const api = globalThis.mermaid;
      if (!api || typeof api.initialize !== "function" || typeof api.render !== "function") done(false, new Error("api"));
      else done(true, api);
    };
    script.onerror = () => done(false, new Error("load"));
    document.head.appendChild(script);
  }).catch((err) => {
    loadFailed = true;
    loadPromise = null;
    throw err;
  });
  return loadPromise;
}

async function drawSvg(text) {
  const api = await loadMermaid();
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  const ready = api.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: dark ? "dark" : "default",
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif",
    flowchart: { htmlLabels: false },
  });
  if (ready && typeof ready.then === "function") await ready;
  const id = `mmd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const rendered = await api.render(id, text);
    const svg = adoptSvg(rendered && rendered.svg);
    if (!svg) throw new Error("svg");
    return svg;
  } finally {
    document.getElementById(id)?.remove();
  }
}

function showDrawing(figure, svg) {
  const view = figure.querySelector(".mermaid-view");
  if (!view) return;
  view.replaceChildren(svg);
  figure.classList.add("is-drawn");
  const unit = figure.querySelector(".visual-unit");
  if (unit) unit.remove();
}

function watch(figure, text) {
  watchers.get(figure)?.disconnect();
  watchers.delete(figure);
  if (!mermaidRenderingEnabled() || figure.classList.contains("is-drawn")) return;
  if (typeof IntersectionObserver !== "function") return;
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    watchers.delete(figure);
    attempt(figure, text);
  });
  watchers.set(figure, observer);
  observer.observe(figure);
}

function attempt(figure, text) {
  if (!mermaidRenderingEnabled() || !figure.isConnected) return;
  const ticket = Number(figure.dataset.mermaidTicket || 0) + 1;
  figure.dataset.mermaidTicket = String(ticket);
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
  }, TIMEOUT_MS);
  drawSvg(text).then(
    (svg) => {
      clearTimeout(timer);
      if (expired || !figure.isConnected) return;
      if (figure.dataset.mermaidTicket !== String(ticket)) return;
      if (!mermaidRenderingEnabled()) return;
      showDrawing(figure, svg);
    },
    () => {
      clearTimeout(timer);
    },
  );
}

export function refreshMermaid() {
  for (const figure of document.querySelectorAll(".mermaid-fallback")) {
    const text = figure.querySelector(".mermaid-src code")?.textContent || "";
    figure.classList.remove("is-drawn");
    figure.querySelector(".mermaid-view")?.replaceChildren();
    if (!figure.querySelector(".visual-unit")) {
      const caption = figure.querySelector(".visual-title");
      if (caption) caption.append(h("span.visual-unit", null, t("s.mermaid.notDrawn")));
    }
    if (text) watch(figure, text);
  }
}

export function renderMermaid(source) {
  if (typeof source !== "string" || !source.trim()) return null;
  const text = source.length > 8000 ? source.slice(0, 8000) : source;
  const figure = h(
    "figure.mermaid-fallback",
    null,
    h("figcaption.visual-title", null, t("s.mermaid.diagramSource"), h("span.visual-unit", null, t("s.mermaid.notDrawn"))),
    h("div.mermaid-view", { "aria-label": t("s.mermaid.mermaidDiagram") }),
    sourceBlock(text),
    h("details.mermaid-source", null, h("summary", null, t("s.mermaid.showSource")), sourceBlock(text)),
    h("p.visual-note", null, t("s.mermaid.mermaidIsShownAsText")),
  );
  queueMicrotask(() => watch(figure, text));
  return figure;
}
