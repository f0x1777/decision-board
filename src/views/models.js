// Models: one screen for which model does what (tiers, task matrix, escalation),
// how much each is used (runs and tokens), and each alias's version policy.
// Replaces the old Models and Reference pair. Every string from the board is a
// text node (h()), never markup.

import { h } from "../h.js";
import { topbar, relTimeEl } from "./common.js";
import { isoDay, parseDay, sprintRange } from "../model.js";
import { getLocale, t } from "../i18n.js";
import { hasModels, providerFor, usageSummary } from "../providers.js";
import { panelsFor } from "../panels.js";
import { panelCard } from "./panels.js";
import { availability, compactNumber, modelSlot, tierGroups, usageByModel, versionPolicy } from "../modelguide.js";
import { EFFORTS, classLabel, effortLabel, latestOverride, overrideStatus, resolvedHint, rigorLabels, rosterName, shown } from "../stack.js";

const AVAIL_PILL = { available: "grn", limited: "amb", disabled: "red" };
const PROVIDER_PILL = { connected: "grn", limited: "amb", disabled: "red", not_configured: "mut" };

/** The 7-day and sprint windows the usage figures are drawn from. */
export function usageWindow(ctx) {
  const r = ctx.sprint ? sprintRange(ctx.sprint) : null;
  return { today: isoDay(ctx.today), sprintStart: r ? isoDay(r.start) : null, sprintEnd: r ? isoDay(r.end) : null };
}

const lang = () => (getLocale() === "es" ? "es" : "en-US");

/** A day in the board's language: "Dec 12" or "12 dic". */
export function day(value) {
  const d = parseDay(value);
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(lang(), { timeZone: "UTC", month: "short", day: "numeric" }).format(d).replace(".", "");
}

/** A whole number in the board's language: 520,000 or 520.000. */
export function count(n) {
  return Number(n).toLocaleString(lang());
}

/** "12.4M" with the exact count on hover; "not reported" when unknown; a partial figure is a lower bound, shown exactly. */
export function tokenCell(value, partial) {
  if (value == null) return h("span.mg-unknown", { title: t("mg.tokens.unknownWhy") }, t("mg.tokens.unknown"));
  if (partial) return h("span.mono", { title: t("mg.tokens.partialWhy", { n: count(value) }) }, `≥ ${count(value)}`);
  return h("span.mono", { title: count(value) }, compactNumber(value));
}

/** A model name with its colour swatch. */
export function modelName(state, id, label) {
  const slot = modelSlot(state, id);
  return h("span.mg-name", null, h("i.mg-sw", { style: { background: slot ? `var(--m${slot})` : "var(--m0)" }, "aria-hidden": "true" }), label ?? rosterName(state, id));
}

export function modelsView(ctx) {
  const state = ctx.state;
  const roster = Array.isArray(state.roster) ? state.roster : [];
  const routing = Array.isArray(state.routing) ? state.routing : [];
  const editable = state.project?.routingEditable === true;
  const today = isoDay(ctx.today);
  const groups = tierGroups(state);
  const notes = panelsFor(state, "reference");
  const any = hasModels(state);
  const modelCount = roster.filter((m) => m.kind === "model").length;
  const tierCount = groups.filter((g) => g.key).length;
  const crumb = any ? [t(modelCount === 1 ? "mg.crumb.model" : "mg.crumb.models", { n: modelCount }), tierCount ? t(tierCount === 1 ? "mg.crumb.tier" : "mg.crumb.tiers", { n: tierCount }) : ""].filter(Boolean).join(" · ") : "";
  return h(
    "section.view",
    { "aria-label": t("models.title") },
    topbar(t("models.title"), crumb),
    h(
      "div.scroll",
      null,
      h(
        "div.ov.stack-view.models-view",
        null,
        any ? leadBlock(state, editable) : null,
        groups.length ? tiersSection(ctx, groups, today) : null,
        routing.length ? matrixSection(ctx, routing) : null,
        rulesSection(state),
        usageSection(ctx),
        roster.some((m) => m.kind === "model") ? versionSection(ctx, editable) : null,
        any ? othersSection(ctx, roster) : null,
        (routing.length || roster.length) && editable ? adjustSection(ctx, routing, roster) : null,
        notes.length ? notesSection(ctx, notes) : null,
        !any && !notes.length ? h("div.empty", null, h("b", null, t("models.empty.title")), t("models.empty.body")) : null,
      ),
    ),
  );
}

