import { h } from "./h.js";
import { renderVisuals } from "./visuals.js";

const DELAY_MS = 600;

/**
 * A floating card for a list row. Hover waits ~600ms. Keyboard focus shows it
 * at once. Hidden on leave, blur, Escape, and scroll. Touch (hover: none) never shows it.
 * The title and excerpt are text. The first visual, when the item has one, is
 * the same SVG the reading pane draws. Mermaid stays out of the card.
 */
export function bindHoverPreview(doc = document, resolveItem = () => null) {
  const visualHost = h("div.hover-visual", { hidden: true });
  const card = h(
    "div.hover-card",
    { hidden: true, role: "tooltip" },
    h("p.hover-title"),
    h("p.hover-excerpt"),
    h("p.hover-merge", { hidden: true }),
    h("p.hover-warn"),
    visualHost,
  );
  doc.body.append(card);
  const titleEl = card.querySelector(".hover-title");
  const bodyEl = card.querySelector(".hover-excerpt");
  const mergeEl = card.querySelector(".hover-merge");
  const warnEl = card.querySelector(".hover-warn");

  let timer = 0;
  let pending = null;
  let current = null;

  function allowed() {
    return !window.matchMedia("(hover: none)").matches;
  }

  function clearVisual() {
    visualHost.replaceChildren();
    visualHost.hidden = true;
  }

  function hide() {
    window.clearTimeout(timer);
    timer = 0;
    pending = null;
    current = null;
    card.hidden = true;
    clearVisual();
  }

  function place(el) {
    const r = el.getBoundingClientRect();
    const margin = 8;
    card.hidden = false;
    card.style.left = `${Math.round(r.left)}px`;
    card.style.top = `${Math.round(r.bottom + margin)}px`;
    const box = card.getBoundingClientRect();
    let left = r.left;
    let top = r.bottom + margin;
    if (top + box.height > window.innerHeight - margin) top = r.top - box.height - margin;
    if (top < margin) top = margin;
    if (left + box.width > window.innerWidth - margin) left = window.innerWidth - box.width - margin;
    if (left < margin) left = margin;
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  function show(el) {
    if (!allowed() || !el?.isConnected) return hide();
    const title = el.dataset.previewTitle || "";
    if (!title) return hide();
    titleEl.textContent = title;
    const body = el.dataset.previewBody || "";
    bodyEl.textContent = body;
    bodyEl.hidden = !body;
    const merge = el.dataset.previewMerge || "";
    mergeEl.textContent = merge;
    mergeEl.hidden = !merge;
    if (merge) mergeEl.dataset.kind = el.dataset.previewMergeKind || "";
    else delete mergeEl.dataset.kind;
    const warn = el.dataset.previewWarn || "";
    warnEl.textContent = warn;
    warnEl.hidden = !warn;
    clearVisual();
    const item = resolveItem(el.dataset.previewId || "");
    const first = item && Array.isArray(item.visuals) ? item.visuals[0] : null;
    const drawn = first ? renderVisuals([first], "hover") : null;
    if (drawn) {
      visualHost.hidden = false;
      visualHost.append(drawn);
    }
    current = el;
    pending = null;
    place(el);
  }

  function hostOf(node) {
    return node instanceof Element ? node.closest("[data-preview-title]") : null;
  }

  doc.addEventListener("mouseover", (e) => {
    const el = hostOf(e.target);
    if (!el || !allowed()) return;
    if (el === current || el === pending) return;
    window.clearTimeout(timer);
    pending = el;
    timer = window.setTimeout(() => {
      if (pending === el) show(el);
    }, DELAY_MS);
  });

  doc.addEventListener("mouseout", (e) => {
    const el = hostOf(e.target);
    if (!el) return;
    if (hostOf(e.relatedTarget) === el) return;
    if (pending === el) {
      window.clearTimeout(timer);
      pending = null;
    }
    if (current === el) hide();
  });

  doc.addEventListener("focusin", (e) => {
    const el = hostOf(e.target);
    if (!el) return;
    window.clearTimeout(timer);
    show(el);
  });

  doc.addEventListener("focusout", (e) => {
    const el = hostOf(e.target);
    if (!el) return;
    if (hostOf(e.relatedTarget) === el) return;
    if (current === el || pending === el) hide();
  });

  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide();
  });
  doc.addEventListener("scroll", hide, true);

  return { hide };
}
