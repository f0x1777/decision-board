// Models: one screen for which model does what (tiers, task matrix, escalation),
// how much each is used (runs and tokens), and each alias's version policy.
// Replaces the old Models and Reference pair. Every string from the board is a
// text node (h()), never markup.

import { h } from "../h.js";
import { relTimeEl } from "./common.js";
import { pageHead, sortableTable } from "../ui.js";
import { clip } from "../text.js";
import { isMoving } from "../counts.js";
import { isoDay, parseDay, sprintRange } from "../model.js";
import { getLocale, t } from "../i18n.js";
import { hasModels, modelLabel, providerFor, usageSummary } from "../providers.js";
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

// Sections and request panels the operator opened; a re-render rebuilds the page.
const openSet = new Set();

/** A <details> that stays open across re-renders. Set on click too: a re-render can land before the toggle event. */
function fold(key, cls, summary, ...body) {
  return h(
    `details.${cls}`,
    { open: openSet.has(key), ontoggle: (e) => (e.currentTarget.open ? openSet.add(key) : openSet.delete(key)) },
    h("summary", { dataset: { fk: `fold-${key}` }, onclick: (e) => (e.currentTarget.parentElement.open ? openSet.delete(key) : openSet.add(key)) }, summary),
    ...body,
  );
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
  return h(
    "section.view",
    { "aria-labelledby": "h-models" },
    pageHead({ id: "h-models", title: t("models.title"), sub: any ? t("md.sub") : "" }),
    h(
      "div.scroll",
      null,
      h(
        "div.stack-view.models-view",
        null,
        any ? leadBlock(state, editable) : null,
        any ? runningSection(ctx) : null,
        routing.length ? tasksSection(ctx, routing, editable) : null,
        providersSection(ctx, editable, today),
        usageSection(ctx),
        groups.length || roster.some((m) => m.kind !== "model") || state.modelGuide ? guideSection(ctx, groups, roster, today) : null,
        roster.length && (editable || roster.some((m) => m.kind === "model")) ? adjustSection(ctx, roster, editable) : null,
        notes.length ? notesSection(ctx, notes) : null,
        !any && !notes.length ? h("div.empty", null, h("b", null, t("models.empty.title")), t("models.empty.body")) : null,
      ),
    ),
  );
}

/** What is in progress right now, by the model each card declares. Declared, not measured. */
function runningSection(ctx) {
  const moving = ctx.sprintItems.filter(isMoving);
  const by = new Map();
  for (const it of moving) {
    const key = modelLabel(ctx.state, it.model);
    by.set(key, [...(by.get(key) || []), it]);
  }
  const groups = [...by].sort((a, b) => (a[0] === "") - (b[0] === "") || b[1].length - a[1].length);
  return h(
    "section.md-now",
    { "aria-labelledby": "md-now" },
    h("h2", { id: "md-now" }, t("md.now")),
    h("p.section-lead", null, t("md.nowLead")),
    groups.length
      ? h(
          "div.md-runs",
          null,
          groups.map(([name, list]) =>
            fold(
              `run-${name}`,
              "md-run",
              [
                h("b", null, name || t("md.noModel")),
                h("span.md-bar", { "aria-hidden": "true" }, h("i", { style: { width: `${(list.length / moving.length) * 100}%` } })),
                h("span.md-n", null, t(list.length === 1 ? "md.task1" : "md.tasksN", { n: list.length })),
              ],
              h("ul", null, list.map((it) => h("li", null, h("a", { href: ctx.itemHref(it) }, it.title)))),
            ),
          ),
        )
      : h("p.stack-meta", null, t("md.nothingNow")),
  );
}

function guideSection(ctx, groups, roster, today) {
  return fold(
    "guide",
    "md-guide",
    h("h2", null, t("md.guide")),
    groups.length ? tiersSection(ctx, groups, today) : null,
    rulesSection(ctx.state),
    othersSection(ctx, roster),
  );
}

/** Kept so older callers keep working. */
export const stackView = modelsView;