/** Kept so older callers keep working. */
export const stackView = modelsView;

function leadBlock(state, editable) {
  const guide = state.modelGuide || {};
  return h(
    "div.mg-lead",
    null,
    guide.lead ? h("p.mg-lead-text", null, guide.lead) : h("p.stack-lead", null, editable ? t("models.lead.editable") : t("models.lead.readonly")),
    guide.note ? h("p.mg-note", { dataset: { guide: "note" } }, guide.note) : null,
  );
}

// ---------- tiers ----------

function tiersSection(ctx, groups, today) {
  const usage = usageSummary(ctx.state, usageWindow(ctx));
  return h(
    "section",
    { "aria-labelledby": "mg-tiers" },
    h("h2", { id: "mg-tiers" }, t("mg.tiers")),
    h("div.mg-tiers", { style: { "--cols": String(Math.min(groups.length, 4)) } }, groups.map((g) => tierCard(ctx, g, today, usage))),
  );
}

function tierCard(ctx, g, today, usage) {
  const title = g.key ? t("mg.tier", { key: g.key }) : t("mg.noTier");
  return h(
    "article.card.mg-tier",
    { dataset: { tier: g.key || "none" }, "aria-label": g.label ? `${title} · ${g.label}` : title },
    h("header.mg-tier-h", null, h("span.mg-tier-key", null, title), g.label ? h("b", null, g.label) : null),
    g.summary ? h("p.mg-tier-sum", null, g.summary) : null,
    g.guard
      ? ctx.density === "compact"
        ? h("details.mg-more", { dataset: { mgMore: "true" } }, h("summary", null, t("mg.guard")), h("p.mg-guard", null, g.guard))
        : h("p.mg-guard", null, h("span", null, `${t("mg.guard")} · `), g.guard)
      : null,
    h("div.mg-models", null, g.models.map((m) => modelCard(ctx, m, today, usage))),
    g.use?.length
      ? h("details.mg-uses", null, h("summary", null, t("mg.uses", { n: g.use.length })), h("ul.plist", null, g.use.map((u) => h("li", null, u))))
      : null,
  );
}

function modelCard(ctx, m, today, usage) {
  const state = ctx.state;
  const p = providerFor(state, m);
  const av = availability(state, m, today);
  const vp = versionPolicy(state, m);
  // The tier card shows what the board publishes; a local request is marked, not applied.
  const published = vp.board || vp;
  const meta = [p?.name || m.provider, m.version ? t("mg.version", { v: m.version }) : null].filter(Boolean).join(" · ");
  const pillText = av.status === "limited" && av.until ? t("mg.avail.limitedUntil", { date: day(av.until) }) : t(`mg.avail.${av.status}`);
  const used = Array.isArray(m.usedFor) && m.usedFor.length ? m.usedFor.map(classLabel).join(", ") : "";
  const facts = [
    [t("mg.bestFor"), m.bestFor || m.role],
    [t("mg.whenToUse"), m.whenToUse || (used ? t("mg.usedFor", { what: used }) : "")],
    [t("mg.preferOver"), m.preferOver || (m.fallback ? t("mg.fallsBack", { name: rosterName(state, m.fallback) }) : "")],
  ].filter(([, v]) => v);
  return h(
    "div.mg-model",
    { dataset: { agent: m.id, avail: av.status } },
    h(
      "div.mg-model-h",
      null,
      h("h3", null, modelName(state, m.id, m.name)),
      h(`span.pill.${AVAIL_PILL[av.status]}`, { dataset: { status: av.status }, title: p?.note || "" }, pillText),
    ),
    meta ? h("p.stack-meta", null, meta) : null,
    h(
      "p.chips",
      null,
      m.costTier ? h("span.chip", { title: t("models.cost") }, t(`mg.cost.${m.costTier}`)) : null,
      published.policy ? h("span.chip", { dataset: { policy: published.policy } }, policyText(published)) : null,
      vp.status === "pending" ? h("span.pill.amb", { dataset: { requested: vp.policy }, title: t("models.pending") }, t("mg.requested", { what: policyText(vp) })) : null,
      m.status === "trial" ? h("span.chip", null, t("mg.trial")) : null,
      usage.idle.has(m.id) ? h("span.pill.amb", { title: t("usage.idleWhy"), dataset: { idle: "true" } }, t("usage.idle")) : null,
    ),
    factsBlock(ctx, facts),
  );
}

