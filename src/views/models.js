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
import { applier, assignmentRequest, measured, providerEnabled, providerState, requestState, switchRequest, unusable, wantedModel } from "../honest.js";
import { EFFORTS, classLabel, effortLabel, latestOverride, overrideStatus, resolvedHint, rigorLabels, rosterName, shown } from "../stack.js";

const AVAIL_PILL = { available: "grn", limited: "amb", disabled: "red" };
const PROVIDER_PILL = { connected: "grn", limited: "amb", disabled: "red", not_configured: "mut", paused: "amb", out_of_quota: "red", expired: "mut" };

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
        providersSection(ctx, editable, today),
        routing.length ? tasksSection(ctx, routing, editable) : null,
        groups.length ? tiersSection(ctx, groups, today) : null,
        rulesSection(state),
        usageSection(ctx),
        roster.some((m) => m.kind === "model") ? versionSection(ctx, editable) : null,
        any ? othersSection(ctx, roster) : null,
        roster.length && editable ? adjustSection(ctx, roster) : null,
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

// ---------- honest controls ----------

/** "Applied by X, 2 hours ago" when enforced; a preference says nothing per row. */
function enforcement(ctx, by) {
  return by ? h("p.hm-how", { dataset: { how: "applied" } }, t("hm.appliedBy", { by: by.by }), " ", relTimeEl(by.at, ctx, { abs: false })) : null;
}

/** Said once per section: what a dashed control is, or that the board is read-only. */
function sectionNote(id, editable, preferences) {
  if (!editable) return h("p.hm-how", { id }, t("hm.readonly"));
  return preferences ? h("p.hm-how", { id, dataset: { note: "preference" } }, t("hm.prefNote")) : null;
}

/** The requests made about a task, and the model/effort one as it stands now. */
function taskRequests(state, row) {
  const assignment = assignmentRequest(state.routingOverrides, row.taskClass);
  let override = latestOverride(state.routingOverrides, { taskClass: row.taskClass });
  // A newer default request replaces a fixed model.
  if (assignment && override && Date.parse(assignment.at) >= Date.parse(override.at)) override = { ...override, model: "auto" };
  return { assignment, override, all: [assignment, override] };
}

function memberRequests(state, m) {
  return [latestOverride(state.routingOverrides, { agentId: m.id }), versionPolicy(state, m).override];
}

function requestLine(status, what) {
  if (!status) return null;
  const text = status === "pending" ? `${t("models.pending")}${what ? ` · ${what}` : ""}` : status === "applied" ? t("models.applied") : t("hm.recorded");
  return h("p.stack-state", { dataset: { state: status } }, text);
}

/** Rows under a subheading per `group`; no subheading with fewer than two groups. */
function grouped(rows, render) {
  const groups = [...new Set(rows.map((r) => r.group || ""))];
  return groups.map((g) => [groups.length > 1 && g ? h("h3.hm-group", null, g) : null, render(rows.filter((r) => (r.group || "") === g))]);
}

// ---------- providers ----------

function providersSection(ctx, editable, today) {
  const providers = Array.isArray(ctx.state.providers) ? ctx.state.providers : [];
  if (!providers.length) return null;
  const usage = usageSummary(ctx.state, usageWindow(ctx));
  return h(
    "section",
    { "aria-labelledby": "hm-providers" },
    h("h2", { id: "hm-providers" }, t("models.providers")),
    sectionNote("hm-providers-note", editable, providers.some((p) => !applier(p, [switchRequest(ctx.state.routingOverrides, p.id)]))),
    grouped(providers, (list) => h("ul.card.hm-list", null, list.map((p) => providerRow(ctx, p, usage, editable, today)))),
  );
}

/** The published text, else the tasks whose default or backup model belongs to this provider. */
function providerUse(state, p) {
  if (p.usedFor) return p.usedFor;
  const mine = new Set((state.roster || []).filter((m) => providerFor(state, m)?.id === p.id).map((m) => m.id));
  const names = (pick) => (state.routing || []).filter((row) => mine.has(pick(row))).map(taskName).join(", ");
  const primary = names(wantedModel);
  const backup = names((row) => row.fallback);
  return [primary ? t("hm.defaultFor", { what: primary }) : "", backup ? t("hm.backupFor", { what: backup }) : ""].filter(Boolean).join(" · ") || t("hm.noUse");
}

