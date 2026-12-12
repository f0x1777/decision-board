import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { ring } from "../h.js";
import { actionType, dueIn, fmtDay, parseDay, previewDataset, sprintProgress } from "../model.js";
import { actionBadge, face, kindIcon, sprintBanner, statusIcon, topbar } from "./common.js";
import { sprintSeg } from "./overview.js";

export function teamView(ctx) {
  const items = ctx.sprintItems;
  const moving = items.filter((i) => i.status === "in_progress" || i.status === "in_review").length;
  const agents = ctx.state.people.filter((p) => p.kind === "agent");
  const me = ctx.person(ctx.state.project.operator) || { id: ctx.state.project.operator || "you", name: "You", kind: "human", initials: "Y" };

  return h(
    "section.view",
    { "aria-labelledby": "h-team" },
    h("div.top", null, h("h1", { id: "h-team" }, tn("nav.team")), h("span.crumb", null, `· ${agents.length} agents · ${moving} moving`), h("span.sp"), sprintSeg(ctx, "team")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.team",
        null,
        youColumn(ctx, me, items),
        agents.length ? agents.map((a) => agentColumn(ctx, a, items)) : h("div.empty", null, h("b", null, "No agents on this board"), "People marked as agents appear in their own column."),
      ),
    ),
  );
}

function youColumn(ctx, me, items) {
  const mine = items.filter((i) => ctx.turn(i) === "you");
  const resolvedMine = items.filter((i) => ctx.turn(i) === "resolved" && (i.owner === me.id || i.kind !== "task"));
  const late = mine.filter((i) => (dueIn(i, ctx.today) ?? 1) < 0).length;
  const frac = resolvedMine.length / Math.max(1, resolvedMine.length + mine.length);
  return h(
    "section.col",
    { "aria-label": me.name },
    h("div.col-h", null, face(me), h("div.who", null, h("b", null, me.name), h("span", null, me.role || "Operator")), ring(frac, "var(--amber)")),
    h(
      "div.col-s",
      null,
      h("div", null, h("b", null, String(mine.length)), h("span", null, "open")),
      h("div", null, h("b", null, String(mine.filter((i) => i.kind === "confirm").length)), h("span", null, "confirm")),
      h("div", null, h("b", { style: late ? "color:var(--red)" : null }, String(late)), h("span", null, "late")),
    ),
    mine.length ? mine.map((it) => task(ctx, it, kindIcon(it, "you"), [it.id, it.kind === "task" && it.due ? fmtDay(parseDay(it.due)) : it.kind])) : h("p.none", null, "Nothing waiting on you."),
  );
}

function agentColumn(ctx, agent, items) {
  const own = items.filter((i) => i.owner === agent.id);
  const c = (s) => own.filter((i) => i.status === s).length;
  const order = { blocked: 0, in_progress: 1, in_review: 2, todo: 3, done: 4 };
  const sorted = [...own].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  const isClosed = (it) => it.status === "done" || it.status === "cancelled";
  const open = sorted.filter((it) => !isClosed(it));
  const closed = sorted.filter(isClosed);
  const card = (it) => {
    const pr = (it.links || []).find((l) => l.type === "pr" && l.state !== "merged" && l.state !== "closed");
    return task(ctx, it, statusIcon(it.status), [it.id, it.model, pr ? `#${pr.number} ${pr.state}` : null, it.status === "blocked" ? "blocked" : null]);
  };
  return h(
    "section.col",
    { "aria-label": agent.name },
    h(
      "div.col-h",
      null,
      face(agent),
      h("div.who", null, h("b", null, agent.name), h("span", null, [agent.role, agent.model].filter(Boolean).join(" · "))),
      ring(c("done") / Math.max(1, sprintProgress(own).total), "var(--green)"),
    ),
    h(
      "div.col-s",
      null,
      h("div", null, h("b", null, String(c("in_progress") + c("in_review"))), h("span", null, "moving")),
      h("div", null, h("b", { style: c("blocked") ? "color:var(--red)" : null }, String(c("blocked"))), h("span", null, "blocked")),
      h("div", null, h("b", null, String(c("done"))), h("span", null, "done")),
    ),
    sorted.length
      ? [
          open.map(card),
          // Finished work stays one click away instead of burying the open work.
          closed.length ? h("details.tk-done", null, h("summary", null, tn("team.closed", { n: closed.length })), closed.map(card)) : null,
        ]
      : h("p.none", null, "No items this sprint."),
  );
}

function task(ctx, it, ico, chips) {
  const act = actionType(it, ctx.state);
  return h("a.tk", { href: ctx.itemHref(it), dataset: { ...(act ? { act } : {}), ...previewDataset(it) } }, ico, h("div", { style: "min-width:0" }, h("p", null, it.title), h("div.chips", null, actionBadge(act), chips.filter(Boolean).map((c) => h("span.chip", null, c)))));
}
