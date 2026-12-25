// The current-vs-proposed view. Board strings become text nodes; sources were
// checked in ../compare.js. HTML previews only ever load in sandbox="" frames.

import { h } from "../h.js";
import { diffWords, readComparisons, VIEWPORTS } from "../compare.js";
import { explicitUrl, itemQuestions } from "../model.js";
import { t } from "../i18n.js";
import { relTimeEl } from "./common.js";
import { badge } from "../ui.js";

const FRAME = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 720 } };

/**
 * `renderQuestion(question)` draws the board's own answer card under the first
 * pair that links a question. Without it (focus mode) the pairs are read only.
 */
export function renderComparisons(ctx, item, renderQuestion) {
  const entries = readComparisons(item, ctx.state.questions);
  if (!entries.length) return null;
  const questions = new Map((ctx.state.questions || []).map((q) => [q.id, q]));
  const pairs = entries.filter((e) => e.ok).map((e) => e.pair);
  // Only pairs that ask a question on the board can be decided.
  const linked = pairs.filter((p) => questions.has(p.question));
  const decided = linked.filter((p) => questions.get(p.question).answer).length;
  const firstFor = new Map();
  return h(
    "section.cmp",
    { "aria-label": t("cmp.title") },
    h(
      "div.cmp-head",
      null,
      h("h3", null, t("cmp.title")),
      linked.length ? h("span.cmp-count", { dataset: { cmpCount: "" } }, t("cmp.decided", { done: decided, total: linked.length })) : null,
      decided < linked.length
        ? h("button.btn.ghost.cmp-next", { type: "button", onclick: (e) => e.currentTarget.closest(".cmp").querySelector("[data-cmp-open]")?.scrollIntoView({ block: "start" }) }, t("fx.cmp.next"))
        : null,
    ),
    h("p.cmp-lead", null, t("fx.cmp.lead")),
    entries.map((entry) => {
      if (!entry.ok) {
        return h(
          "article.cmp-pair.cmp-invalid",
          { dataset: { cmpInvalid: "" } },
          entry.title ? h("h4", null, entry.title) : null,
          h("p", null, `${t("cmp.invalid")} ${t(entry.key, entry.vars)}`),
        );
      }
      const pair = entry.pair;
      const q = pair.question ? questions.get(pair.question) : null;
      const first = q ? firstFor.get(q.id) : null;
      if (q && !first) firstFor.set(q.id, pair);
      let answer = null;
      if (pair.question && !q) answer = h("p.cmp-note", null, t("cmp.noQuestion", { id: pair.question }));
      else if (first) answer = h("p.cmp-note", null, t("cmp.sharedWith", { title: first.title }));
      else if (q && renderQuestion) answer = renderQuestion(q);
      return pairCard(ctx, item, pair, q, answer);
    }),
  );
}

/** True when a valid pair shows this item's question, so the page must not draw it twice. */
export function questionShownInPairs(item, state, questionId) {
  return Boolean(questionId) && itemQuestions(item, state).some((q) => q.id === questionId) && readComparisons(item, state.questions).some((e) => e.ok && e.pair.question === questionId);
}

function pairCard(ctx, item, pair, q, answer) {
  ctx.ui.compare ||= {};
  const view = (ctx.ui.compare[`${item.id}/${pair.id}`] ||= {});
  const flag = !pair.current ? t("cmp.new") : !pair.proposed ? t("cmp.removed") : null;
  const body = { text: textBody, image: imageBody, html: htmlBody }[pair.kind](ctx, pair, view);
  return h(
    "article.cmp-pair",
    { dataset: { cmpPair: pair.id, cmpKind: pair.kind, ...(q && !q.answer ? { cmpOpen: "" } : {}) } },
    h(
      "div.cmp-pair-head",
      null,
      h("h4", null, pair.title),
      flag ? h("span.pill.mut", { dataset: { cmpBadge: "" } }, flag) : null,
      q?.answer ? badge(t("cmp.answered"), "grn") : null,
    ),
    body,
    answer,
  );
}

