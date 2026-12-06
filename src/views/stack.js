import { h } from "../h.js";
import { topbar } from "./common.js";
import {
  EFFORTS,
  classLabel,
  effortLabel,
  latestOverride,
  memberStats,
  overrideStatus,
  resolvedHint,
  rigorLabels,
  rosterName,
  shown,
} from "../stack.js";

const STATUS = { pending: "Pending · sent to coordinator", applied: "Applied" };

export function stackView(ctx) {
  const roster = Array.isArray(ctx.state.roster) ? ctx.state.roster : [];
  const routing = Array.isArray(ctx.state.routing) ? ctx.state.routing : [];
  const editable = ctx.state.project?.routingEditable === true;
  return h(
    "section.view",
    { "aria-label": "Stack" },
    topbar("Stack"),
    h(
      "div.scroll",
      null,
      h(
        "div.ov.stack-view",
        null,
        routing.length || roster.length
          ? h("p.stack-lead", null, editable ? "A change waits here until you send answers. The coordinator writes it back. This page does not edit the board file." : "The coordinator publishes this roster. This page cannot change it.")
          : null,
        routing.length ? routingSection(ctx, routing, editable) : null,
        roster.length ? rosterSection(ctx, roster, editable) : null,
        !routing.length && !roster.length
          ? h(
              "div.empty",
              null,
              h("b", null, "No roster on this board"),
              "A coordinator can publish ",
              h("code", null, "roster"),
              " (models, agents, and tools) and ",
              h("code", null, "routing"),
              " (which member handles each task class). Until those fields are in the board JSON, Stack has nothing to show.",
            )
          : null,
      ),
    ),
  );
}

function routingSection(ctx, routing, editable) {
  return h(
    "section",
    { "aria-label": "Routing" },
    h("h2", null, "Routing"),
    h(
      "div.stack-rows",
      null,
      routing.map((row) => rowCard(ctx, row, { taskClass: row.taskClass }, editable, classLabel(row.taskClass), routeFacts(ctx, row))),
    ),
  );
}

function rosterSection(ctx, roster, editable) {
  const stats = new Map(memberStats(ctx.state).map((row) => [row.id, row]));
  return h(
    "section",
    { "aria-label": "Roster" },
    h("h2", null, "Roster"),
    h(
      "div.stack-cards",
      null,
      roster.map((member) => rowCard(ctx, member, { agentId: member.id }, editable, member.name, memberFacts(ctx, member, stats.get(member.id)))),
    ),
  );
}

function routeFacts(ctx, row) {
  const facts = [fact("Primary", rosterName(ctx.state, row.primary))];
  if (row.fallback) facts.push(fact("Fallback", rosterName(ctx.state, row.fallback)));
  if (row.reviewer) facts.push(fact("Reviewer", rosterName(ctx.state, row.reviewer)));
  return facts;
}

function memberFacts(ctx, member, stat) {
  const facts = [];
  const kind = member.kind === "model" ? "Model" : member.kind === "agent" ? "Agent" : member.kind === "tool" ? "Tool" : "";
  const who = [kind, member.provider].filter(Boolean).join(" · ");
  if (who) facts.push(h("p.stack-meta", null, who));
  if (member.role) facts.push(h("p", null, member.role));
  if (Array.isArray(member.usedFor) && member.usedFor.length) facts.push(h("p.stack-meta", null, member.usedFor.join(" · ")));
  if (member.fallback) facts.push(fact("Fallback", rosterName(ctx.state, member.fallback)));
  if (member.costTier) facts.push(fact("Cost", member.costTier));
  if (member.status && member.status !== "active") facts.push(fact("Status", member.status));
  if (stat && (stat.items || stat.prs)) facts.push(h("p.stack-meta", null, `${phrase(stat.items, "item", "items")} · ${phrase(stat.prs, "PR", "PRs")}`));
  if (member.rigor?.notes) facts.push(h("p.stack-meta", null, member.rigor.notes));
  return facts;
}

function fact(label, value) {
  return h("p.stack-meta", null, `${label} · ${value}`);
}

function phrase(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function rowCard(ctx, row, target, editable, title, facts) {
  const override = latestOverride(ctx.state.routingOverrides, target);
  const model = override ? override.model || "auto" : shown(row, "model");
  const effort = override ? override.effort || "auto" : shown(row, "effort");
  const hint = resolvedHint(ctx.state, row, model, effort);
  const status = overrideStatus(row, override);
  const chips = rigorLabels(row.rigor);
  const mark = target.taskClass ? { task: target.taskClass } : { agent: target.agentId };
  return h(
    "article.card",
    { dataset: mark },
    h("h3", null, title),
    ...facts,
    chips.length ? h("p.chips", null, chips.map((chip) => h("span.chip", null, chip))) : null,
    editable ? controls(ctx, target, row, model, effort) : readOut(ctx, model, effort),
    hint ? h("p.stack-hint", null, hint) : null,
    status ? h("p.stack-state", { dataset: { state: status } }, STATUS[status]) : null,
  );
}

function readOut(ctx, model, effort) {
  return h("p.stack-meta", null, `Model · ${model === "auto" ? "Auto" : rosterName(ctx.state, model)} · Effort · ${effortLabel(effort)}`);
}

function controls(ctx, target, row, model, effort) {
  const ids = (ctx.state.roster || []).map((member) => member.id);
  if (model !== "auto" && !ids.includes(model)) ids.push(model);
  const selectId = `model-${target.taskClass || target.agentId}`;
  return h(
    "div.stack-knobs",
    null,
    h("label", { for: selectId }, "Model"),
    h(
      "select",
      {
        id: selectId,
        onchange: (e) => {
          const next = e.target.value;
          if (next === model) return;
          ctx.act(() => ctx.store.setRouting({ ...target, model: next, effort }), "Asked the coordinator to update routing");
        },
      },
      h("option", { value: "auto", selected: model === "auto" }, "Auto"),
      ids.map((id) => h("option", { value: id, selected: model === id }, rosterName(ctx.state, id))),
    ),
    h(
      "div.seg",
      { role: "group", "aria-label": `Effort for ${target.taskClass || target.agentId}` },
      EFFORTS.map((next) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": effort === next ? "true" : "false",
            onclick: () => {
              if (next === effort) return;
              ctx.act(() => ctx.store.setRouting({ ...target, model, effort: next }), "Asked the coordinator to update routing");
            },
          },
          effortLabel(next),
        ),
      ),
    ),
    model !== "auto" || effort !== "auto"
      ? h(
          "button.btn",
          {
            type: "button",
            onclick: () => ctx.act(() => ctx.store.setRouting({ ...target, model: "auto", effort: "auto" }), "Asked the coordinator to use auto"),
          },
          "Reset to auto",
        )
      : null,
  );
}
