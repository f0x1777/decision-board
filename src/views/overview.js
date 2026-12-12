import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { actionType, addDays, sprintProgress, confirmation, daysBetween, dueIn, fmtDay, isoDay, parseDay, previewDataset, questionFor, sprintRange, subline } from "../model.js";
import { comparePending } from "../decide.js";
import { staleItems } from "../evidence.js";
import { agentTree, countLabel } from "../writers.js";
import { blockingMark } from "./signals.js";
import { checklistItems, readChecklist, writeChecklist } from "../prefs.js";
import { panelsFor } from "../panels.js";
import { prTotals } from "../analytics.js";
import { goalsTable, panelCard } from "./panels.js";
import { hasModels, modelsSummary } from "../providers.js";
import { usageWindow } from "./models.js";
import { t as tr } from "../i18n.js";
import { actionBadge, agoTime, relTimeEl, avatar, dueLabel, kindIcon, laneDot, sprintBanner, statusIcon, topbar } from "./common.js";

export function sprintSeg(ctx, view) {
  const sprints = [...ctx.state.sprints].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 4);
  return h(
    "nav.seg",
    { "aria-label": tr("ui.sprint") },
    sprints.map((s) =>
      h("a", { href: ctx.href(view, null, { sprint: s.id === ctx.state.currentSprint ? null : s.id }), aria: { current: s.id === ctx.sprint.id ? "true" : null } }, s.name),
    ),
  );
}

export function overviewView(ctx) {
  const items = ctx.sprintItems;
  const r = sprintRange(ctx.sprint);
  const mine = items.filter((it) => ctx.turn(it) === "you").sort((a, b) => comparePending(a, b, ctx.state, ctx.now) || kindRank(a) - kindRank(b) || (a.due || "9").localeCompare(b.due || "9"));
  const key = ctx.sprint.keyDate;

  const dayN = Math.min(r.days, Math.max(0, daysBetween(r.start, ctx.today) + 1));
  const week = Math.min(r.weeks.length, Math.floor((dayN - 1) / 7) + 1);
  const weekLabel = ctx.sprint.weeks?.[week - 1];

  let heading;
  let lead;
  if (ctx.readOnly) {
    const scope = items.filter((i) => i.status !== "cancelled");
    const done = scope.filter((i) => i.status === "done").length;
    heading = `${ctx.sprint.name} closed with ${done} of ${scope.length} done`;
    lead = `${fmtDay(r.start)} – ${fmtDay(r.end)} · ${r.days} days`;
  } else {
    const n = mine.length;
    const by = key?.date ? ` before ${fmtDay(parseDay(key.date))}` : "";
    heading = n === 0 ? "Nothing needs you right now" : `${n} thing${n === 1 ? " needs" : "s need"} you${by}`;
    lead = [`Day ${dayN} of ${r.days}`, `Week ${week}${weekLabel ? `, ${weekLabel.toLowerCase()}` : ""}`, latestAgentCheck(ctx)].filter(Boolean).flatMap((part, i) => (i ? [" · ", part] : [part]));
  }

  return h(
    "section.view",
    { "aria-labelledby": "h-ov" },
    topbar(tn("nav.overview"), ctx.sprint.name, sprintSeg(ctx, "overview")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      items.length ? null : h("div.empty", null, h("b", null, "This sprint has no items"), "Add an item with an id and a title and it shows up here."),
      h(
        "div.ov",
        null,
        h("div.ov-h", null, h("div", null, h("h2", { id: "h-ov" }, heading), h("p", null, lead)), h("a.btn.pri", { href: ctx.href("inbox", null, {}) }, "Open inbox")),
        kpiStrip(ctx, items, mine),
        h(
          "div.bento",
          { dataset: { home: "true" } },
          heroCard(ctx, mine),
          progressCard(ctx, items),
          prCard(ctx, items),
          calendarCard(ctx, r),
          feedCard(ctx, items),
          doingCard(ctx, items),
          groupCard(ctx, items),
          modelsCard(ctx),
          goalsCard(ctx),
          panelsFor(ctx.state, "home").map((p) => panelCard(p, { ctx })),
        ),
        agentCard(ctx),
        progressChecklist(ctx),
      ),
    ),
  );
}