function providerRow(ctx, p, usage, editable, today) {
  const { state: status, until } = providerState(p, today);
  const label = !status
    ? t("hm.state.unknown")
    : status === "expired"
      ? t(p.status === "paused" || p.status === "disabled" ? "hm.state.pauseExpired" : "hm.state.limitExpired", { date: day(until) })
      : until
        ? t(`hm.state.${status}Until`, { date: day(until) })
        : t(`hm.state.${status}`);
  const acc = usage.have ? usage.providers.get(p.id) : null;
  return h(
    "li.prov.hm-row",
    { dataset: { provider: p.id, status: p.status || "", state: status } },
    h(
      "div.hm-main",
      null,
      h(
        "div.prov-head",
        null,
        h("b", null, p.name),
        h(`span.pill.${PROVIDER_PILL[status] || "mut"}`, { dataset: { status } }, label),
        p.since ? h("span.stack-meta", null, t("provider.since", { date: day(p.since) })) : null,
        p.docsUrl ? h("a.prov-docs", { href: p.docsUrl, target: "_blank", rel: "noopener noreferrer" }, t("provider.docs")) : null,
      ),
      h("p.hm-use", null, providerUse(ctx.state, p)),
      p.note ? h("p.prov-note", null, p.note) : null,
      p.checkedAt || p.source
        ? h("p.stack-meta", null, p.checkedAt ? [t("hm.checked"), " ", relTimeEl(p.checkedAt, ctx, { abs: false })] : null, p.source ? `${p.checkedAt ? " · " : ""}${p.source}` : null)
        : null,
      acc ? h("div.usage.mg-pusage", { dataset: { usage: "provider" } }, bars(acc.series), h("p.stack-meta", null, usageLine(acc))) : null,
    ),
    providerSwitch(ctx, p, editable, today),
  );
}

function providerSwitch(ctx, p, editable, today) {
  const on = providerEnabled(p);
  const held = unusable(p, today);
  const value = held ? t("hm.wanted", { value: t(on ? "hm.on" : "hm.off") }) : t(on ? "hm.on" : "hm.off");
  const blocked = held ? h("p.hm-unusable", null, held.until ? t("hm.unusableUntil", { date: day(held.until) }) : t("hm.unusable")) : null;
  if (!editable) return h("div.hm-ctl", null, blocked, h("p.hm-value", null, value));
  const request = switchRequest(ctx.state.routingOverrides, p.id);
  const asked = request ? request.enabled : on;
  const by = applier(p, [request]);
  return h(
    "div.hm-ctl",
    null,
    blocked,
    h(
      `button.hm-switch${by ? "" : ".pref"}${held ? ".held" : ""}`,
      {
        type: "button",
        role: "switch",
        "aria-checked": on ? "true" : "false",
        "aria-label": t(by ? "hm.switch" : "hm.switchPref", { name: p.name }),
        "aria-describedby": by ? null : "hm-providers-note",
        dataset: { fk: `prov-${p.id}` },
        onclick: () => ctx.act(() => ctx.store.setRouting({ providerId: p.id, enabled: !asked }), t("hm.act")),
      },
      h("i", { "aria-hidden": "true" }),
      h("span", null, value),
    ),
    held ? null : enforcement(ctx, by),
    requestLine(requestState(p, request, request?.enabled === on), request && t(request.enabled ? "hm.on" : "hm.off")),
  );
}

// ---------- tasks: what we want, and what really ran ----------

function taskName(row) {
  return row.label || classLabel(row.taskClass);
}

function taskWhy(row) {
  if (row.description) return row.description;
  const key = `hm.why.${row.taskClass}`;
  const text = t(key);
  return text === key ? t("hm.why.none") : text;
}

function tasksSection(ctx, routing, editable) {
  return h(
    "section",
    { "aria-labelledby": "hm-tasks" },
    h("h2", { id: "hm-tasks" }, t("hm.tasks")),
    sectionNote("hm-tasks-note", editable, routing.some((row) => !applier(row, taskRequests(ctx.state, row).all))),
    grouped(routing, (list) => h("div.hm-tasks", null, list.map((row) => taskRow(ctx, row, editable)))),
  );
}