/** Compact: the first fact (best for) stays, the rest opens on demand. */
function factsBlock(ctx, facts) {
  if (!facts.length) return null;
  const dl = (list) => h("dl.mg-facts", null, list.map(([k, v]) => [h("dt", null, k), h("dd", null, v)]));
  if (ctx.density !== "compact" || facts.length < 2) return dl(facts);
  return [dl(facts.slice(0, 1)), h("details.mg-more", { dataset: { mgMore: "true" } }, h("summary", null, t("mg.moreFacts")), dl(facts.slice(1)))];
}

function policyText(p) {
  return p.policy === "pinned" ? t("mg.pinnedTo", { v: p.version || "?" }) : t("mg.latest");
}

// ---------- which model for which task ----------

function matrixSection(ctx, routing) {
  const state = ctx.state;
  const cell = (id) => (id ? modelName(state, id) : "–");
  return h(
    "section",
    { "aria-labelledby": "mg-matrix" },
    h("h2", { id: "mg-matrix" }, t("mg.matrix")),
    h(
      "div.card.mg-matrix",
      null,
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
                h("td", { "data-label": t("models.when.primary") }, cell(row.primary)),
                h("td", { "data-label": t("models.when.fallback") }, cell(row.fallback)),
                h("td", { "data-label": t("models.when.reviewer") }, cell(row.reviewer)),
                h("td", { "data-label": t("models.when.setting") }, settingText(ctx, row)),
                h("td.mg-rigor", { "data-label": t("models.when.rigor") }, rigorText(row)),
              ),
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
  const head = parts.length ? parts.join(" · ") : "–";
  if (!row.rigor?.notes) return head;
  return [head, h("span.mg-rigor-note", null, row.rigor.notes)];
}

function rulesSection(state) {
  const guide = state.modelGuide || {};
  const cards = [];
  if (guide.escalation?.length) cards.push(["escalation", t("mg.escalation"), guide.escalation]);
  if (guide.anti?.length) cards.push(["anti", t("mg.anti"), guide.anti]);
  if (!cards.length) return null;
  return h(
    "section",
    { "aria-label": t("mg.rules") },
    h(
      "div.mg-rules",
      null,
      cards.map(([key, title, list]) => h("article.card", { dataset: { rules: key } }, h("h3", null, title), h("ul.plist", null, list.map((x) => h("li", null, x))))),
    ),
  );
}

// ---------- usage ----------

function usageSection(ctx) {
  const state = ctx.state;
  if (!Array.isArray(state.usage) || !state.usage.length) {
    return Array.isArray(state.roster) && state.roster.length ? h("section", { "aria-labelledby": "mg-usage" }, h("h2", { id: "mg-usage" }, t("mg.usage")), h("p.stack-meta", null, t("usage.none"))) : null;
  }
  const rows = usageByModel(state, usageWindow(ctx));
  const summary = usageSummary(state, usageWindow(ctx));
  const withCost = rows.some((r) => (summary.members.get(r.id)?.costUsd || 0) > 0);
  const cols = ["model", "runs7", "tokens7", "runsSprint", "tokensSprint", "share", "last", "trend", ...(withCost ? ["cost"] : [])];
  const meta = state.usageMeta || {};
  const max = Math.max(1, ...rows.map((r) => r.tokensSprint || 0));
  const fresh = meta.generatedAt ? relTimeEl(meta.generatedAt, ctx, { abs: true }) : null;
  return h(
    "section",
    { "aria-labelledby": "mg-usage" },
    h("h2", { id: "mg-usage" }, t("mg.usage")),
    h(
      "div.card.mg-usage",
      null,
      h(
        "p.mg-fresh",
        { dataset: { fresh: meta.generatedAt ? "stamped" : "unknown" } },
        fresh ? [t("mg.fresh"), " ", fresh] : t("mg.freshUnknown"),
        meta.note ? h("span.stack-hint", null, ` · ${meta.note}`) : null,
      ),
      rows.length
        ? [
            h(
              "div.mg-bars",
              { role: "img", "aria-label": `${t("mg.bars")}: ${rows.map((r) => `${r.name} ${r.tokensSprint == null ? t("mg.tokens.unknown") : compactNumber(r.tokensSprint)}`).join(", ")}` },
              h("p.mg-bars-t", null, t("mg.bars")),
              rows.map((r) =>
                h(
                  "div.mg-bar",
                  { dataset: { member: r.id }, title: r.tokensSprint == null ? t("mg.tokens.unknownWhy") : `${r.name} · ${count(r.tokensSprint)}` },
                  h("span.mg-bar-n", null, r.name),
                  h("span.mg-bar-track", null, r.tokensSprint ? h("i", { style: { width: `${Math.max(1.5, (r.tokensSprint / max) * 100)}%` } }) : null),
                  h("span.mg-bar-v", null, tokenCell(r.tokensSprint, r.partialSprint)),
                ),
              ),
            ),
            h(
              "div.tbl-wrap",
              { tabindex: "0", role: "region", "aria-label": t("mg.usageTable") },
              h(
                "table.tbl.mg-utbl",
                { dataset: { table: "usage" } },
                h("thead", null, h("tr", null, cols.map((k) => h("th", { scope: "col" }, t(`mg.col.${k}`))))),
                h(
                  "tbody",
                  null,
                  rows.map((r) => {
                    const acc = summary.members.get(r.id);
                    return h(
                      "tr",
                      { dataset: { member: r.id } },
                      h("th", { scope: "row" }, modelName(state, r.id, r.name)),
                      h("td.mono", { "data-label": t("mg.col.runs7") }, String(r.runs7)),
                      h("td", { "data-label": t("mg.col.tokens7") }, tokenCell(r.tokens7, r.partial7)),
                      h("td.mono", { "data-label": t("mg.col.runsSprint") }, String(r.runsSprint)),
                      h("td", { "data-label": t("mg.col.tokensSprint") }, tokenCell(r.tokensSprint, r.partialSprint)),
                      h("td.mono", { "data-label": t("mg.col.share"), dataset: { col: "share" } }, acc && acc.share > 0 ? `${Math.round(acc.share * 100)}%` : "–"),
                      h("td", { "data-label": t("mg.col.last"), dataset: { col: "last" } }, acc?.lastUsed ? day(acc.lastUsed) : t("usage.never")),
                      h("td.mg-trend", { "data-label": t("mg.col.trend"), dataset: { col: "trend" } }, acc ? bars(acc.series) : null),
                      withCost ? h("td.mono", { "data-label": t("mg.col.cost"), dataset: { col: "cost" } }, acc?.costUsd > 0 ? t("usage.cost", { n: acc.costUsd.toFixed(2) }) : "–") : null,
                    );
                  }),
                ),
              ),
            ),
          ]
        : h("p.stack-meta", null, t("mg.noRecent")),
    ),
  );
}

/** Seven bars of runs per day, ending today. */
function bars(series) {
  const max = Math.max(1, ...series.map((x) => x.runs));
  return h(
    "div.usage-bars",
    { role: "img", "aria-label": `${t("usage.perDay")}: ${series.map((x) => x.runs).join(", ")}` },
    series.map((x) => h("span.usage-bar", { title: `${day(x.date)} · ${x.runs}`, style: { height: `${x.runs ? Math.max(12, Math.round((x.runs / max) * 100)) : 4}%` }, dataset: { runs: String(x.runs) } })),
  );
}

function usageLine(acc) {
  const runs = acc.runs7 === 1 ? t("usage.run7") : t("usage.runs7", { n: acc.runs7 });
  const parts = [runs, t("usage.runsSprint", { n: acc.runsSprint })];
  if (acc.share > 0) parts.push(t("usage.share", { n: Math.round(acc.share * 100) }));
  parts.push(acc.lastUsed ? t("usage.last", { date: day(acc.lastUsed) }) : t("usage.never"));
  return parts.join(" · ");
}

// ---------- version policy ----------

function versionSection(ctx, editable) {
  const state = ctx.state;
  const list = state.roster.filter((m) => m.kind === "model");
  return h(
    "section",
    { "aria-labelledby": "mg-version" },
    h("h2", { id: "mg-version" }, t("mg.versionPolicy")),
    h(
      "div.card.mg-version",
      null,
      h("p.stack-meta", null, editable ? t("mg.versionLead.editable") : t("mg.versionLead.readonly")),
      h("div.mg-vrows", null, list.map((m) => versionRow(ctx, m, editable))),
    ),
  );
}

function versionRow(ctx, m, editable) {
  const vp = versionPolicy(ctx.state, m);
  const current = vp.board || { policy: vp.policy, version: vp.version };
  const boardText = current.policy ? policyText(current) : t("mg.policyUnset");
  const group = `${t("mg.versionPolicy")} · ${m.name}`;
  const set = (policy, version) => ctx.act(() => ctx.store.setRouting({ agentId: m.id, versionPolicy: policy, ...(version != null ? { version } : {}) }), t("mg.act.version"));
  const input = h("input.mg-vin", {
    type: "text",
    value: vp.policy === "pinned" ? vp.version || "" : m.version || "",
    "aria-label": t("mg.pinVersion", { name: m.name }),
    placeholder: m.version || t("mg.versionPh"),
    maxlength: "60",
    disabled: !editable || vp.policy !== "pinned",
    dataset: { fk: `ver-${m.id}-input` },
    onchange: (e) => {
      const v = e.target.value.trim();
      if (v && !(vp.policy === "pinned" && v === vp.version)) set("pinned", v);
    },
  });
  const buttons = ["latest", "pinned"].map((policy) =>
    h(
      "button",
      {
        type: "button",
        "aria-pressed": vp.policy === policy ? "true" : "false",
        disabled: !editable,
        dataset: { fk: `ver-${m.id}-${policy}` },
        onclick: (e) => {
          if (policy === vp.policy) return;
          if (policy === "latest") return set("latest");
          const known = vp.version || m.version;
          if (known) return set("pinned", known);
          // No version to pin yet: open the field; the request is sent when the operator names one.
          buttons.forEach((b) => b.setAttribute("aria-pressed", b === e.currentTarget ? "true" : "false"));
          input.disabled = false;
          input.focus();
        },
      },
      t(`mg.policy.${policy}`),
    ),
  );
  return h(
    "div.mg-vrow",
    { dataset: { agent: m.id, policy: vp.policy || "unset" } },
    h("div.mg-vname", null, modelName(ctx.state, m.id, m.name), h("span.stack-meta", null, `${t("mg.onBoard")} · ${boardText}${current.policy === "latest" && current.version ? ` (${current.version})` : ""}`)),
    h("div.seg", { role: "group", "aria-label": group }, buttons),
    input,
    vp.status ? h("p.stack-state", { dataset: { state: vp.status } }, t(`models.${vp.status}`)) : h("span"),
  );
}

// ---------- providers, agents and tools ----------

function othersSection(ctx, roster) {
  const providers = Array.isArray(ctx.state.providers) ? ctx.state.providers : [];
  const usage = usageSummary(ctx.state, usageWindow(ctx));
  const others = roster.filter((m) => m.kind !== "model");
  if (!providers.length && !others.length) return null;
  return h(
    "section.mg-others",
    { "aria-label": t("models.providers") },
    providers.length
      ? h(
          "article.card",
          null,
          h("h3", null, t("models.providers")),
          h(
            "ul.mg-plist",
            null,
            providers.map((p) =>
              h(
                "li.prov",
                { dataset: { provider: p.id, status: p.status || "" } },
                h(
                  "div.prov-head",
                  null,
                  h("b", null, p.name),
                  p.status ? h(`span.pill.${PROVIDER_PILL[p.status] || "mut"}`, { dataset: { status: p.status } }, t(`provider.status.${p.status}`)) : null,
                  [p.since ? t("provider.since", { date: day(p.since) }) : "", p.until ? t("provider.until", { date: day(p.until) }) : ""].filter(Boolean).length
                    ? h("span.stack-meta", null, [p.since ? t("provider.since", { date: day(p.since) }) : "", p.until ? t("provider.until", { date: day(p.until) }) : ""].filter(Boolean).join(" · "))
                    : null,
                  p.docsUrl ? h("a.prov-docs", { href: p.docsUrl, target: "_blank", rel: "noopener noreferrer" }, t("provider.docs")) : null,
                ),
                p.note ? h("p.prov-note", null, p.note) : null,
                usage.have && usage.providers.get(p.id)
                  ? h("div.usage.mg-pusage", { dataset: { usage: "provider" } }, bars(usage.providers.get(p.id).series), h("p.stack-meta", null, usageLine(usage.providers.get(p.id))))
                  : null,
              ),
            ),
          ),
        )
      : null,
    others.length
      ? h(
          "article.card",
          null,
          h("h3", null, t("mg.agentsTools")),
          h(
            "ul.mg-plist",
            null,
            others.map((m) =>
              h(
                "li",
                { dataset: { agent: m.id } },
                h("div.prov-head", null, h("b", null, m.name), h("span.chip", null, t(`models.kind.${m.kind}`)), m.provider ? h("span.stack-meta", null, m.provider) : null),
                m.role ? h("p.prov-note", null, m.role) : null,
              ),
            ),
          ),
        )
      : null,
  );
}

// ---------- adjust routing (editable boards) ----------

// Re-renders rebuild the page: remember whether the operator opened the section.
let adjustOpen = false;

function adjustSection(ctx, routing, roster) {
  return h(
    "details.mg-adjust",
    { open: adjustOpen, ontoggle: (e) => (adjustOpen = e.currentTarget.open) },
    // Set on click too: a re-render can land before the toggle event fires.
    h("summary", { onclick: (e) => (adjustOpen = !e.currentTarget.parentElement.open) }, h("h2", null, t("models.adjust"))),
    routing.length ? h("h3.mg-adjust-h", null, t("mg.adjust.tasks")) : null,
    h("div.stack-rows", null, routing.map((row) => rowCard(ctx, row, { taskClass: row.taskClass }, classLabel(row.taskClass)))),
    roster.length ? h("h3.mg-adjust-h", null, t("mg.adjust.members")) : null,
    h("div.stack-rows", null, roster.map((m) => rowCard(ctx, m, { agentId: m.id }, m.name))),
  );
}

function rowCard(ctx, row, target, title) {
  const override = latestOverride(ctx.state.routingOverrides, target);
  const model = override ? override.model || "auto" : shown(row, "model");
  const effort = override ? override.effort || "auto" : shown(row, "effort");
  const hint = resolvedHint(ctx.state, row, model, effort);
  const status = overrideStatus(row, override);
  return h(
    "article.card",
    { dataset: target.taskClass ? { task: target.taskClass } : { agent: target.agentId } },
    h("h3", null, title),
    target.taskClass ? h("p.stack-meta", null, `${t("models.primary")} · ${rosterName(ctx.state, row.primary)}`) : row.role ? h("p.stack-meta", null, row.role) : null,
    controls(ctx, target, model, effort),
    hint ? h("p.stack-hint", null, hint) : null,
    status ? h("p.stack-state", { dataset: { state: status } }, t(`models.${status}`)) : null,
  );
}

function controls(ctx, target, model, effort) {
  const ids = (ctx.state.roster || []).map((member) => member.id);
  if (model !== "auto" && !ids.includes(model)) ids.push(model);
  const selectId = `model-${target.taskClass || `m-${target.agentId}`}`;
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
          ctx.act(() => ctx.store.setRouting({ ...target, model: next, effort }), t("mg.act.routing"));
        },
      },
      h("option", { value: "auto", selected: model === "auto" }, t("models.auto")),
      ids.map((id) => h("option", { value: id, selected: model === id }, rosterName(ctx.state, id))),
    ),
    h(
      "div.seg",
      { role: "group", "aria-label": `${t("models.effort")} · ${target.taskClass || target.agentId}` },
      EFFORTS.map((next) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": effort === next ? "true" : "false",
            onclick: () => {
              if (next === effort) return;
              ctx.act(() => ctx.store.setRouting({ ...target, model, effort: next }), t("mg.act.routing"));
            },
          },
          effortLabel(next),
        ),
      ),
    ),
    model !== "auto" || effort !== "auto"
      ? h("button.btn", { type: "button", onclick: () => ctx.act(() => ctx.store.setRouting({ ...target, model: "auto", effort: "auto" }), t("mg.act.auto")) }, t("models.reset"))
      : null,
  );
}

// ---------- notes (what the Reference view used to hold) ----------

function notesSection(ctx, notes) {
  return h(
    "section",
    { "aria-labelledby": "mg-notes" },
    h("h2", { id: "mg-notes" }, t("mg.notes")),
    h("div.bento", { dataset: { reference: "true" } }, notes.map((p) => panelCard(p, { ctx }))),
  );
}