function progressChecklist(ctx) {
  const flags = readChecklist();
  if (flags.dismissed) return null;
  const items = checklistItems(ctx.state, flags);
  const done = items.filter((item) => item.done).length;
  return h(
    "section.card.check",
    { "aria-label": "Getting started" },
    h("h3", null, "Getting started", h("span.more", null, `${done} of ${items.length}`)),
    h(
      "ul",
      null,
      items.map((item) =>
        h(
          "li",
          null,
          h(
            item.href ? "a" : "span",
            { href: item.href ? ctx.href("inbox", null, {}) : null, class: item.done ? "done" : "", "data-check": item.id, "data-done": item.done ? "true" : "false" },
            h("span.tick", { "aria-hidden": "true" }),
            h("span.sr-only", null, item.done ? "Done. " : "Not done. "),
            item.label,
          ),
        ),
      ),
    ),
    h("div.foot", null, h("button.btn.ghost", { type: "button", onclick: () => { writeChecklist({ dismissed: true }); ctx.redraw(); } }, "Dismiss")),
  );
}

function agentCard(ctx) {
  const nodes = agentTree(ctx.state, ctx.now);
  if (!nodes.length) return null;
  return h("section.card.agents", { "aria-label": "Agents" }, h("h3", null, "Agents"), h("div.tree", null, nodes.map((node) => agentNode(ctx, node))));
}

function agentNode(ctx, node) {
  const meta = countLabel(node);
  return h(
    "div",
    null,
    h("a.node", { href: ctx.href("inbox", null, { agent: node.id, lane: null, tab: null }) }, h("span", null, node.name), meta ? h("span.meta", null, meta) : null),
    node.children.length ? h("div.kids", null, node.children.map((kid) => agentNode(ctx, kid))) : null,
  );
}

const kindRank = (it) => ({ confirm: 0, decision: 1, task: 2 })[it.kind] ?? 3;

function latestAgentCheck(ctx) {
  const last = ctx.state.activity.find((a) => ctx.person(a.actor)?.kind === "agent");
  if (!last) return null;
  const p = ctx.person(last.actor);
  return [`${p.name} active `, relTimeEl(last.at, ctx)];
}

function heroCard(ctx, mine) {
  const counts = { confirm: 0, decision: 0, task: 0 };
  for (const it of mine) counts[it.kind] = (counts[it.kind] || 0) + 1;
  const more = [counts.confirm && `${counts.confirm} confirm`, counts.decision && `${counts.decision} decide`, counts.task && `${counts.task} yours`].filter(Boolean).join(" · ");
  return h(
    "section.card.c-hero",
    { "aria-labelledby": "h-needs" },
    h("h3", { id: "h-needs" }, "Needs your decision", more ? h("span.more", null, more) : null),
    mine.length
      ? mine.slice(0, 9).map((it) => heroRow(ctx, it))
      : h("p.sub", { style: "margin:0" }, ctx.readOnly ? "Nothing was left waiting on you." : "Agents are working. New asks show up here and in the inbox."),
  );
}

function heroRow(ctx, it) {
  const href = ctx.itemHref(it);
  const owner = ctx.person(it.owner);
  const d = dueIn(it, ctx.today);
  let sub;
  let right;
  if (it.kind === "confirm") {
    const cs = confirmation(it, ctx.state);
    sub = `${[it.id, owner?.name || it.owner].filter(Boolean).join(" · ")} · ${cs.state === "expired" ? "object changed, confirm again" : "exact object ready"}`;
    right = h(`a.btn${cs.state === "expired" ? "" : ".sig"}`, { href, onclick: () => ctx.setPendingFocus("confirm"), "aria-label": `Review: ${it.title}` }, "Review");
  } else if (it.kind === "decision") {
    const q = questionFor(it, ctx.state);
    sub = `${[it.id, owner?.name || it.owner].filter(Boolean).join(" · ")} · ${q?.options?.length || 0} options${q?.recommended ? `, recommends ${q.recommended}` : ""}`;
    right = h("a.btn", { href, "aria-label": `Review: ${it.title}` }, "Review");
  } else {
    sub = subline(it.id, it.summary);
    right = d != null && d <= 3 ? h(`span.pill.${d < 0 ? "red" : "amb"}`, null, dueLabel(d)) : h("span.pill", null, "You");
  }
  const act = actionType(it, ctx.state);
  return h(
    "div.qrow",
    { dataset: { ...(act ? { act } : {}), ...previewDataset(it) } },
    kindIcon(it, "you"),
    h("div", { style: "min-width:0" }, h("a.stretch", { href }, h("div.t", null, it.title)), h("div.s", null, actionBadge(act), sub, " ", blockingMark(it, ctx.state, ctx.now))),
    right,
  );
}

