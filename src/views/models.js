import { h } from "../h.js";
import { topbar } from "./common.js";
import { fmtDay, isoDay, parseDay, sprintRange } from "../model.js";
import { t } from "../i18n.js";
import { hasProviders, providerFor, usageSummary } from "../providers.js";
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

const STATUS_PILL = { connected: "grn", limited: "amb", disabled: "red", not_configured: "mut" };

/** The 7-day and sprint windows the usage figures are drawn from. */
export function usageWindow(ctx) {
  const r = ctx.sprint ? sprintRange(ctx.sprint) : null;
  return { today: isoDay(ctx.today), sprintStart: r ? isoDay(r.start) : null, sprintEnd: r ? isoDay(r.end) : null };
}

function day(value) {
  return fmtDay(parseDay(value));
}

export function modelsView(ctx) {
  const roster = Array.isArray(ctx.state.roster) ? ctx.state.roster : [];
  const routing = Array.isArray(ctx.state.routing) ? ctx.state.routing : [];
  const editable = ctx.state.project?.routingEditable === true;
  const usage = usageSummary(ctx.state, usageWindow(ctx));
  const any = roster.length || routing.length || hasProviders(ctx.state);
  return h(
    "section.view",
    { "aria-label": t("models.title") },
    topbar(t("models.title")),
    h(
      "div.scroll",
      null,
      h(
        "div.ov.stack-view.models-view",
        null,
        any ? h("p.stack-lead", null, editable ? t("models.lead.editable") : t("models.lead.readonly")) : null,
        roster.length || hasProviders(ctx.state) ? providersSection(ctx, roster, editable, usage) : null,
        routing.length ? whenSection(ctx, routing) : null,
        routing.length && editable ? routingSection(ctx, routing, editable) : null,
        !any
          ? h("div.empty", null, h("b", null, t("models.empty.title")), t("models.empty.body"))
          : null,
      ),
    ),
  );
}

/** Kept so older callers keep working. */
export const stackView = modelsView;

// ---------- providers, members, usage ----------

function providerGroups(state, roster) {
  const groups = [];
  const index = new Map();
  const put = (key, provider, name) => {
    if (!index.has(key)) {
      index.set(key, { key, provider, name, members: [] });
      groups.push(index.get(key));
    }
    return index.get(key);
  };
  for (const p of state.providers || []) put(p.id, p, p.name);
  for (const m of roster) {
    const p = providerFor(state, m);
    if (p) put(p.id, p, p.name).members.push(m);
    else if (typeof m.provider === "string" && m.provider.trim()) put(`~${m.provider.trim()}`, null, m.provider.trim()).members.push(m);
    else put("", null, t("models.noProvider")).members.push(m);
  }
  const last = groups.findIndex((g) => g.key === "");
  if (last >= 0) groups.push(groups.splice(last, 1)[0]);
  return groups;
}

function providersSection(ctx, roster, editable, usage) {
  const stats = new Map(memberStats(ctx.state).map((row) => [row.id, row]));
  return h(
    "section",
    { "aria-label": t("models.providers") },
    h("h2", null, t("models.providers")),
    h(
      "div.prov-list",
      null,
      providerGroups(ctx.state, roster).map((g) => providerBlock(ctx, g, usage, stats, editable)),
    ),
  );
}