function taskRow(ctx, row, editable) {
  const state = ctx.state;
  const { assignment: request, override, all } = taskRequests(state, row);
  const wanted = wantedModel(row);
  const backup = row.fallback || "";
  const effort = override ? override.effort || "auto" : shown(row, "effort");
  const model = override ? override.model || "auto" : request ? "auto" : shown(row, "model");
  const hint = resolvedHint(state, row, model, effort);
  const by = applier(row, all);
  const asked = { primary: request?.primary ?? wanted, fallback: request?.fallback ?? backup };
  const pick = (key, current) => {
    const label = t(key === "primary" ? "hm.default" : "hm.backup");
    if (!editable) return h("div.hm-pick", { dataset: { pick: key } }, h("span.hm-k", null, label), current ? modelName(state, current) : h("span", null, t("hm.noBackup")));
    const ids = (state.roster || []).map((m) => m.id);
    if (current && !ids.includes(current)) ids.push(current);
    const other = asked[key === "primary" ? "fallback" : "primary"];
    return h(
      "div.hm-pick",
      { dataset: { pick: key } },
      h("span.hm-k", { "aria-hidden": "true" }, label),
      h(
        `select${by ? "" : ".pref"}`,
        {
          "aria-label": `${label} · ${taskName(row)}`,
          "aria-describedby": by ? null : "hm-tasks-note",
          dataset: { fk: `hm-${row.taskClass}-${key}` },
          onchange: (e) => e.target.value !== asked[key] && ctx.act(() => ctx.store.setRouting({ taskClass: row.taskClass, ...asked, [key]: e.target.value }), t("hm.act")),
        },
        key === "fallback" ? h("option", { value: "", selected: !asked[key] }, t("hm.noBackup")) : null,
        ids.filter((m) => m !== other || m === asked[key]).map((m) => h("option", { value: m, selected: m === asked[key] }, rosterName(state, m))),
      ),
      // The select holds what was asked for; this line holds what the board has.
      asked[key] !== current ? h("span.stack-hint", null, t("hm.onBoard", { name: current ? rosterName(state, current) : t("hm.noBackup") })) : null,
    );
  };
  const fixed = request && row.model && row.model !== "auto" && row.model !== request.primary;
  // After a default request only the effort of an older model entry is still awaited.
  const overrideMatches = override && (request ? (override.effort || "auto") === shown(row, "effort") : overrideStatus(row, override) === "applied");
  return h(
    "article.card.hm-task",
    { dataset: { task: row.taskClass } },
    h(
      "div.hm-want",
      null,
      h("div.hm-title", null, h("h3", null, taskName(row)), h("p.hm-use", null, taskWhy(row))),
      h("div.hm-picks", null, pick("primary", wanted), pick("fallback", backup)),
      editable ? effortControls(ctx, row, model, effort, by) : null,
      enforcement(ctx, by),
      requestLine(
        requestState(row, request, request?.primary === wanted && request?.fallback === backup),
        request &&
          [
            `${rosterName(state, request.primary)} / ${request.fallback ? rosterName(state, request.fallback) : t("hm.noBackup")}`,
            fixed ? t("hm.fixed", { name: rosterName(state, row.model) }) : "",
          ].filter(Boolean).join(" · "),
      ),
      requestLine(requestState(row, override, overrideMatches), override && `${override.model === "auto" ? t("models.auto") : rosterName(state, override.model)} · ${effortLabel(override.effort)}`),
      hint ? h("p.stack-hint", null, hint) : null,
      h(
        "details.hm-rigor",
        null,
        h("summary", null, t("hm.more")),
        row.reviewer ? h("p.stack-meta", null, `${t("models.when.reviewer")}: ${rosterName(state, row.reviewer)}`) : null,
        h("p.stack-meta.mg-rigor", null, `${t("models.when.rigor")}: `, rigorText(row)),
      ),
    ),
    ranBlock(state, row),
  );
}

function ranBlock(state, row) {
  const m = measured(row, state.roster);
  if (!m)
    return h(
      "div.hm-ran",
      { dataset: { ran: "none" } },
      h("p.hm-k", null, t("hm.ran")),
      h("p.hm-none", null, t("hm.notMeasured")),
      row.notMeasured ? h("p.stack-meta", null, row.notMeasured) : null,
    );
  return h(
    "div.hm-ran",
    { dataset: { ran: "measured" } },
    h("p.hm-k", null, t("hm.ran")),
    h("p.hm-rate", null, h("b", null, m.rate), " ", t("hm.match", { n: count(m.match), total: count(m.sample), name: rosterName(state, wantedModel(row)) })),
    h("ul.hm-runs", null, m.runs.map((r) => h("li", null, h("span", null, rosterName(state, r.model)), h("span.hm-track", { "aria-hidden": "true" }, h("i", { style: { width: `${(r.n / m.sample) * 100}%` } })), h("span.mono", null, count(r.n))))),
    h("p.stack-meta", null, [t("hm.period", { from: day(m.from), to: day(m.to) }), t("hm.source", { source: m.source }), m.unrecorded ? t("hm.unrecorded", { n: count(m.unrecorded) }) : ""].filter(Boolean).join(" · ")),
  );
}

function overrideState(row, override) {
  return requestState(row, override, overrideStatus(row, override) === "applied");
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
      editable ? sectionNote("hm-version-note", true, list.some((m) => !applier(m, memberRequests(state, m)))) : null,
      h("div.mg-vrows", null, list.map((m) => versionRow(ctx, m, editable))),
    ),
  );
}