/** A segmented control. Pressing a button stores the choice and calls `paint` without redrawing the page. */
function choice(label, options, view, key, paint) {
  const buttons = options.map(([value, text]) =>
    h(
      "button",
      {
        type: "button",
        dataset: { value },
        aria: { pressed: view[key] === value },
        onclick: () => {
          view[key] = value;
          for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.value === value));
          paint();
        },
      },
      text,
    ),
  );
  return h("div.cmp-seg", { role: "group", "aria-label": label }, buttons);
}

function sideHead(ctx, name, side) {
  if (!side) return h("header.cmp-side-h", null, h("b", null, t(`cmp.${name}`)));
  const url = explicitUrl(side.source);
  return h(
    "header.cmp-side-h",
    null,
    h("b", null, t(`cmp.${name}`), side.label ? ` · ${side.label}` : ""),
    side.source
      ? h("span.cmp-meta", null, `${t("cmp.source")}: `, url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, side.source) : side.source)
      : null,
    side.capturedAt ? h("span.cmp-meta", null, `${t("cmp.captured")}: `, relTimeEl(side.capturedAt, ctx, { abs: true })) : null,
  );
}

function columns(ctx, pair, content, cls = "") {
  return h(
    `div.cmp-cols${cls}`,
    null,
    ["current", "proposed"].map((name) => {
      const side = pair[name];
      return h(
        "div.cmp-side",
        { dataset: { cmpSide: name } },
        sideHead(ctx, name, side),
        side ? content(side, name) : h("p.cmp-empty", null, t(name === "current" ? "cmp.none.current" : "cmp.none.proposed")),
      );
    }),
  );
}

function textBody(ctx, pair, view) {
  const both = pair.current && pair.proposed;
  view.mode ||= "changes";
  const parts = both ? diffWords(pair.current.text, pair.proposed.text) : null;
  const host = h("div");
  const paint = () => {
    host.replaceChildren(
      columns(ctx, pair, (side, name) => {
        if (!parts || view.mode === "clean") return h("p.cmp-text", null, side.text);
        const own = name === "current" ? "del" : "ins";
        return h(
          "p.cmp-text",
          null,
          parts.filter((p) => p.type === "same" || p.type === own).map((p) => (p.type === "same" ? p.text : h(own, null, p.text))),
        );
      }),
    );
  };
  paint();
  return [
    both ? choice(t("cmp.textView"), [["changes", t("cmp.changes")], ["clean", t("cmp.clean")]], view, "mode", paint) : null,
    host,
  ];
}

function viewportChoice(view, available, paint) {
  if (available.length < 2) return null;
  return choice(t("cmp.viewport"), available.map((v) => [v, t(`cmp.${v}`)]), view, "viewport", paint);
}

function defaultViewport(view, available) {
  if (available.includes(view.viewport)) return;
  const narrow = globalThis.matchMedia?.("(max-width:600px)").matches;
  view.viewport = narrow && available.includes("mobile") ? "mobile" : available[0];
}

function picture(image, alt) {
  return h("img", { src: image.src, alt, width: image.width, height: image.height, referrerpolicy: "no-referrer" });
}

function openFull(image, caption) {
  const dialog = h(
    "dialog.cmp-full",
    { "aria-label": caption },
    h("div.cmp-full-bar", null, h("span", null, caption), h("button.btn", { type: "button", onclick: () => dialog.close() }, t("cmp.close"))),
    h("div.cmp-full-scroll", { tabindex: "0" }, picture(image, caption)),
  );
  dialog.addEventListener("close", () => dialog.remove());
  // Page shortcuts must not act on the item behind the dialog.
  dialog.addEventListener("keydown", (e) => e.stopPropagation());
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  document.body.append(dialog);
  dialog.showModal();
}