function providerBlock(ctx, g, usage, stats, editable) {
  const p = g.provider;
  const acc = usage.providers.get(g.key);
  const bits = [];
  if (p?.since) bits.push(t("provider.since", { date: day(p.since) }));
  if (p?.until) bits.push(t("provider.until", { date: day(p.until) }));
  return h(
    "div.prov",
    { dataset: { provider: g.key || "none", status: p?.status || "" } },
    h(
      "div.prov-head",
      null,
      h("h3", null, g.name),
      p?.status ? h(`span.pill.${STATUS_PILL[p.status] || "mut"}`, { dataset: { status: p.status } }, t(`provider.status.${p.status}`)) : null,
      bits.length ? h("span.stack-meta", null, bits.join(" · ")) : null,
      p?.docsUrl ? h("a.prov-docs", { href: p.docsUrl, target: "_blank", rel: "noopener noreferrer" }, t("provider.docs")) : null,
    ),
    p?.note ? h("p.prov-note", null, p.note) : null,
    usage.have && acc
      ? h(
          "div.usage",
          { dataset: { usage: "provider" } },
          bars(acc.series),
          h("p.stack-meta", null, usageLine(acc)),
          h("p.stack-meta", null, acc.lastUsed ? t("usage.last", { date: day(acc.lastUsed) }) : t("usage.never")),
        )
      : null,
    g.members.length
      ? h("div.stack-cards", null, g.members.map((m) => memberCard(ctx, m, usage, stats.get(m.id), editable)))
      : h("p.stack-meta", null, t("models.noMembers")),
  );
}

function usageLine(acc) {
  const runs = acc.runs7 === 1 ? t("usage.run7") : t("usage.runs7", { n: acc.runs7 });
  const parts = [runs, t("usage.runsSprint", { n: acc.runsSprint })];
  if (acc.share > 0) parts.push(t("usage.share", { n: Math.round(acc.share * 100) }));
  return parts.join(" · ");
}

function bars(series) {
  const max = Math.max(1, ...series.map((s) => s.runs));
  return h(
    "div.usage-bars",
    { role: "img", "aria-label": `${t("usage.perDay")}: ${series.map((s) => s.runs).join(", ")}` },
    series.map((s) => h("span.usage-bar", { title: `${day(s.date)} · ${s.runs}`, style: { height: `${s.runs ? Math.max(12, Math.round((s.runs / max) * 100)) : 4}%` }, dataset: { runs: String(s.runs) } })),
  );
}

function memberCard(ctx, member, usage, stat, editable) {
  const acc = usage.members.get(member.id);
  const idle = usage.idle.has(member.id);
  const facts = memberFacts(ctx, member, stat);
  if (usage.have && acc) {
    facts.push(
      h(
        "div.usage",
        { dataset: { usage: "member" } },
        bars(acc.series),
        h("p.stack-meta", null, usageLine(acc)),
        h("p.stack-meta", null, acc.lastUsed ? t("usage.last", { date: day(acc.lastUsed) }) : t("usage.never")),
        acc.costUsd > 0 || acc.tokens > 0
          ? h("p.stack-meta", null, [acc.costUsd > 0 ? t("usage.cost", { n: acc.costUsd.toFixed(2) }) : "", acc.tokens > 0 ? t("usage.tokens", { n: acc.tokens.toLocaleString("en-US") }) : ""].filter(Boolean).join(" · "))
          : null,
        idle ? h("span.pill.amb", { title: t("usage.idleWhy"), dataset: { idle: "true" } }, t("usage.idle")) : null,
      ),
    );
  }
  return rowCard(ctx, member, { agentId: member.id }, editable, member.name, facts);
}

// ---------- when each model is used ----------

function whenSection(ctx, routing) {
  return h(
    "section",
    { "aria-label": t("models.when") },
    h("h2", null, t("models.when")),
    h(
      "div.when-wrap",
      null,
      h(
        "table.when",
        { dataset: { table: "when" } },
        h("thead", null, h("tr", null, ["class", "primary", "fallback", "reviewer", "setting", "rigor"].map((k) => h("th", { scope: "col" }, t(`models.when.${k}`))))),
        h(
          "tbody",
          null,
          routing.map((row) =>
            h(
              "tr",
              { dataset: { task: row.taskClass } },
              h("th", { scope: "row" }, classLabel(row.taskClass)),
              h("td", { "data-label": t("models.when.primary") }, rosterName(ctx.state, row.primary)),
              h("td", { "data-label": t("models.when.fallback") }, row.fallback ? rosterName(ctx.state, row.fallback) : "–"),
              h("td", { "data-label": t("models.when.reviewer") }, row.reviewer ? rosterName(ctx.state, row.reviewer) : "–"),
              h("td", { "data-label": t("models.when.setting") }, settingText(ctx, row)),
              h("td", { "data-label": t("models.when.rigor") }, rigorText(row)),
            ),
          ),
        ),
      ),
    ),
  );
}