function leadBlock(state, editable) {
  const guide = state.modelGuide || {};
  return h(
    "div.mg-lead",
    null,
    guide.lead ? h("p.mg-lead-text", null, guide.lead) : h("p.stack-lead", null, editable ? t("md.leadEdit") : t("models.lead.readonly")),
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
  const pill = availPill(av);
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
      h(`span.pill.${pill.tone}`, { dataset: { status: av.status }, title: p?.note || "" }, pill.text),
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

/** A limit whose date has passed is not proof that the model works again: say so. */
export function availPill(av) {
  if (av.reason === "limit-ended") return { tone: "amb", text: t("hm.state.limitExpired", { date: day(av.until) }) };
  if (av.status === "limited" && av.until) return { tone: AVAIL_PILL.limited, text: t("mg.avail.limitedUntil", { date: day(av.until) }) };
  return { tone: AVAIL_PILL[av.status], text: t(`mg.avail.${av.status}`) };
}

/** Long board text: cut at a word, the rest one click away. */
function longText(text, key, cls = "") {
  const full = String(text || "");
  if (full.length <= 160) return h(`p${cls}`, null, full);
  return fold(key, "md-more", clip(full, 160), h(`p${cls}`, null, full));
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
    sectionNote("hm-providers-note", editable, providers.some((p) => !applier(p))),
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
  const mapped = (ctx.state.roster || []).some((m) => providerFor(ctx.state, m)?.id === p.id);
  const acc = usage.have && mapped ? usage.providers.get(p.id) : null;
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
      p.note ? longText(p.note, `note-${p.id}`, ".prov-note") : null,
      p.checkedAt || p.source
        ? h("p.stack-meta", null, p.checkedAt ? [t("hm.checked"), " ", relTimeEl(p.checkedAt, ctx, { abs: false })] : null, p.source ? `${p.checkedAt ? " · " : ""}${p.source}` : null)
        : null,
      acc
        ? h("div.usage.mg-pusage", { dataset: { usage: "provider" } }, bars(acc.series), h("p.stack-meta", null, usageLine(acc, staleness(ctx))))
        : h("p.stack-meta", { dataset: { usage: "unknown" } }, usage.have ? t("md.noModelsForProvider") : t("md.noData")),
    ),
    providerSwitch(ctx, p, editable, today),
  );
}