function progressCard(ctx, items) {
  const sp = sprintProgress(items);
  const { done, moving, blocked } = sp;
  const total = sp.total || 1;
  const stale = staleItems(items, ctx.state.project, ctx.now).length;
  const pct = (x, t) => `${Math.round((x / (t || 1)) * 100)}%`;
  return h(
    "section.card.c-a",
    { "aria-labelledby": "h-prog" },
    h("h3", { id: "h-prog" }, "Sprint progress", h("a.an-jump", { href: ctx.href("analytics", null, { lane: null, tab: null }) }, "Analytics"), h("span.more", null, `${items.length} items`, stale ? h("span.stale", { dataset: { stale: String(stale) } }, ` · ${stale} stale`) : null)),
    h(
      "div.kpis",
      null,
      h("div.kpi", null, h("b", null, `${sp.pct}%`), h("span", null, "done")),
      h("div.kpi", null, h("b", null, String(moving)), h("span", null, "under way")),
      h("div.kpi", null, h("b", { style: blocked ? "color:var(--red)" : null }, String(blocked)), h("span", null, "blocked")),
    ),
    h(
      "div.lanes",
      { style: "margin-top:14px" },
      ctx.state.lanes.map((lane) => {
        const li = items.filter((i) => i.lane === lane.id);
        if (!li.length) return null;
        const c = (s) => li.filter((i) => i.status === s).length;
        const lp = sprintProgress(li);
        const seg = (s, color) => (c(s) ? h("i", { style: { width: pct(c(s), lp.total), background: color } }) : null);
        return h(
          "a.lrow",
          { href: ctx.href("inbox", null, { lane: lane.id, tab: null }), "aria-label": `${lane.name}: ${c("done")} of ${lp.total} done` },
          h("span.nm", null, laneDot(lane), lane.name),
          h("span.mix", { "aria-hidden": "true" }, seg("done", "var(--green)"), seg("in_review", "var(--violet)"), seg("in_progress", "var(--blue)"), seg("blocked", "var(--red)")),
          h("span.mono.sub", { style: "text-align:right" }, `${c("done")}/${lp.total}`),
        );
      }),
    ),
    h(
      "div.legend",
      { "aria-hidden": "true" },
      [["Done", "--green"], ["In review", "--violet"], ["In progress", "--blue"], ["Blocked", "--red"]].map(([l, v]) => h("span", null, h("i", { style: { background: `var(${v})` } }), l)),
    ),
  );
}

function prCard(ctx, items) {
  // Same source as Analytics: repoActivity in the sprint window plus linked PRs, de-duplicated by number.
  const range = sprintRange(ctx.sprint);
  const { byState, total } = prTotals(ctx.state, ctx.sprint.id, { start: isoDay(range.start), end: isoDay(range.end), tz: ctx.tz });
  const c = (s) => byState[s] || 0;
  const prs = { length: total };
  const tiles = [["draft", "Draft"], ["open", "Open"], ["review", "Review"], ["queued", "Queued"], ["merged", "Merged"]];
  return h(
    "section.card.c-b",
    { "aria-labelledby": "h-prs" },
    h("h3", { id: "h-prs" }, "Pull requests", h("a.an-jump", { href: ctx.href("analytics", null, { lane: null, tab: null }) }, "Analytics"), h("span.more", null, c("closed") ? `${prs.length} in sprint · ${c("closed")} closed` : `${prs.length} in sprint`)),
    h("div", { style: "display:flex;align-items:baseline;gap:10px;margin-bottom:14px;flex-wrap:wrap" }, h("span.big", null, String(c("merged"))), h("span.sub", null, "merged this sprint")),
    h("div.prs", null, tiles.map(([k, l]) => h("div", null, h("b", null, String(c(k))), h("span", null, l)))),
  );
}