/** The published (or overridden) model and effort of a routing row, with the "using ..." hint when it is auto. */
function settingText(ctx, row) {
  const override = latestOverride(ctx.state.routingOverrides, { taskClass: row.taskClass });
  const model = override ? override.model || "auto" : shown(row, "model");
  const effort = override ? override.effort || "auto" : shown(row, "effort");
  const text = `${model === "auto" ? t("models.auto") : rosterName(ctx.state, model)} · ${effortLabel(effort)}`;
  const hint = resolvedHint(ctx.state, row, model, effort);
  return hint ? `${text} (${hint})` : text;
}

function rigorText(row) {
  const parts = rigorLabels(row.rigor);
  if (row.rigor?.notes) parts.push(row.rigor.notes);
  return parts.length ? parts.join(" · ") : "–";
}

function routingSection(ctx, routing, editable) {
  return h(
    "section",
    { "aria-label": t("models.adjust") },
    h("h2", null, t("models.adjust")),
    h(
      "div.stack-rows",
      null,
      routing.map((row) => rowCard(ctx, row, { taskClass: row.taskClass }, editable, classLabel(row.taskClass), routeFacts(ctx, row))),
    ),
  );
}

function routeFacts(ctx, row) {
  const facts = [fact(t("models.primary"), rosterName(ctx.state, row.primary))];
  if (row.fallback) facts.push(fact(t("models.fallback"), rosterName(ctx.state, row.fallback)));
  if (row.reviewer) facts.push(fact(t("models.reviewer"), rosterName(ctx.state, row.reviewer)));
  return facts;
}

function memberFacts(ctx, member, stat) {
  const facts = [];
  const kind = ["model", "agent", "tool"].includes(member.kind) ? t(`models.kind.${member.kind}`) : "";
  const who = [kind, member.provider].filter(Boolean).join(" · ");
  if (who) facts.push(h("p.stack-meta", null, who));
  if (member.role) facts.push(h("p", null, member.role));
  if (Array.isArray(member.usedFor) && member.usedFor.length) facts.push(h("p.stack-meta", null, member.usedFor.join(" · ")));
  if (member.fallback) facts.push(fact(t("models.fallback"), rosterName(ctx.state, member.fallback)));
  if (member.costTier) facts.push(fact(t("models.cost"), member.costTier));
  if (member.status && member.status !== "active") facts.push(fact(t("models.status"), member.status));
  if (stat && (stat.items || stat.prs)) facts.push(h("p.stack-meta", null, `${stat.items === 1 ? t("models.item") : t("models.items", { n: stat.items })} · ${stat.prs === 1 ? t("models.pr") : t("models.prs", { n: stat.prs })}`));
  if (member.rigor?.notes) facts.push(h("p.stack-meta", null, member.rigor.notes));
  return facts;
}

function fact(label, value) {
  return h("p.stack-meta", null, `${label} · ${value}`);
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
    status ? h("p.stack-state", { dataset: { state: status } }, t(`models.${status}`)) : null,
  );
}

function readOut(ctx, model, effort) {
  return h("p.stack-meta", null, `${t("models.model")} · ${model === "auto" ? t("models.auto") : rosterName(ctx.state, model)} · ${t("models.effort")} · ${effortLabel(effort)}`);
}

function controls(ctx, target, row, model, effort) {
  const ids = (ctx.state.roster || []).map((member) => member.id);
  if (model !== "auto" && !ids.includes(model)) ids.push(model);
  const selectId = `model-${target.taskClass || target.agentId}`;
  return h(
    "div.stack-knobs",
    null,
    h("label", { for: selectId }, t("models.model")),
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
      h("option", { value: "auto", selected: model === "auto" }, t("models.auto")),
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
          t("models.reset"),
        )
      : null,
  );
}