function versionRow(ctx, m, editable) {
  const vp = versionPolicy(ctx.state, m);
  const by = applier(m, memberRequests(ctx.state, m));
  const status = requestState(m, vp.override, vp.status === "applied");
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
    { dataset: { agent: m.id, policy: vp.policy || "unset", how: by ? "applied" : "preference" } },
    h("div.mg-vname", null, modelName(ctx.state, m.id, m.name), h("span.stack-meta", null, `${t("mg.onBoard")} · ${boardText}${current.policy === "latest" && current.version ? ` (${current.version})` : ""}`)),
    h(`div.seg${by ? "" : ".pref"}`, { role: "group", "aria-label": group }, buttons),
    input,
    h("div.hm-vstate", null, enforcement(ctx, by), requestLine(status)),
  );
}

// ---------- providers, agents and tools ----------

function othersSection(ctx, roster) {
  const others = roster.filter((m) => m.kind !== "model");
  if (!others.length) return null;
  return h(
    "section.mg-others",
    { "aria-label": t("mg.agentsTools") },
    h(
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
    ),
  );
}

// ---------- adjust routing (editable boards) ----------

// Re-renders rebuild the page: remember whether the operator opened the section.
let adjustOpen = false;

function adjustSection(ctx, roster) {
  return h(
    "details.mg-adjust",
    { open: adjustOpen, ontoggle: (e) => (adjustOpen = e.currentTarget.open) },
    // Set on click too: a re-render can land before the toggle event fires.
    h("summary", { onclick: (e) => (adjustOpen = !e.currentTarget.parentElement.open) }, h("h2", null, t("mg.adjust.members"))),
    sectionNote("hm-members-note", true, roster.some((m) => !applier(m, memberRequests(ctx.state, m)))),
    h("div.stack-rows", null, roster.map((m) => rowCard(ctx, m))),
  );
}

function rowCard(ctx, row) {
  const target = { agentId: row.id };
  const override = latestOverride(ctx.state.routingOverrides, target);
  const model = override ? override.model || "auto" : shown(row, "model");
  const effort = override ? override.effort || "auto" : shown(row, "effort");
  const hint = resolvedHint(ctx.state, row, model, effort);
  const by = applier(row, memberRequests(ctx.state, row));
  return h(
    "article.card",
    { dataset: { agent: row.id } },
    h("h3", null, row.name),
    row.role ? h("p.stack-meta", null, row.role) : null,
    memberControls(ctx, row, model, effort, by),
    hint ? h("p.stack-hint", null, hint) : null,
    enforcement(ctx, by),
    requestLine(overrideState(row, override)),
  );
}

function memberControls(ctx, row, model, effort, by) {
  const target = { agentId: row.id };
  const ids = (ctx.state.roster || []).map((member) => member.id);
  if (model !== "auto" && !ids.includes(model)) ids.push(model);
  const selectId = `model-m-${row.id}`;
  return h(
    "div.stack-knobs",
    null,
    h("label", { for: selectId }, t("models.model")),
    h(
      `select${by ? "" : ".pref"}`,
      {
        id: selectId,
        dataset: { fk: selectId },
        onchange: (e) => {
          const next = e.target.value;
          if (next === model) return;
          ctx.act(() => ctx.store.setRouting({ ...target, model: next, effort }), t("mg.act.routing"));
        },
      },
      h("option", { value: "auto", selected: model === "auto" }, t("models.auto")),
      ids.map((id) => h("option", { value: id, selected: model === id }, rosterName(ctx.state, id))),
    ),
    effortButtons(ctx, target, model, effort, by),
    resetButton(ctx, target, model, effort),
  );
}

/** A task's effort, and a way back to auto. Default and backup have their own selects. */
function effortControls(ctx, row, model, effort, by) {
  const target = { taskClass: row.taskClass };
  return h("div.stack-knobs", null, effortButtons(ctx, target, model, effort, by), resetButton(ctx, target, model, effort));
}

const focusKey = (target, effort) => `eff-${target.taskClass || `m-${target.agentId}`}-${effort}`;

function effortButtons(ctx, target, model, effort, by) {
  return h(
    `div.seg${by ? "" : ".pref"}`,
    { role: "group", "aria-label": `${t("models.effort")} · ${target.taskClass || target.agentId}` },
    EFFORTS.map((next) =>
      h(
        "button",
        {
          type: "button",
          "aria-pressed": effort === next ? "true" : "false",
          dataset: { fk: focusKey(target, next) },
          onclick: () => {
            if (next === effort) return;
            ctx.act(() => ctx.store.setRouting({ ...target, model, effort: next }), t("mg.act.routing"));
          },
        },
        effortLabel(next),
      ),
    ),
  );
}

// Reset disappears once used: its focus key is the Auto button's, which comes first in the row.
function resetButton(ctx, target, model, effort) {
  return model !== "auto" || effort !== "auto"
    ? h("button.btn", { type: "button", dataset: { fk: focusKey(target, "auto") }, onclick: () => ctx.act(() => ctx.store.setRouting({ ...target, model: "auto", effort: "auto" }), t("mg.act.auto")) }, t("models.reset"))
    : null;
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
