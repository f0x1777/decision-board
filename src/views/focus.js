// One pending item at a time. The board JSON is never written from here.

import { t } from "../i18n.js";
import { h } from "../h.js";
import { confirmation, detailBrief, openQuestionFor, questionFor, taskBlockers } from "../model.js";
import { actionOf, replyOnly } from "../action.js";
import { acceptTarget, confirmDiff, isStuck, recommendationOf } from "../decide.js";
import { renderMermaid } from "../mermaid.js";
import { renderVisuals } from "../visuals.js";
import { renderComparisons } from "./compare.js";
import { actionBody, askedLine, copyButton, noActionNotice, adviceNote, blockingMark, diffBlock, missingRefNotice, workChips } from "./signals.js";
import { laneDot } from "./common.js";
import { contextBlock } from "./context.js";

const KIND = { get confirm() { return t("s.focus.confirmation"); }, get decision() { return t("s.focus.decision"); }, get task() { return t("s.focus.task"); } };

function blockedText(block) {
  if (!block.by.length) return t("s.focus.blockedTheBoardDoesNot");
  return t("s.focus.blockedBy", { 0: block.by.map((b) => (b.title ? `${b.id} ${b.title}` : b.id)).join(", ") });
}

function keysLine() {
  const key = (text) => h("kbd", null, text);
  return h(
    "div.focus-foot",
    null,
    h("span", null, key("1 2 3"), t("s.focus.option")),
    h("span", null, key("y"), t("s.focus.confirm")),
    h("span", null, key("s"), t("s.focus.skip")),
    h("span", null, key("j k"), t("s.app.move")),
    h("span", null, key("Esc"), t("s.focus.exit")),
  );
}

function shell(bar, body, dock) {
  return h(
    "div.focus",
    { role: "dialog", "aria-modal": "true", "aria-label": t("s.focus.focus"), tabindex: "-1" },
    bar,
    h("div.focus-body", null, body),
    dock,
  );
}

function bar(progress, close) {
  return h(
    "div.focus-bar",
    null,
    h("span.prog", { id: "focus-progress" }, progress),
    h("span.sp"),
    h("button.btn.ghost", { type: "button", onclick: close, "aria-keyshortcuts": "Escape" }, t("s.app.close"), h("kbd", null, "Esc")),
  );
}

function caughtUp(actions, left) {
  const empty = !left;
  return shell(
    bar(empty ? t("s.model.done") : t("s.focus.endOfTheList"), actions.close),
    h(
      "article.focus-card.end",
      null,
      h("h2", { id: "focus-title" }, empty ? t("s.focus.youReAllCaughtUp") : t("s.focus.youVeSeenThemAll")),
      h("p.lede", null, empty ? t("s.focus.nothingOnThisSprintNeeds") : t("s.focus.stillNeedYou", { 0: left })),
      empty
        ? h("button.btn.sig", { type: "button", onclick: actions.close }, t("s.focus.backToTheBoard"))
        : h("button.btn.sig", { type: "button", onclick: actions.restart }, t("s.focus.reviewAgain")),
    ),
    keysLine(),
  );
}

function optionRow(opt, index, rec, actions) {
  const recommended = rec?.option === opt.id;
  return h(
    "div.focus-opt",
    null,
    h(
      "button.optbtn",
      { type: "button", onclick: () => actions.choose(index + 1) },
      h("kbd", null, String(index + 1)),
      h("span.ol", null, opt.label),
      recommended ? h("span.pill.sig", null, t("s.focus.recommended")) : null,
    ),
    renderVisuals(opt.visuals, "option"),
  );
}

function quiet(label, onclick, extra) {
  return h("button.btn", { type: "button", onclick, ...extra }, label);
}