function providerSwitch(ctx, p, editable, today) {
  const on = providerEnabled(p);
  const held = unusable(p, today);
  const value = held ? t("hm.wanted", { value: t(on ? "hm.on" : "hm.off") }) : t(on ? "hm.on" : "hm.off");
  const blocked = held ? h("p.hm-unusable", null, held.until ? t("hm.unusableUntil", { date: day(held.until) }) : t("hm.unusable")) : null;
  const request = switchRequest(ctx.state.routingOverrides, p.id);
  const asked = request ? request.enabled : on;
  const line = requestLine(requestState(p, request, request?.enabled === on), request && t(request.enabled ? "hm.on" : "hm.off"));
  const send = () => ctx.act(() => ctx.store.setRouting({ providerId: p.id, enabled: !asked }), t("hm.act"));
  // A switch is drawn only when something confirmed it applies this value. Otherwise: the value, and a request.
  if (!editable || !applier(p))
    return h(
      "div.hm-ctl",
      null,
      blocked,
      h("p.hm-value", null, value),
      editable ? h("button.btn", { type: "button", dataset: { fk: `prov-${p.id}` }, "aria-describedby": "hm-providers-note", onclick: send }, t(asked ? "md.askOff" : "md.askOn", { name: p.name })) : null,
      line,
    );
  return h(
    "div.hm-ctl",
    null,
    blocked,
    h(
      `button.hm-switch${held ? ".held" : ""}`,
      { type: "button", role: "switch", "aria-checked": on ? "true" : "false", "aria-label": t("hm.switch", { name: p.name }), dataset: { fk: `prov-${p.id}` }, onclick: send },
      h("i", { "aria-hidden": "true" }),
      h("span", null, value),
    ),
    held ? null : enforcement(ctx, applier(p, [request])),
    line,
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
    h("p.section-lead", null, t("md.tasksLead")),
    sectionNote("hm-tasks-note", editable, routing.some((row) => !applier(row))),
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
  const live = editable && Boolean(applier(row));
  const asked = { primary: request?.primary ?? wanted, fallback: request?.fallback ?? backup };
  const keyLabel = (key) => t(key === "primary" ? "hm.default" : "hm.backup");
  const value = (key, current) =>
    h("div.hm-pick", { dataset: { pick: key } }, h("span.hm-k", null, keyLabel(key)), current ? modelName(state, current) : h("span", null, t("hm.noBackup")));
  const pick = (key, current) => {
    const label = keyLabel(key);
    const ids = (state.roster || []).map((m) => m.id);
    if (current && !ids.includes(current)) ids.push(current);
    const other = asked[key === "primary" ? "fallback" : "primary"];
    return h(
      "div.hm-pick",
      live ? { dataset: { pick: key } } : null,
      h("span.hm-k", { "aria-hidden": "true" }, label),
      h(
        "select",
        {
          "aria-label": `${label} · ${taskName(row)}`,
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
      h("div.hm-picks", null, live ? [pick("primary", wanted), pick("fallback", backup)] : [value("primary", wanted), value("fallback", backup)]),
      live ? effortControls(ctx, row, model, effort, by) : null,
      !live && editable
        ? fold(
            `ask-${row.taskClass}`,
            "hm-ask",
            t("md.askChange"),
            h("p.stack-meta", null, t("md.askNote")),
            h("div.hm-picks", null, pick("primary", wanted), pick("fallback", backup)),
            effortControls(ctx, row, model, effort, by),
          )
        : null,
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
      fold(
        `rigor-${row.taskClass}`,
        "hm-rigor",
        t("hm.more"),
        row.reviewer ? h("p.stack-meta", null, `${t("models.when.reviewer")}: ${rosterName(state, row.reviewer)}`) : null,
        h("p.stack-meta.mg-rigor", null, `${t("models.when.rigor")}: `, rigorText(row)),
      ),
    ),
    ranBlock(ctx, row),
  );
}

const DAY_MS = 86400000;

function ranBlock(ctx, row) {
  const state = ctx.state;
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
    daysBefore(isoDay(ctx.today), m.to) > 2 ? h("span.pill.amb", { dataset: { old: "true" } }, t("md.oldMeasure", { date: day(m.to) })) : null,
    h("p.hm-rate", null, h("b", null, m.rate), " ", t("hm.match", { n: count(m.match), total: count(m.sample), name: rosterName(state, wantedModel(row)) })),
    h("ul.hm-runs", null, m.runs.map((r) => h("li", null, h("span", null, rosterName(state, r.model)), h("span.hm-track", { "aria-hidden": "true" }, h("i", { style: { width: `${(r.n / m.sample) * 100}%` } })), h("span.mono", null, count(r.n))))),
    h("p.stack-meta", null, [t("hm.period", { from: day(m.from), to: day(m.to) }), t("hm.source", { source: m.source }), m.unrecorded ? t("hm.unrecorded", { n: count(m.unrecorded) }) : ""].filter(Boolean).join(" · ")),
  );
}

function overrideState(row, override) {
  return requestState(row, override, overrideStatus(row, override) === "applied");
}

const daysBefore = (today, date) => Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);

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

/** How old the usage feed is: { known, old, noWeek }. A feed older than the 7-day window says nothing about it. */
function staleness(ctx) {
  const at = Date.parse(ctx.state.usageMeta?.generatedAt || "");
  if (Number.isNaN(at)) return { known: false, old: false, noWeek: false };
  const age = (ctx.now.getTime() - at) / DAY_MS;
  return { known: true, old: age > 1, noWeek: age > 7 };
}

/** What a model is for: its tasks on this board, else what the board says about it. */
function modelUse(state, m) {
  const names = (pick) => (state.routing || []).filter((row) => pick(row) === m.id).map(taskName).join(", ");
  const primary = names(wantedModel);
  const backup = names((row) => row.fallback);
  const tasks = [primary ? t("hm.defaultFor", { what: primary }) : "", backup ? t("hm.backupFor", { what: backup }) : ""].filter(Boolean).join(" · ");
  if (tasks) return tasks;
  if (Array.isArray(m.usedFor) && m.usedFor.length) return m.usedFor.map(classLabel).join(", ");
  return clip(m.bestFor || m.role || "", 100) || t("hm.noUse");
}

let usageSort = null;

function usageSection(ctx) {
  const state = ctx.state;
  const roster = Array.isArray(state.roster) ? state.roster : [];
  const published = Array.isArray(state.usage) && state.usage.length > 0;
  if (!published) {
    return roster.length ? h("section", { "aria-labelledby": "mg-usage" }, h("h2", { id: "mg-usage" }, t("mg.usage")), h("p.stack-meta", null, t("usage.none"))) : null;
  }
  const used = usageByModel(state, usageWindow(ctx));
  const summary = usageSummary(state, usageWindow(ctx));
  // Every model of the board has a row; one without records shows that, not a zero.
  const rows = [
    ...used,
    ...roster.filter((m) => m.kind === "model" && !used.some((r) => r.id === m.id)).map((m) => ({ id: m.id, name: m.name || m.id, runs7: 0, runsSprint: 0, tokens7: null, tokensSprint: null, none: true })),
  ].map((r) => ({ ...r, member: roster.find((m) => m.id === r.id), acc: summary.members.get(r.id) }));
  const fresh = staleness(ctx);
  const meta = state.usageMeta || {};
  const max = Math.max(1, ...used.map((r) => r.tokensSprint || 0));
  const withCost = rows.some((r) => (r.acc?.costUsd || 0) > 0);
  const top = used.find((r) => r.tokensSprint > 0);
  const num = (r, v) => (r.none ? h("span.mg-unknown", null, t("md.noRuns")) : count(v));
  const tokens = (r, v, partial) => (r.none ? "–" : tokenCell(v, partial));
  const col = (id, label, value, render, extra = {}) => ({ id, label, value, render, ...extra });
  const columns = [
    col("model", t("mg.col.model"), (r) => r.name, (r) => h("span", { dataset: { member: r.id } }, modelName(state, r.id, r.name))),
    col("use", t("md.col.use"), (r) => modelUse(state, r.member || { id: r.id })),
    col("runs7", t("mg.col.runs7"), (r) => (fresh.noWeek || r.none ? null : r.runs7), (r) => (fresh.noWeek ? h("span.mg-unknown", null, t("md.noData")) : num(r, r.runs7)), { num: true }),
    col("tokens7", t("mg.col.tokens7"), (r) => (fresh.noWeek ? null : r.tokens7), (r) => (fresh.noWeek ? "–" : tokens(r, r.tokens7, r.partial7)), { num: true }),
    col("runsSprint", t("mg.col.runsSprint"), (r) => (r.none ? null : r.runsSprint), (r) => num(r, r.runsSprint), { num: true }),
    col("tokensSprint", t("mg.col.tokensSprint"), (r) => r.tokensSprint, (r) => tokens(r, r.tokensSprint, r.partialSprint), { num: true }),
    col("share", t("mg.col.share"), (r) => r.acc?.share || null, (r) => h("span", { dataset: { col: "share" } }, r.acc?.share > 0 ? `${Math.round(r.acc.share * 100)}%` : "–"), { num: true }),
    col("last", t("mg.col.last"), (r) => r.acc?.lastUsed || null, (r) => h("span", { dataset: { col: "last" } }, r.acc?.lastUsed ? day(r.acc.lastUsed) : t("usage.never"))),
    col("trend", t("mg.col.trend"), (r) => (r.none ? null : r.runs7), (r) => h("span.mg-trend", { dataset: { col: "trend" } }, r.acc && !fresh.noWeek && !r.none ? bars(r.acc.series) : "–")),
    ...(withCost ? [col("cost", t("mg.col.cost"), (r) => r.acc?.costUsd || null, (r) => h("span", { dataset: { col: "cost" } }, r.acc?.costUsd > 0 ? t("usage.cost", { n: r.acc.costUsd.toFixed(2) }) : "–"), { num: true })] : []),
  ];
  const table = sortableTable({
    label: t("mg.usageTable"),
    sortLabel: t("md.sortBy"),
    columns,
    rows,
    sort: usageSort || { id: "tokensSprint", dir: "desc" },
    locale: lang(),
    onSort: (next) => (usageSort = next),
  });
  table.classList.add("mg-utbl");
  table.dataset.table = "usage";
  return h(
    "section",
    { "aria-labelledby": "mg-usage" },
    h("h2", { id: "mg-usage" }, t("mg.usage")),
    h(
      "div.card.mg-usage",
      null,
      h(
        "p.mg-fresh",
        { dataset: { fresh: fresh.known ? "stamped" : "unknown" } },
        fresh.known ? [t("mg.fresh"), " ", relTimeEl(meta.generatedAt, ctx, { abs: true })] : t("mg.freshUnknown"),
        fresh.old ? h("span.pill.amb", { dataset: { old: "true" } }, t("md.oldData")) : null,
        meta.note ? h("span.stack-hint", null, ` · ${meta.note}`) : null,
      ),
      used.length
        ? h(
            "div.mg-bars",
            { role: "img", "aria-label": `${t("mg.bars")}: ${used.map((r) => `${r.name} ${r.tokensSprint == null ? t("mg.tokens.unknown") : compactNumber(r.tokensSprint)}`).join(", ")}` },
            h("p.mg-bars-t", null, t("mg.bars"), top ? h("b", null, ` · ${t("md.topModel", { name: top.name, share: Math.round((top.tokensSprint / used.reduce((n, r) => n + (r.tokensSprint || 0), 0)) * 100) })}`) : null),
            used.map((r) =>
              h(
                "div.mg-bar",
                { dataset: { member: r.id }, title: r.tokensSprint == null ? t("mg.tokens.unknownWhy") : `${r.name} · ${count(r.tokensSprint)}` },
                h("span.mg-bar-n", null, r.name),
                h("span.mg-bar-track", null, r.tokensSprint ? h("i", { style: { width: `${Math.max(1.5, (r.tokensSprint / max) * 100)}%` } }) : null),
                h("span.mg-bar-v", null, tokenCell(r.tokensSprint, r.partialSprint)),
              ),
            ),
          )
        : h("p.stack-meta", null, t("mg.noRecent")),
      table,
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

function usageLine(acc, fresh) {
  const runs = fresh.noWeek ? t("md.noWeek") : acc.runs7 === 1 ? t("usage.run7") : t("usage.runs7", { n: acc.runs7 });
  const parts = [runs, t("usage.runsSprint", { n: acc.runsSprint })];
  if (acc.share > 0) parts.push(t("usage.share", { n: Math.round(acc.share * 100) }));
  parts.push(acc.lastUsed ? t("usage.last", { date: day(acc.lastUsed) }) : t("usage.never"));
  return parts.join(" · ");
}

// ---------- version policy ----------

function versionSection(ctx, editable) {
  const state = ctx.state;
  const list = state.roster.filter((m) => m.kind === "model");
  if (!list.length) return null;
  return h(
    "section",
    { "aria-labelledby": "mg-version" },
    h("h3", { id: "mg-version" }, t("mg.versionPolicy")),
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
  const by = applier(m, memberRequests(ctx.state, m));
  const live = Boolean(applier(m));
  const status = requestState(m, vp.override, vp.status === "applied");
  const current = vp.board || { policy: vp.policy, version: vp.version };
  const boardText = current.policy ? policyText(current) : t("mg.policyUnset");
  const group = `${t("mg.versionPolicy")} · ${m.name}`;
  if (!editable)
    return h(
      "div.mg-vrow",
      { dataset: { agent: m.id, policy: vp.policy || "unset", how: "readonly" } },
      h("div.mg-vname", null, modelName(ctx.state, m.id, m.name), h("span.stack-meta", null, `${t("mg.onBoard")} · ${boardText}${current.policy === "latest" && current.version ? ` (${current.version})` : ""}`)),
    );
  const set = (policy, version) => ctx.act(() => ctx.store.setRouting({ agentId: m.id, versionPolicy: policy, ...(version != null ? { version } : {}) }), t("mg.act.version"));
  const input = h("input.mg-vin", {
    type: "text",
    value: vp.policy === "pinned" ? vp.version || "" : m.version || "",
    "aria-label": t("mg.pinVersion", { name: m.name }),
    placeholder: m.version || t("mg.versionPh"),
    maxlength: "60",
    disabled: vp.policy !== "pinned",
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
    { dataset: { agent: m.id, policy: vp.policy || "unset", how: live ? "applied" : "preference" } },
    h("div.mg-vname", null, modelName(ctx.state, m.id, m.name), h("span.stack-meta", null, `${t("mg.onBoard")} · ${boardText}${current.policy === "latest" && current.version ? ` (${current.version})` : ""}`)),
    h("div.seg", { role: "group", "aria-label": group }, buttons),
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
            m.role ? longText(m.role, `other-${m.id}`, ".prov-note") : null,
          ),
        ),
      ),
    ),
  );
}

// ---------- changes: version policy and per-member model and effort ----------

function adjustSection(ctx, roster, editable) {
  const unenforced = roster.some((m) => !applier(m));
  return fold(
    "adjust",
    "mg-adjust",
    h("h2", null, t(editable ? "md.changes" : "md.versions")),
    editable && unenforced ? h("p.stack-meta", { dataset: { note: "preference" } }, t("md.askNote")) : null,
    versionSection(ctx, editable),
    editable ? [h("h3.mg-adjust-h", null, t("mg.adjust.members")), h("div.stack-rows", null, roster.map((m) => rowCard(ctx, m)))] : null,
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
    row.role ? longText(row.role, `role-${row.id}`, ".stack-meta") : null,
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
      "select",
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
    "div.seg",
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