function calendarCard(ctx, r) {
  const sprint = ctx.sprint;
  const ms = (ctx.state.milestones || []).filter((m) => m.sprint === sprint.id);
  const msDays = new Set(ms.map((m) => m.date));
  const off = new Set(sprint.offDays || []);
  const todayIso = isoDay(ctx.today);
  const keyIso = sprint.keyDate?.date;

  const cells = [];
  for (let i = 0; i < r.days; i++) {
    const d = addDays(r.start, i);
    const iso = isoDay(d);
    const cls = [
      iso < todayIso ? "past" : "",
      iso === todayIso ? "today" : "",
      off.has(iso) ? "off" : "",
      iso === keyIso ? "big-ms" : msDays.has(iso) ? "ms" : "",
    ].filter(Boolean);
    const label = [fmtDay(d), iso === todayIso ? "today" : "", off.has(iso) ? "day off" : "", ms.filter((m) => m.date === iso).map((m) => m.title).join(", ")].filter(Boolean).join(" · ");
    cells.push(h(`div${cls.length ? "." + cls.join(".") : ""}`, { title: label, role: "listitem", "aria-label": label }, String(d.getUTCDate())));
  }

  const upcoming = ms
    .filter((m) => ctx.readOnly || m.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);

  return h(
    "section.card.c-c",
    { "aria-labelledby": "h-cal" },
    h("h3", { id: "h-cal" }, "Sprint calendar", h("span.more", null, `${fmtDay(r.start)} – ${fmtDay(r.end)} · ${r.weeks.length} week${r.weeks.length === 1 ? "" : "s"}`)),
    h("div.strip", { role: "list", "aria-label": "Days of the sprint", style: { gridTemplateColumns: `repeat(${r.days},minmax(0,1fr))` } }, cells),
    h(
      "div.weeks",
      { style: { gridTemplateColumns: r.weeks.map((w) => `${w.days}fr`).join(" ") } },
      r.weeks.map((w) => h("div", { title: sprint.weeks?.[w.index] || "" }, h("b", null, `W${w.index + 1}`), " ", h("span", null, sprint.weeks?.[w.index] || ""))),
    ),
    upcoming.length
      ? h(
          "div",
          { style: "margin-top:14px;border-top:1px solid var(--edge)" },
          upcoming.map((m) => {
            const item = ctx.state.items.find((i) => i.milestone === m.id);
            const days = daysBetween(ctx.today, parseDay(m.date));
            const isKey = m.date === keyIso || m.major;
            const title = item ? h("a.stretch", { href: ctx.itemHref(item) }, h("div.t", null, m.title)) : h("div.t", null, m.title);
            return h(
              `div.qrow${isKey ? "" : ".plain"}`,
              null,
              h("span.mono", { style: isKey ? "color:var(--signal)" : "color:var(--mute)" }, String(parseDay(m.date).getUTCDate()).padStart(2, "0")),
              h("div", { style: "min-width:0" }, title),
              h(`span.pill${isKey ? ".sig" : ""}`, null, days < 0 ? "done" : dueLabel(days)),
            );
          }),
        )
      : null,
  );
}

function feedCard(ctx, items) {
  const ids = new Set(items.map((i) => i.id));
  const feed = ctx.state.activity.filter((a) => ids.has(a.item)).slice(0, 7);
  return h(
    "section.card.c-d.feed",
    { "aria-labelledby": "h-latest" },
    h("h3", { id: "h-latest" }, "Latest", h("a.more", { href: ctx.href("log", null, {}) }, "Log")),
    feed.length
      ? feed.map((a) => {
          const p = ctx.person(a.actor);
          const it = ctx.item(a.item);
          return h(
            "div.fe",
            null,
            avatar(p),
            h("p", null, it ? h("a.iid", { href: ctx.itemHref(it) }, it.id) : null, h("b", { style: "font-weight:500" }, p?.name || a.actor), " ", a.text),
            agoTime(a.at, ctx),
          );
        })
      : h("p.sub", { style: "margin:0" }, "No activity yet."),
  );
}

// ---------- home sections ----------

function kpiStrip(ctx, items, mine) {
  const n = (status) => items.filter((i) => i.status === status).length;
  const moving = n("in_progress") + n("in_review");
  const goals = ctx.state.goals || [];
  const tiles = [
    ["needs", String(mine.length), "need you", mine.length ? "var(--signal)" : null],
    ["moving", String(moving), "in progress", null],
    ["done", `${n("done")}/${items.length - n("cancelled")}`, "done", null],
    ["blocked", String(n("blocked")), "blocked", n("blocked") ? "var(--red)" : null],
  ];
  if (goals.length) tiles.push(["goals", `${goals.filter((g) => g.status === "achieved").length}/${goals.length}`, "goals met", null]);
  return h(
    "div.hk-row",
    { role: "list", "aria-label": "Summary", dataset: { homeKpis: "true" } },
    tiles.map(([k, value, label, color]) => h("div.hk", { role: "listitem", dataset: { kpi: k } }, h("b", { style: color ? { color } : null }, value), h("span", null, label))),
  );
}

const MOVING = new Set(["in_progress", "in_review"]);