export function focusPanel(ctx, pos, session, actions) {
  if (pos.mode !== "item") return caughtUp(actions, pos.queue.length);
  const it = pos.item;
  const q = it.kind === "decision" ? openQuestionFor(it, ctx.state) : null;
  // The recommendation is about the item's own question, not one linked from a comparison pair.
  const own = it.kind !== "decision" || Boolean(q && q.id === questionFor(it, ctx.state)?.id);
  const rec = own ? recommendationOf(it) : null;
  const cs = it.kind === "confirm" ? confirmation(it, ctx.state) : null;
  const pkg = cs?.pkg;
  const diff = it.kind === "confirm" ? confirmDiff(it, pkg) : null;
  const canAccept = own && Boolean(acceptTarget(it, ctx.state));
  const stuck = isStuck(it, ctx.state.project, ctx.now);
  const lane = ctx.lane(it.lane);
  const links = [...(it.links || [])];
  const armed = Boolean(session.armed);

  let confirmBtn = null;
  if (it.kind === "confirm" && pkg && cs.state !== "valid" && cs.state !== "none") {
    const primary = armed || !canAccept;
    confirmBtn = h(
      primary ? "button.btn.sig" : "button.btn",
      { type: "button", "data-focus-confirm": "1", onclick: actions.confirm },
      armed ? t("s.focus.confirmCanTBeUndone") : t("s.decide.confirmAsIs"),
    );
  } else if (it.kind === "task" && !it.confirm) {
    const secondary = replyOnly(actionOf(it)) || taskBlockers(it, ctx.state).blocked;
    confirmBtn = h(secondary ? "button.btn" : "button.btn.sig", { type: "button", onclick: actions.confirm }, t("s.focus.markDone"));
  }

  const acceptBtn = canAccept
    ? h(armed ? "button.btn" : "button.btn.sig", { type: "button", "data-accept": "1", onclick: actions.accept }, t("s.focus.acceptRecommendation"))
    : null;

  return shell(
    bar(t("s.tour.of", { 0: pos.index + 1, 1: pos.total }), actions.close),
    h(
      "article.focus-card",
      { class: stuck ? "stuck" : null },
      h(
        "p.kicker",
        null,
        lane ? h("span.lane-tag", null, laneDot(lane), lane.name) : null,
        h("span.mono", null, it.id),
        h("span.kind", null, KIND[it.kind] || it.kind),
      ),
      h("h2", { id: "focus-title" }, it.title),
      blockingMark(it, ctx.state, ctx.now),
      it.lede ? h("p.lede", null, it.lede) : null,
      !it.lede && detailBrief(it) ? h("p.lede", { dataset: { brief: "" } }, detailBrief(it)) : null,
      taskBlockers(it, ctx.state).blocked ? h("p.lede", { dataset: { blocked: "" } }, blockedText(taskBlockers(it, ctx.state))) : null,
      actionOf(it) ? h("p.lede.act-head", { dataset: { actionText: "" } }, actionOf(it).text) : null,
      askedLine(it, ctx) ? h("p.asked-line", null, [askedLine(it, ctx), it.due ? null : t("s.focus.noDeadline")].filter(Boolean).join(" · ")) : null,
      it.kind === "task" ? actionBody(it, ctx) : null,
      it.kind === "task" ? noActionNotice(it, ctx) : null,
      renderVisuals(it.visuals, "item"),
      renderComparisons(ctx, it),
      renderMermaid(it.mermaid),
      adviceNote(it, ctx.state),
      (it.kind === "decision" && !q) || (it.kind === "confirm" && !pkg) ? missingRefNotice(it) : null,
      q ? contextBlock(ctx, it, { question: q, main: own }) : pkg ? contextBlock(ctx, it, { pkg, packageShown: false }) : null,
      q
        ? h(
            "div.focus-opts",
            { role: "group", "aria-label": q.prompt || t("s.focus.options") },
            q.prompt ? h("p.prompt", null, q.prompt) : null,
            (q.options || []).map((opt, index) => optionRow(opt, index, rec, actions)),
          )
        : null,
      diff
        ? diffBlock(diff.before, diff.after, {
            collapseSame: true,
            showSame: Boolean(session.showSame),
            onToggle: actions.toggleDiff,
          })
        : null,
      links.length ? h("div.focus-links", null, h("h3", null, t("s.focus.related")), workChips(links, ctx)) : null,
    ),
    h(
      "div.focus-dock",
      null,
      h("div.focus-acts", null, acceptBtn, confirmBtn, quiet(t("s.tour.skip"), actions.skip)),
      keysLine(),
    ),
  );
}
