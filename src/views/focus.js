// One pending item at a time. The board JSON is never written from here.

import { h } from "../h.js";
import { confirmation, questionFor } from "../model.js";
import { acceptTarget, confirmDiff, isStuck, recommendationOf } from "../decide.js";
import { renderMermaid } from "../mermaid.js";
import { renderVisuals } from "../visuals.js";
import { adviceNote, blockingMark, diffBlock, workChips } from "./signals.js";

const KIND = { confirm: "Confirmation", decision: "Decision", task: "Task" };

function keysLine() {
  const key = (text) => h("kbd", null, text);
  return h(
    "div.focus-foot",
    null,
    h("span", null, key("1 2 3"), " option"),
    h("span", null, key("y"), " confirm"),
    h("span", null, key("Enter"), " accept"),
    h("span", null, key("j k"), " move"),
    h("span", null, key("s"), " skip"),
    h("span", null, key("Esc"), " exit"),
  );
}

function caughtUp(actions, left) {
  const empty = !left;
  return h(
    "div.focus",
    { role: "dialog", "aria-modal": "true", "aria-label": "Focus", tabindex: "-1" },
    h(
      "div.focus-bar",
      null,
      h("span.prog", { id: "focus-progress" }, empty ? "Done" : "End of the list"),
      h("span.sp"),
      h("button.btn.ghost", { type: "button", onclick: actions.close }, "Close"),
    ),
    h(
      "div.focus-body",
      null,
      h(
        "div.focus-card.end",
        null,
        h("h2", { id: "focus-title" }, empty ? "You're all caught up" : "You've seen them all"),
        h("p.lede", null, empty ? "Nothing on this sprint needs you." : `${left} still need you.`),
        empty
          ? h("button.btn", { type: "button", onclick: actions.close }, "Back to the board")
          : h("button.btn", { type: "button", onclick: actions.restart }, "Review again"),
      ),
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

export function focusPanel(ctx, pos, session, actions) {
  if (pos.mode !== "item") return caughtUp(actions, pos.queue.length);
  const it = pos.item;
  const rec = recommendationOf(it);
  const q = it.kind === "decision" ? questionFor(it, ctx.state) : null;
  const cs = it.kind === "confirm" ? confirmation(it, ctx.state) : null;
  const pkg = cs?.pkg;
  const diff = it.kind === "confirm" ? confirmDiff(it, pkg) : null;
  const canAccept = acceptTarget(it, ctx.state);
  const stuck = isStuck(it, ctx.state.project, ctx.now);
  const links = [...(it.links || [])];

  let primary = null;
  if (it.kind === "confirm" && pkg && cs.state !== "valid" && cs.state !== "none") {
    primary = h(
      "button.btn.sig",
      { type: "button", "data-focus-confirm": "1", onclick: actions.confirm },
      session.armed ? "Confirm — can't be undone?" : "Confirm as is",
    );
  } else if (it.kind === "task") {
    primary = h("button.btn.sig", { type: "button", onclick: actions.confirm }, "Mark done");
  }

  return h(
    "div.focus",
    { role: "dialog", "aria-modal": "true", "aria-label": "Focus", tabindex: "-1" },
    h(
      "div.focus-bar",
      null,
      h("span.prog", { id: "focus-progress" }, `${pos.index + 1} of ${pos.total}`),
      h("span.kind", null, KIND[it.kind] || it.kind),
      h("span.sp"),
      h("button.btn.ghost", { type: "button", onclick: actions.close }, "Close"),
    ),
    h(
      "div.focus-body",
      null,
      h(
        stuck ? "article.focus-card.stuck" : "article.focus-card",
        null,
        h("p.kicker", null, h("span.mono", null, it.id)),
        h("h2", { id: "focus-title" }, it.title),
        blockingMark(it, ctx.state, ctx.now),
        it.lede ? h("p.lede", null, it.lede) : null,
        renderVisuals(it.visuals, "item"),
        renderMermaid(it.mermaid),
        adviceNote(it),
        q
          ? h(
              "div.focus-opts",
              { role: "group", "aria-label": q.prompt || "Options" },
              q.prompt ? h("p.prompt", null, q.prompt) : null,
              (q.options || []).map((opt, index) => optionRow(opt, index, rec, actions)),
            )
          : null,
        diff ? diffBlock(diff.before, diff.after) : null,
        links.length ? h("div.focus-links", null, h("h3", null, "Related"), workChips(links)) : null,
        h(
          "div.focus-acts",
          null,
          canAccept
            ? h("button.btn.sig", { type: "button", "data-accept": "1", onclick: actions.accept }, "Accept recommendation")
            : null,
          primary,
          h("button.btn.ghost", { type: "button", onclick: actions.skip }, "Skip"),
        ),
      ),
    ),
    keysLine(),
  );
}