function imageBody(ctx, pair, view) {
  const sides = [pair.current, pair.proposed].filter(Boolean);
  const available = VIEWPORTS.filter((v) => sides.some((s) => s.images[v]));
  defaultViewport(view, available);
  view.mode ||= "side";
  view.split ??= 50;
  const host = h("div");
  const modes = h("div");
  const altFor = (name) => `${pair.title} · ${t(`cmp.${name}`)} · ${t(`cmp.${view.viewport}`)}`;

  const sideBySide = () =>
    columns(ctx, pair, (side, name) => {
      const image = side.images[view.viewport];
      if (!image) return h("p.cmp-empty", null, t("cmp.noCapture", { viewport: t(`cmp.${view.viewport}`) }));
      return h(
        "button.cmp-shot",
        { type: "button", "aria-label": `${t("cmp.full")}: ${altFor(name)}`, onclick: () => openFull(image, altFor(name)) },
        picture(image, altFor(name)),
      );
    });

  const overlay = () => {
    // Each layer is clipped to its own side of the divider, so a taller page never shows through a shorter one.
    const stage = h(
      "div.cmp-stage",
      null,
      ["current", "proposed"].map((name) => h(`div.cmp-layer.cmp-${name}`, null, picture(pair[name].images[view.viewport], altFor(name)))),
      h("i.cmp-divider", { "aria-hidden": "true" }),
    );
    const set = (value) => {
      view.split = Number(value);
      stage.style.setProperty("--split", `${view.split}%`);
    };
    set(view.split);
    return h(
      "div.cmp-overlay",
      null,
      h("div.cmp-ends", { "aria-hidden": "true" }, h("span", null, `◀ ${t("cmp.current")}`), h("span", null, `${t("cmp.proposed")} ▶`)),
      h("input.cmp-range", { type: "range", min: "0", max: "100", step: "1", value: String(view.split), "aria-label": t("cmp.slider"), oninput: (e) => set(e.target.value) }),
      stage,
      h("div.cmp-ends", null, sideHead(ctx, "current", pair.current), sideHead(ctx, "proposed", pair.proposed)),
    );
  };

  const paint = () => {
    const comparable = Boolean(pair.current?.images[view.viewport] && pair.proposed?.images[view.viewport]);
    modes.replaceChildren(comparable ? choice(t("cmp.imageView"), [["side", t("cmp.sideBySide")], ["overlay", t("cmp.overlay")]], view, "mode", draw) : "");
    draw();
  };
  const draw = () => {
    const comparable = Boolean(pair.current?.images[view.viewport] && pair.proposed?.images[view.viewport]);
    host.className = `cmp-${view.viewport}`;
    host.replaceChildren(comparable && view.mode === "overlay" ? overlay() : sideBySide());
  };
  paint();
  return [h("div.cmp-tools", null, viewportChoice(view, available, paint), modes), host];
}

/**
 * A new tab holding one sandboxed frame. Linking to the file itself would run
 * its scripts on the board's origin, next to the saved answers and tokens.
 */
function openPreview(src, title) {
  const tab = window.open("", "_blank");
  if (!tab) return;
  tab.opener = null;
  tab.document.title = title;
  tab.document.body.style.margin = "0";
  const frame = tab.document.createElement("iframe");
  frame.setAttribute("sandbox", "");
  frame.setAttribute("title", title);
  frame.setAttribute("style", "display:block;width:100vw;height:100vh;border:0");
  frame.setAttribute("src", new URL(src, location.href).href);
  tab.document.body.append(frame);
}

function preview(src, viewport, title) {
  const { width, height } = FRAME[viewport];
  const frame = h("iframe", { sandbox: "", src, title, width, height, referrerpolicy: "no-referrer" });
  const stage = h("div.cmp-frame", { style: { "--w": `${width}px`, "--h": `${height}px` } }, frame);
  // The page is laid out at the real width, then scaled down to the column.
  new ResizeObserver(() => {
    if (stage.clientWidth) stage.style.setProperty("--scale", String(Math.min(1, stage.clientWidth / width)));
  }).observe(stage);
  return stage;
}

function htmlBody(ctx, pair, view) {
  defaultViewport(view, VIEWPORTS);
  const host = h("div");
  const paint = () => {
    host.className = `cmp-${view.viewport}`;
    host.replaceChildren(
      columns(
        ctx,
        pair,
        (side, name) => {
          const title = `${pair.title} · ${t(`cmp.${name}`)}`;
          return [
            preview(side.src, view.viewport, title),
            h("button.btn.ghost.cmp-open", { type: "button", onclick: () => openPreview(side.src, title) }, t("cmp.openTab")),
          ];
        },
        ".cmp-frames",
      ),
    );
  };
  paint();
  return [viewportChoice(view, VIEWPORTS, paint), host];
}