function doingCard(ctx, items) {
  const moving = items.filter((i) => MOVING.has(i.status) && ctx.turn(i) !== "you").sort((a, b) => (a.due || "9").localeCompare(b.due || "9") || a.id.localeCompare(b.id));
  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-doing", dataset: { homeSection: "doing" } },
    h("h3", { id: "h-doing" }, "In progress", h("span.more", null, String(moving.length))),
    moving.length
      ? moving.slice(0, 8).map((it) => {
          const owner = ctx.person(it.agent || it.owner);
          return h(
            "div.qrow",
            { dataset: previewDataset(it) },
            statusIcon(it.status),
            h("div", { style: "min-width:0" }, h("a.stretch", { href: ctx.itemHref(it) }, h("div.t", null, it.title)), h("div.s", null, [it.id, owner?.name].filter(Boolean).join(" · "))),
            it.rigor ? h("span.chip", { title: it.rigorNote || null }, it.rigor) : h("span.pill", null, STATUS_TEXT[it.status] || it.status),
          );
        })
      : h("p.sub", { style: "margin:0" }, "Nothing is in progress right now."),
  );
}

const STATUS_TEXT = { in_progress: "In progress", in_review: "In review" };

function groupCard(ctx, items) {
  const groups = new Map();
  for (const it of items) {
    if (!it.group) continue;
    if (!groups.has(it.group)) groups.set(it.group, []);
    groups.get(it.group).push(it);
  }
  if (!groups.size) return null;
  const pct = (x, t) => `${Math.round((x / (t || 1)) * 100)}%`;
  return h(
    "section.card.c-h",
    { "aria-labelledby": "h-groups", dataset: { homeSection: "groups" } },
    h("h3", { id: "h-groups" }, "Progress by group", h("span.more", null, String(groups.size))),
    h(
      "div.lanes",
      null,
      [...groups].map(([id, list]) => {
        const c = (s) => list.filter((i) => i.status === s).length;
        const gp = sprintProgress(list);
        const seg = (s, color) => (c(s) ? h("i", { style: { width: pct(c(s), gp.total), background: color } }) : null);
        return h(
          "a.lrow",
          { href: ctx.href("inbox", null, { agent: id, lane: null, tab: null }), "aria-label": `${ctx.person(id)?.name || id}: ${c("done")} of ${gp.total} done` },
          h("span.nm", null, ctx.person(id)?.name || id),
          h("span.mix", { "aria-hidden": "true" }, seg("done", "var(--green)"), seg("in_review", "var(--violet)"), seg("in_progress", "var(--blue)"), seg("blocked", "var(--red)")),
          h("span.mono.sub", { style: "text-align:right" }, `${c("done")}/${gp.total}`),
        );
      }),
    ),
  );
}

function goalsCard(ctx) {
  const goals = ctx.state.goals || [];
  if (!goals.length) return null;
  return h(
    "section.card.c-w",
    { "aria-labelledby": "h-home-goals", dataset: { homeSection: "goals" } },
    h("h3", { id: "h-home-goals" }, "Goals", h("a.more", { href: ctx.href("goals", null, { lane: null, tab: null }) }, `All ${goals.length}`)),
    goalsTable(goals.slice(0, 6), ctx),
  );
}

function modelsCard(ctx) {
  if (!hasModels(ctx.state)) return null;
  const sum = modelsSummary(ctx.state, usageWindow(ctx));
  const lines = [];
  if (sum.providers) {
    lines.push(tr("overview.models.providers", { connected: sum.counts.connected, total: sum.providers }));
    const flags = [];
    if (sum.counts.limited) flags.push(["limited", tr("overview.models.limited", { n: sum.counts.limited })]);
    if (sum.counts.disabled) flags.push(["disabled", tr("overview.models.disabled", { n: sum.counts.disabled })]);
    if (sum.counts.not_configured) flags.push(["not_configured", tr("overview.models.notConfigured", { n: sum.counts.not_configured })]);
    if (flags.length) lines.push(h("span.mdl-flags", null, flags.map(([k, text]) => h(`span.pill.${k === "limited" ? "amb" : k === "disabled" ? "red" : "mut"}`, { dataset: { status: k } }, text))));
  }
  lines.push(sum.have ? tr("overview.models.runs", { n: sum.runs7 }) : tr("overview.models.noUsage"));
  if (sum.have && sum.idle) lines.push(h("span.pill.amb", { dataset: { idle: "count" } }, tr("overview.models.idle", { n: sum.idle })));
  return h(
    "section.card.c-w",
    { "aria-labelledby": "h-home-models", dataset: { homeSection: "models" } },
    h("h3", { id: "h-home-models" }, tr("overview.models"), h("a.more", { href: ctx.href("models", null, { lane: null, tab: null }) }, tr("overview.models.open"))),
    h("div.mdl-sum", null, lines.map((line) => h("p", null, line))),
  );
}
