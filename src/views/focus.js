// One pending item at a time. The board JSON is never written from here.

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

const KIND = { confirm: "Confirmation", decision: "Decision", task: "Task" };

function blockedText(block) {
  if (!block.by.length) return "Blocked. The board does not say by what.";
  return `Blocked by ${block.by.map((b) => (b.title ? `${b.id} ${b.title}` : b.id)).join(", ")}.`;
}

function keysLine() {
  const key = (text) => h("kbd", null, text);
  return h(
    "div.focus-foot",
    null,
    h("span", null, key("1 2 3"), " option"),
    h("span", null, key("y"), " confirm"),
    h("span", null, key("s"), " skip"),
    h("span", null, key("j k"), " move"),
    h("span", null, key("Esc"), " exit"),
  );
}

function shell(bar, body, dock) {
  return h(
    "div.focus",
    { role: "dialog", "aria-modal": "true", "aria-label": "Focus", tabindex: "-1" },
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
    h("button.btn.ghost", { type: "button", onclick: close, "aria-keyshortcuts": "Escape" }, "Close", h("kbd", null, "Esc")),
  );
}

function caughtUp(actions, left) {
  const empty = !left;
  return shell(
    bar(empty ? "Done" : "End of the list", actions.close),
    h(
      "article.focus-card.end",
      null,
      h("h2", { id: "focus-title" }, empty ? "You're all caught up" : "You've seen them all"),
      h("p.lede", null, empty ? "Nothing on this sprint needs you." : `${left} still need you.`),
      empty
        ? h("button.btn.sig", { type: "button", onclick: actions.close }, "Back to the board")
        : h("button.btn.sig", { type: "button", onclick: actions.restart }, "Review again"),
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
      recommended ? h("span.pill.sig", null, "Recommended") : null,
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
      armed ? "Confirm — can't be undone?" : "Confirm as is",
    );
  } else if (it.kind === "task") {
    const secondary = replyOnly(actionOf(it)) || taskBlockers(it, ctx.state).blocked;
    confirmBtn = h(secondary ? "button.btn" : "button.btn.sig", { type: "button", onclick: actions.confirm }, "Mark done");
  }

  const acceptBtn = canAccept
    ? h(armed ? "button.btn" : "button.btn.sig", { type: "button", "data-accept": "1", onclick: actions.accept }, "Accept recommendation")
    : null;

  return shell(
    bar(`${pos.index + 1} of ${pos.total}`, actions.close),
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
      askedLine(it, ctx) ? h("p.asked-line", null, [askedLine(it, ctx), it.due ? null : "No deadline"].filter(Boolean).join(" · ")) : null,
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
            { role: "group", "aria-label": q.prompt || "Options" },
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
      links.length ? h("div.focus-links", null, h("h3", null, "Related"), workChips(links, ctx)) : null,
    ),
    h(
      "div.focus-dock",
      null,
      h("div.focus-acts", null, acceptBtn, confirmBtn, quiet("Skip", actions.skip)),
      keysLine(),
    ),
  );
}
