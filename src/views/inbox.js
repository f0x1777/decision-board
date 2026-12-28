import { h, icon } from "../h.js";
import { entriesForItem, pendingEntries } from "../delivery.js";
import { t as tn, tc, lazyPair } from "../i18n.js";
import { isSectionCollapsed, writeSectionCollapsed, writeSectionsCollapsed } from "../prefs.js";
import {
  STATUSES, actionCounts, actionType, attachmentPreviewUrl, confirmation, dueIn, fmtDay, fmtStamp, formatByteCount, lastBy,
  issueCoverage, linkAttachmentName, linkCountLabel, linkStateSummary, parseDay, previewDataset, itemQuestions, questionFor, safeUrl, explicitUrl, stepsByWho, turn, detailBrief, subline, taskBlockers,
  WAIT_KINDS, WAIT_UNSPECIFIED, waitKind, waitingOnOf,
} from "../model.js";
import { attachmentRefusal, classifyFile } from "../store.js";
import { actionBadge, actionChips, actionSummary, getActionFilter, setActionFilter, agoTime, relTimeEl, avatar, confirmInPlace, dueLabel, face, issueBar, issueDetail, kindIcon, workLine, laneDot, shortDay, fromPill, sprintBanner, statusPill, topbar } from "./common.js";
import { armSound, playSound } from "../sound.js";
import { SETS, inSet } from "../counts.js";
import { actionOf, askedAtOf, askedInfo, needsOperator, noteAddressee, replyOnly } from "../action.js";
import { acceptTarget, confirmDiff, isStuck, recommendationOf } from "../decide.js";
import { renderMermaid } from "../mermaid.js";
import { renderVisuals } from "../visuals.js";
import { questionShownInPairs, renderComparisons } from "./compare.js";
import { isStaleItem, itemStaleAfterHours } from "../evidence.js";
import { actionBody, askedLine, copyButton, noActionNotice, adviceNote, blockingMark, diffBlock, missingRefNotice, workChips } from "./signals.js";
import { byList, rosterName } from "../stack.js";
import { modelLabel } from "../providers.js";
import { t as tx } from "../i18n.js";
import { rigorValues } from "../panels.js";
import { itemDecisions } from "./register.js";
import { nestRows, nestedOrder } from "../nested.js";
import { nestGroupLabel, nestedBlock, nestedCrumb } from "./nested.js";
import { contextBlock } from "./context.js";
import { daysBetween, sprintProgress, sprintRange } from "../model.js";
import { emptyState, pageHead, stat, statusMix } from "../ui.js";

const TABS = [
  lazyPair("open", "s.app.open2"),
  lazyPair("waiting", "s.inbox.waiting"),
  lazyPair("resolved", "s.inbox.resolved"),
];
const TAB_OF_TURN = { you: "open", waiting: "waiting", resolved: "resolved" };

/** Href of the next still-open row, computed before the overlay changes. */
function nextOpenHref(ctx, currentItem) {
  const all = inboxGroups(ctx).flatMap((g) => g.items);
  const i = all.findIndex((x) => x.id === currentItem.id);
  const next = i >= 0 ? all[i + 1] : null;
  // Same list and filters as the row that was just handled.
  return ctx.href("inbox", next ? next.id : null, {});
}

function undoOf(ctx, itemId, label) {
  return () => {
    const eventId = ctx.store.lastCommitted();
    return eventId ? { eventId, itemId, label } : null;
  };
}

/** "Nothing…" is the low-risk answer and stays one click. */
function needsSecondConfirm(text) {
  const t = String(text || "").trim();
  if (!t || t === "—" || t === "-") return false;
  return !/^(?:nothing|nada)\b/i.test(t);
}

const KIND_ORDER = { confirm: 0, decision: 1, task: 2 };
const DUE_GROUPS = ["overdue", "today", "tomorrow", "week", "later", "none"];
function dueGroup(it, today) {
  const days = dueIn(it, today);
  if (days == null || Number.isNaN(days)) return "none";
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return days <= 7 ? "week" : "later";
}

/** "Due today", "Due Dec 14", "Overdue since Dec 2". Empty without a date or once resolved. */
function dueText(ctx, it) {
  const days = dueIn(it, ctx.today);
  if (days == null || Number.isNaN(days) || it.status === "done" || it.status === "cancelled") return "";
  if (days === 0) return tn("inbox.row.today");
  if (days === 1) return tn("inbox.row.tomorrow");
  return tn(days < 0 ? "inbox.row.overdue" : "s.inbox.due", { 0: shortDay(parseDay(it.due)) });
}

const byDue = (a, b) => (a.due || "9999") .localeCompare(b.due || "9999") || a.id.localeCompare(b.id);

/** Groups for the current tab, in display order. Exported for j/k. */
export function inboxGroups(ctx) {
  const tab = currentTab(ctx);
  if (Object.hasOwn(SETS, tab)) return statusGroups(ctx, inSet(tab, ctx.visibleItems, ctx).sort(byDue));
  let items = ctx.visibleItems.filter((it) => TAB_OF_TURN[ctx.turn(it)] === tab).sort(byDue);
  if (tab === "open") {
    const only = getActionFilter();
    if (only) items = items.filter((it) => actionType(it, ctx.state) === only);
    // By urgency. Within a day: confirmations first, then decisions, then tasks.
    const sorted = [...items].sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9) || byDue(a, b));
    return DUE_GROUPS.map((key) => ({ key: `due-${key}`, title: tn(`inbox.when.${key}`), sub: "", items: nestedOrder(sorted.filter((it) => dueGroup(it, ctx.today) === key)) })).filter((g) => g.items.length);
  }
  if (tab === "waiting") {
    const order = { blocked: 0, in_review: 1, in_progress: 2, todo: 3 };
    const sorted = items.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || byDue(a, b));
    // One section per reason, in a fixed order: what waits on the operator comes first, "not started" last.
    return [...WAIT_KINDS, WAIT_UNSPECIFIED]
      .map((kind) => ({ key: `wait-${kind}`, title: tn(`wait.group.${kind}`), sub: "", items: nestedOrder(sorted.filter((it) => waitKind(it) === kind)) }))
      .filter((g) => g.items.length);
  }
  return [{ key: "resolved", title: tn("s.inbox.resolved"), sub: "", items: nestedOrder(items) }].filter((g) => g.items.length);
}

/** A counted set: what waits on the operator first, then by status. */
function statusGroups(ctx, items) {
  const you = (it) => ctx.turn(it) === "you";
  return [
    { key: "set-you", title: tn("counts.forYou"), items: items.filter(you) },
    ...["in_progress", "in_review", "blocked", "todo", "done"].map((status) => ({ key: `set-${status}`, title: tn(`counts.status.${status}`), items: items.filter((it) => !you(it) && (it.status || "todo") === status) })),
  ]
    .filter((g) => g.items.length)
    .map((g) => ({ ...g, sub: "", items: nestedOrder(g.items) }));
}

export function currentTab(ctx) {
  if (ctx.route.tab && (Object.hasOwn(SETS, ctx.route.tab) || TABS.some(([k]) => k === ctx.route.tab))) return ctx.route.tab;
  const sel = ctx.route.id && ctx.item(ctx.route.id);
  if (sel) return TAB_OF_TURN[ctx.turn(sel)] || "open";
  return "open";
}

export function selectedItem(ctx) {
  const explicit = ctx.route.id && ctx.item(ctx.route.id);
  const only = getActionFilter();
  // A cancelled item is never in the inbox lists, so a link to it stays selected whatever the filter.
  const hidden = explicit && only && explicit.status !== "cancelled" && currentTab(ctx) === "open" && actionType(explicit, ctx.state) !== only;
  if (explicit && !hidden) return explicit;
  // An address that names no card must say so, not show another one.
  if (ctx.route.id && !explicit) return null;
  const first = inboxGroups(ctx)[0]?.items[0];
  return first || null;
}

export function inboxView(ctx) {
  const tab = currentTab(ctx);
  const groups = inboxGroups(ctx);
  const sel = selectedItem(ctx);
  const counts = { open: 0, waiting: 0, resolved: 0 };
  for (const it of ctx.visibleItems) if (TAB_OF_TURN[ctx.turn(it)]) counts[TAB_OF_TURN[ctx.turn(it)]] += 1;

  const seg = h(
    "nav.seg",
    { "aria-label": tn("s.inbox.inboxFilter") },
    TABS.map(([k]) =>
      h("a", { href: ctx.href("inbox", null, { tab: k === "open" ? null : k }), aria: { current: k === tab ? "true" : null } }, tn(`inbox.tab.${k}`), h("span.seg-n.mono", null, ` ${counts[k]}`)),
    ),
  );

  const lane = ctx.route.lane && ctx.lane(ctx.route.lane);
  const laneChip = lane
    ? h("span.chipf", null, laneDot(lane), lane.name, h("button", { type: "button", "aria-label": tn("s.inbox.clearLaneFilter", { 0: lane.name }), onclick: () => ctx.go(ctx.href("inbox", null, { lane: null })) }, icon("close")))
    : null;
  const agent = ctx.route.agent;
  const agentName = agent ? ctx.person(agent)?.name || agent : "";
  const agentChip = agent
    ? h("span.chipf", null, agentName, h("button", { type: "button", "aria-label": tn("s.inbox.clearAgentFilter", { 0: agentName }), onclick: () => ctx.go(ctx.href("inbox", null, { agent: null })) }, icon("close")))
    : null;

  const waiting = counts.open;
  const dueToday = ctx.visibleItems.filter((it) => ctx.turn(it) === "you" && dueIn(it, ctx.today) === 0).length;
  const summary = actionSummary(actionCounts(ctx.visibleItems, ctx.state));
  const sub = [dueToday ? tc("inbox.dueToday", dueToday) : null, summary].filter(Boolean).join(" · ");
  const title = tab !== "open" ? tn("nav.inbox") : waiting ? tc("inbox.head", waiting) : tn("nav.inbox");

  const view = h(
    "section.view",
    { "aria-labelledby": "h-inbox" },
    pageHead({
      id: "h-inbox",
      title,
      sub: sub || null,
      actions: [
        laneChip,
        agentChip,
        Object.hasOwn(SETS, tab)
          ? h("span.chipf", { dataset: { set: tab } }, tn(`counts.set.${tab}`), ` · ${groups.reduce((n, g) => n + g.items.length, 0)}`, h("button", { type: "button", "aria-label": tn("counts.clearSet"), onclick: () => ctx.go(ctx.href("inbox", null, { tab: null })) }, icon("close")))
          : null,
        h("button.btn.ghost", { type: "button", "data-focus-open": "header", onclick: () => ctx.openFocus(), "aria-keyshortcuts": "f" }, tn("inbox.oneByOne"), h("kbd", null, "f")),
        seg,
      ],
    }),
    tab === "open" && !ctx.route.lane && !ctx.route.agent && !ctx.route.rigor ? progressStrip(ctx) : null,
    sprintBanner(ctx),
    rigorBar(ctx),
    h(
      `div.inbox${ctx.route.id ? ".has-detail" : ""}${ctx.density === "compact" ? ".compact" : ""}`,
      null,
      listPane(ctx, groups, sel, tab),
      h("div.read", { role: "region", "aria-label": tn("s.inbox.selectedItem"), "data-tour": "detail" }, sel ? readPane(ctx, sel) : ctx.route.id && !ctx.item(ctx.route.id) ? missingPane(ctx) : h("div.read-in", null, h("div.empty", null, h("b", null, tn("s.inbox.nothingSelected")), tn("s.inbox.pickAnItemFromThe")))),
      // Compact folds the properties into a Details disclosure under the card, so the decision gets the width.
      ctx.density === "compact" ? null : sel ? h("aside.props", { "aria-label": tn("s.inbox.properties") }, propsPane(ctx, sel)) : h("aside.props", { "aria-label": tn("s.inbox.properties") }),
    ),
  );
  return view;
}

/** Where the sprint stands, above the asks. Every count opens its list. */
function progressStrip(ctx) {
  const p = sprintProgress(ctx.sprintItems);
  if (!p.total) return null;
  const open = (tab, text) => h("a", { href: ctx.href("inbox", null, { tab, lane: null, agent: null, rigor: null }), onclick: () => setActionFilter(null) }, text);
  const counts = { done: p.done, in_review: p.review, in_progress: p.progress, blocked: p.blocked, todo: p.todo };
  const labels = Object.fromEntries(Object.keys(counts).map((key) => [key, tn(`counts.status.${key}`)]));
  const left = p.total - p.done;
  const range = sprintRange(ctx.sprint);
  // Days left counts today. Only the sprint under way has a pace.
  const days = ctx.readOnly || ctx.today < range.start ? 0 : daysBetween(ctx.today, range.end) + 1;
  const moving = [
    p.review ? open("review", tn("inbox.strip.review", { n: p.review })) : null,
    p.progress ? open("progress", tn("inbox.strip.progress", { n: p.progress })) : null,
  ].filter(Boolean);
  return h(
    "section.stats",
    { "aria-label": tn("inbox.strip.label"), dataset: { strip: "" } },
    stat({
      value: tn("inbox.strip.pct", { pct: p.pct, sprint: ctx.sprint.name }),
      text: [open("done", tn("inbox.strip.done", { n: p.done })), " · ", open("all", tn("inbox.strip.total", { n: p.total }))],
      graphic: statusMix(counts, labels),
    }),
    stat({
      value: left ? open("work", tc("inbox.strip.left", left)) : tn("inbox.strip.allDone"),
      text: left && days > 0 ? tn("inbox.strip.pace", { days: tc("inbox.strip.days", days), n: Math.ceil(left / days) }) : null,
    }),
    stat({
      value: p.blocked ? open("blocked", tc("inbox.strip.blocked", p.blocked)) : tn("inbox.strip.noneBlocked"),
      text: moving.length ? moving.flatMap((link, i) => (i ? [" · ", link] : [link])) : null,
    }),
  );
}

/** Filter by the free rigor label. Only when some item in the sprint has one. */
function rigorBar(ctx) {
  const cur = ctx.route.rigor || null;
  const values = rigorValues(ctx.sprintItems);
  if (cur && !values.includes(cur)) values.push(cur);
  if (!values.length) return null;
  const tab = currentTab(ctx);
  const link = (label, value) => h("a", { href: ctx.href("inbox", null, { rigor: value, tab }), aria: { current: (cur || null) === value ? "true" : null }, dataset: { rigor: value || "all" } }, label);
  return h("nav.rigorbar", { "aria-label": tn("s.inbox.filterByRigor") }, h("span.lbl", null, tn("s.inbox.rigor")), link(tn("s.register.all"), null), values.map((v) => link(v, v)));
}

/** Opening an item inside a collapsed section expands it. A later redraw of the same item does not. */
function revealSelection(ctx, groups) {
  const id = ctx.route?.id;
  const projectId = ctx.state?.project?.id || "";
  if (!id || !ctx.ui || !/^[A-Za-z0-9._-]+$/.test(projectId)) return;
  const group = groups.find((g) => g.items.some((it) => it.id === id));
  if (!group) return;
  const token = `${projectId}:${id}`;
  if (ctx.ui.sectionArrival === token) return;
  ctx.ui.sectionArrival = token;
  if (isSectionCollapsed(projectId, group.key)) writeSectionCollapsed(projectId, group.key, false);
}

function groupBlock(ctx, groups, g, sel) {
  const projectId = ctx.state?.project?.id || "";
  const collapsed = isSectionCollapsed(projectId, g.key);
  const headId = `g-${g.key}`;
  const panelId = `g-${g.key}-items`;
  const toggle = (e) => {
    const next = !collapsed;
    if (e.altKey) writeSectionsCollapsed(projectId, groups.map((group) => group.key), next);
    else writeSectionCollapsed(projectId, g.key, next);
    const phrase = e.altKey ? (next ? tn("s.inbox.sectionsCollapsed") : tn("s.inbox.sectionsExpanded")) : `${g.title} ${next ? "collapsed" : "expanded"}`;
    ctx.announce?.(phrase);
    ctx.redraw?.();
  };
  return h(
    "div.grp-sec",
    { dataset: { section: g.key } },
    h(
      "h2.grp",
      null,
      h(
        "button.grp-toggle",
        {
          type: "button",
          id: headId,
          "aria-expanded": collapsed ? "false" : "true",
          "aria-controls": panelId,
          dataset: { fk: `section-${g.key}` },
          onclick: toggle,
        },
        icon("chevron", "i chev"),
        h("span.grp-label", null, h("b", null, g.title), g.sub ? ` ${g.sub}` : "", ` · ${g.items.length}`),
      ),
    ),
    h(
      `div.grp-body${collapsed ? ".is-collapsed" : ""}`,
      null,
      h(
        "div.grp-clip",
        null,
        h(
          "ul",
          {
            id: panelId,
            "aria-labelledby": headId,
            "aria-hidden": collapsed ? "true" : null,
            inert: collapsed ? true : null,
          },
          nestRows(g.items).map((r) => nestedLi(ctx, r, sel)),
        ),
      ),
    ),
  );
}

/** One list entry: the row, and under it its children, indented and collapsible. */
function nestedLi(ctx, r, sel) {
  if (!r.children.length) return h("li", null, listRow(ctx, r.item, sel));
  return h(
    "li.has-nest",
    null,
    listRow(ctx, r.item, sel),
    h(
      "details.nest-grp",
      { open: true, dataset: { nestGroup: r.item.id } },
      h("summary", null, nestGroupLabel(ctx.state.items, r.item)),
      h("ul.nest-sub", null, r.children.map((c) => nestedLi(ctx, c, sel))),
    ),
  );
}

function listPane(ctx, groups, sel, tab) {
  const chips = tab === "open" ? actionChips(actionCounts(ctx.visibleItems, ctx.state), () => ctx.redraw()) : null;
  if (!groups.length) {
    const filtered = filteredEmpty(ctx, tab);
    if (filtered) return h("div.list", null, chips, filtered);
    const msg = {
      open: [tn("s.inbox.nothingNeedsYou"), tn("s.inbox.agentsAreWorkingNewAsks")],
      waiting: [tn("s.inbox.nothingIsWaiting"), tn("s.inbox.everythingOpenIsInYour")],
      resolved: [tn("s.inbox.nothingResolvedYet"), tn("s.inbox.confirmedAnsweredAndDoneItems")],
    }[tab];
    if (tab === "open" && getActionFilter()) {
      msg[0] = tn("act.empty.title");
      msg[1] = tn("act.empty.body");
    }
    return h("div.list", null, chips, emptyState({ title: msg[0], text: msg[1] }));
  }
  revealSelection(ctx, groups);
  return h(
    "nav.list",
    { "aria-label": tn("s.inbox.inboxItems"), "data-tour": "list" },
    chips,
    groups.map((g) => groupBlock(ctx, groups, g, sel)),
  );
}

/** An empty list under a filter says which filter, offers to clear it, and links the lists that do have items. */
function filteredEmpty(ctx, tab) {
  const { lane, agent, rigor } = ctx.route;
  const only = tab === "open" ? getActionFilter() : null;
  const names = [
    lane ? ctx.lane(lane)?.name || lane : null,
    agent ? ctx.person(agent)?.name || agent : null,
    rigor ? `Rigor ${rigor}` : null,
    only ? tn(`act.${only}`) : null,
    Object.hasOwn(SETS, tab) ? tn(`counts.set.${tab}`) : null,
  ].filter(Boolean);
  if (!names.length) return null;
  const elsewhere = [
    ...TABS.map(([k]) => [k, tn(`inbox.tab.${k}`), ctx.visibleItems.filter((it) => TAB_OF_TURN[ctx.turn(it)] === k).length]),
    ["done", tn("counts.set.done"), inSet("done", ctx.visibleItems, ctx).length],
  ].filter(([k, , n]) => k !== tab && n);
  return h(
    "div.empty",
    { dataset: { emptyFiltered: "" } },
    h("b", null, only ? tn("act.empty.title") : tn("counts.empty.title")),
    h("p", null, tn("counts.empty.filters", { list: names.join(", ") })),
    h("button.btn", { type: "button", onclick: () => { setActionFilter(null); ctx.go(ctx.href("inbox", null, { lane: null, agent: null, rigor: null, tab: null })); ctx.redraw(); } }, tn("counts.empty.clear")),
    elsewhere.length ? h("p.empty-else", null, elsewhere.map(([k, label, n]) => h("a.btn.ghost", { href: ctx.href("inbox", null, { tab: k === "open" ? null : k }), onclick: () => setActionFilter(null) }, `${label} ${n}`))) : null,
  );
}

function listRow(ctx, it, sel) {
  const t = ctx.turn(it);
  const act = actionType(it, ctx.state);
  const owner = ctx.person(it.owner);
  const due = dueText(ctx, it);
  const cs = it.kind === "confirm" ? confirmation(it, ctx.state) : null;
  const lc = linkCountLabel(it);
  const files = attachmentCount(ctx, it);
  const blocking = blockingMark(it, ctx.state, ctx.now);
  const askedRel = needsOperator(it, ctx.state) ? askedInfo(askedAtOf(it, ctx.state), ctx.now, ctx.tz)?.rel : null;
  const asked = askedRel ? h("span.asked", null, tn("s.inbox.asked2", { 0: askedRel })) : null;
  const unsent = ctx.delivery?.applies && pendingEntries(entriesForItem(ctx.delivery.entries, it.id)).length ? h("span.unsent", { dataset: { delivery: "pending" } }, tx("delivery.notsent")) : null;
  const compact = ctx.density === "compact";
  const moved = fromPill(ctx, it);
  const stale = isStaleItem(it, ctx.state.project, ctx.now)
    ? h("span.stale", { title: tn("s.inbox.openWithNoUpdateFor", { 0: itemStaleAfterHours(ctx.state.project) }) }, tn("s.inbox.stale"))
    : null;
  return h(
    isStuck(it, ctx.state.project, ctx.now) ? "a.item.stuck" : "a.item",
    {
      // Keeps the list's filters, so picking a row does not swap the list under the reader.
      href: ctx.href("inbox", it.id),
      aria: { current: sel && sel.id === it.id ? "true" : null },
      dataset: { id: it.id, fk: `item-${it.id}`, ...(act ? { act } : {}), ...previewDataset(it) },
      onclick: () => ctx.setNavSource("list"),
    },
    kindIcon(it, t),
    h("span.t", null, it.title),
    h("span.w.mono", null, it.id),
    h("span.s", null, actionBadge(act), due ? h(`span.when${dueIn(it, ctx.today) < 0 ? ".late" : ""}`, null, due) : null, h("span.sl", null, subline(owner?.name || it.owner, (act && actionOf(it)?.text) || it.summary))),
    (!compact && (lc || it.model || it.updatedAt)) || moved || asked || unsent || files || blocking || stale || cs?.state === "expired"
      ? h(
          "span.lc",
          null,
          moved,
          !compact && it.model ? h("span.chip.mdl", { title: it.modelWhy || null, dataset: { model: it.model } }, modelLabel(ctx.state, it.model)) : null,
          !compact && lc ? h("span", null, lc) : null,
          files
            ? h("span.acount", null, icon("clip"), String(files), h("span.sr-only", null, ` ${tc("count.attachment", files).replace(/^\d+ /, "")}`))
            : null,
          asked,
          unsent,
          blocking,
          cs?.state === "expired" ? h("span.exp", null, tn("s.inbox.confirmationExpired")) : null,
          stale,
          // The asked age already says how long it has waited; a second age next to it only repeats it.
          !compact && it.updatedAt ? relTimeEl(it.updatedAt, ctx) : null,
        )
      : null,
  );
}

// ---------- reading pane ----------

function missingPane(ctx) {
  return h(
    "div.read-in",
    null,
    h("a.btn.ghost.back", { href: ctx.href("inbox") }, icon("back"), tn("nav.inbox")),
    emptyState({ title: tn("inbox.missing"), text: tn("inbox.missingId", { id: ctx.route.id }) }),
  );
}

function readPane(ctx, it) {
  const lane = ctx.lane(it.lane);
  const backHref = ctx.href("inbox", null, {});
  // Two halves: the ask, and its record. A wide screen puts them side by side.
  return h(
    "div.read-in",
    null,
    h(
      "div.read-main",
      null,
      h("a.btn.ghost.back", { href: backHref, onclick: () => ctx.setNavSource("list") }, icon("back"), tn("nav.inbox")),
      nestedCrumb(ctx, it),
      h(`h2${it.status === "cancelled" ? ".is-cancelled" : ""}`, { id: "detail-title", tabindex: "-1" }, it.title),
      h(
        "div.kicker",
        null,
        dueText(ctx, it) ? h("span.when", null, dueText(ctx, it)) : null,
        statusPill(it.status),
        lane ? h("span.kl", null, laneDot(lane), lane.name) : null,
        it.week ? h("span", null, tn("s.inbox.week", { 0: it.week })) : null,
        h("span.mono", null, it.id),
      ),
      blockingMark(it, ctx.state, ctx.now),
      waitingOnOf(it) && ctx.turn(it) !== "resolved" ? h("p.waiton-line", { dataset: { waitingOn: "" } }, h("span", null, `${tx("wait.on")}: `), waitingOnLine(ctx, it)) : null,
      it.lede ? h("p.lede", null, it.lede) : null,
      !it.lede && detailBrief(it) && !taskCardShowsSummary(it) ? h("p.lede", { dataset: { brief: "" } }, detailBrief(it)) : null,
      it.kind !== "task" && askedLine(it, ctx) ? h("p.asked-line", null, askedLine(it, ctx)) : null,
      renderVisuals(it.visuals, "item"),
      renderComparisons(ctx, it, (q) => questionCard(ctx, it, q)),
      renderMermaid(it.mermaid),
      nestedBlock(ctx, it),
      actionCard(ctx, it),
      ackLine(ctx, it),
      deliveryBlock(ctx, it),
      recordedDecisionVisuals(ctx, it),
    ),
    h(
      "div.read-side",
      null,
      linkedWork(ctx, it),
      itemDecisions(ctx, it),
      attachmentsBlock(ctx, it),
      ctx.density === "compact"
        ? h("details.props-inline.props-fold", { dataset: { propsFold: "true" } }, h("summary", null, tn("inbox.details")), propsPane(ctx, it))
        : h("div.props-inline", null, propsPane(ctx, it)),
      thread(ctx, it),
    ),
  );
}

/**
 * What was saved on this item and whether the agent has it. A not-sent entry says so
 * next to the one action that fixes it; a sent one shows when. Text only.
 */
function deliveryBlock(ctx, it) {
  const d = ctx.delivery;
  if (!d?.applies) return null;
  const rows = entriesForItem(d.entries, it.id);
  if (!rows.length) return null;
  const pending = pendingEntries(rows);
  return h(
    "section.delivery",
    { "aria-label": tx("delivery.heading"), dataset: { delivery: pending.length ? "pending" : "sent" } },
    h(
      "ul.delivery-list",
      null,
      rows.map((e) =>
        h(
          `li.delivery-row${e.sent ? ".is-sent" : ".is-pending"}`,
          { dataset: { entry: e.id } },
          h("span.k", null, tx(`delivery.kind.${e.kind}`)),
          " · ",
          e.sent
            ? h("span.st", null, tx("delivery.sent"), " · ", relTimeEl(e.deliveredAt, ctx))
            : d.link
              ? h("span.st", { dataset: { link: d.link.opened(e) ? "opened" : "pending" } }, d.link.opened(e) ? tx("delivery.link.opened") : tx("delivery.link.pending"))
              : h("span.st", null, tx("delivery.notsent")),
        ),
      ),
    ),
    pending.length
      ? h(
          "div.delivery-acts",
          null,
          d.link
            ? linkAnchor(ctx, it, pending)
            : d.canConnect
            ? h("button.btn.cta", { type: "button", id: "delivery-connect-detail", onclick: () => ctx.deliveryAct.connect() }, tx("delivery.connect"))
            : h("button.btn.cta", { type: "button", id: "delivery-send-detail", disabled: d.ui.sending, onclick: () => ctx.deliveryAct.send() }, tx("delivery.sendnow", { n: d.pending.length })),
          h("button.btn", { type: "button", onclick: () => ctx.deliveryAct.exportAnswers() }, tx("delivery.export")),
        )
      : null,
  );
}

/** Link channel: the prefilled GitHub "new issue" link for this item's pending entries. */
function linkAnchor(ctx, it, pending) {
  const plan = ctx.delivery.link.byItem.get(it.id)?.[0];
  const href = plan && safeUrl(plan.url);
  if (!href) return h("span.btn.cta", { id: "delivery-link-detail", "aria-disabled": "true" }, tx("delivery.sending"));
  return h("a.btn.cta", { id: "delivery-link-detail", href, target: ctx.delivery.link.mobile ? "_self" : "_blank", rel: "noopener noreferrer", onclick: () => ctx.deliveryAct.opened(plan.ids) }, tx("delivery.link.submit", { n: pending.length }));
}

/** The agent read an answer on this item from the artifact database. Text only: db values are untrusted. */
function ackLine(ctx, it) {
  if (!ctx.acks || !ctx.acks.size) return null;
  const ov = ctx.store.exportAnswers?.() || {};
  const questionIds = new Set([it.question, ...(ctx.state.questions || []).filter((q) => q.item === it.id).map((q) => q.id)].filter(Boolean));
  const mine = [];
  for (const kind of ["confirmations", "decisions", "notes", "attachments", "revocations"]) {
    for (const entry of ov[kind] || []) if (entry?.item === it.id) mine.push(entry.id);
  }
  for (const entry of ov.answers || []) if (questionIds.has(entry?.question)) mine.push(entry.id);
  const acked = mine.map((id) => ctx.acks.get(id)).filter(Boolean).sort((a, b) => (a.ackAt < b.ackAt ? 1 : -1));
  if (!acked.length) return null;
  const last = acked[0];
  const who = last.ackBy ? ` · ${last.ackBy}` : "";
  return h("p.ack-line", { role: "status" }, tn("inbox.received", { who }), relTimeEl(last.ackAt, ctx));
}

function recordedDecisionVisuals(ctx, it) {
  const rows = (ctx.state.decisions || []).filter((d) => d && d.item === it.id && Array.isArray(d.visuals) && d.visuals.length);
  if (!rows.length) return null;
  return h(
    "div.recorded-visuals",
    null,
    rows.map((d) => [
      h("p.sub", null, tn("s.inbox.recordedDecision"), d.decision ? ` · ${d.decision}` : ""),
      d.note ? h("p.sub", null, d.note) : null,
      renderVisuals(d.visuals, "decision"),
    ]),
  );
}

function actionCard(ctx, it) {
  if (it.kind === "confirm") return confirmCard(ctx, it);
  if (it.kind === "decision") return decisionCard(ctx, it);
  if (it.needs === "you" || it.status === "done") return taskCard(ctx, it);
  return null;
}

function objectLines(obj, changed = []) {
  const entries = Object.entries(obj || {});
  return entries.map(([k, v], i) =>
    h(
      "span",
      { style: "display:block" },
      h("span.k", null, `${k}: `),
      h(changed.includes(k) ? "span.chg" : "span", null, Array.isArray(v) ? (v.length ? v.map(String).join(", ") : "[]") : typeof v === "object" && v ? JSON.stringify(v) : String(v)),
    ),
  );
}

function confirmCard(ctx, it) {
  const cs = confirmation(it, ctx.state);
  if (cs.state === "none") return missingRefNotice(it);
  const pkg = cs.pkg;
  const agent = ctx.person(pkg.requestedBy || it.owner);
  const me = ctx.person(ctx.state.project.operator);
  const notYet = lastBy(ctx.state.decisions, it.id);
  const ro = ctx.readOnly || it.status === "done" || it.status === "cancelled";

  const pill = {
    pending: h("span.pill.sig", null, tn("s.inbox.needsConfirmation")),
    valid: h("span.pill.grn", null, tn("s.inbox.confirmed")),
    expired: h("span.pill.red", null, tn("s.inbox.expired")),
  }[cs.state];

  let copyBtn;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(pkg.object, null, 2));
      copyBtn.textContent = tn("s.mermaid.copied");
    } catch {
      copyBtn.textContent = tn("s.mermaid.copyFailed");
    }
    setTimeout(() => (copyBtn.textContent = tn("s.mermaid.copy")), 1600);
  };
  copyBtn = h("button.copy", { type: "button", onclick: copy, "aria-label": tn("s.inbox.copyTheExactObjectAs") }, tn("s.mermaid.copy"));

  let note = null;
  if (cs.state === "expired") {
    note = h(
      "div.slab-note",
      { role: "status" },
      h("b", null, tn("s.inbox.confirmationExpiredObjectChanged")),
      tn("s.inbox.youConfirmed"), relTimeEl(cs.c.at, ctx, { abs: true }), tn("s.inbox.changedSince"),
      h("span.mono", null, cs.changed.join(", ")),
      tn("s.inbox.reviewTheHighlightedLinesAnd"),
    );
  } else if (cs.state === "valid") {
    note = h("div.slab-note.ok", { role: "status" }, h("b", null, tn("s.inbox.confirmedAsIs")), relTimeEl(cs.c.at, ctx, { abs: true }), tn("s.inbox.validWhileTheObjectStays"));
  }

  let hint = tn("s.inbox.validOnlyForThisExact");
  if (cs.state === "pending" && notYet?.decision === "not_yet") hint = [tn("s.inbox.youSaidNotYet"), relTimeEl(notYet.at, ctx, { abs: true })];
  if (cs.state === "valid") hint = it.status === "done" ? tn("s.inbox.executedAndRecorded") : `${agent?.name || tn("s.inbox.theAgent")} executes next`;

  const irreversible = needsSecondConfirm(pkg.irreversible);

  const commitConfirm = () => {
    armSound();
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.confirm(it.id, pkg.object);
        playSound("confirm");
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      tn("s.app.confirmed", { 0: it.id }),
      null,
      undoOf(ctx, it.id, "confirmation"),
    );
  };

  const handleConfirm = (e) => {
    if (!irreversible) return commitConfirm();
    confirmInPlace(e.currentTarget, { prompt: tn("s.focus.confirmCanTBeUndone"), commit: commitConfirm });
  };

  const handleNotYet = () => {
    armSound();
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.decide(it.id, "not_yet", "");
        playSound("deny");
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      tn("s.inbox.notYet2", { 0: it.id }),
      null,
      undoOf(ctx, it.id, "not yet"),
    );
  };

  const buttons =
    cs.state === "valid"
      ? []
      : [
          h("button.btn", { type: "button", disabled: ro, onclick: handleNotYet }, tn("s.inbox.notYet")),
          acceptTarget(it, ctx.state)
            ? h("button.btn.sig", { type: "button", disabled: ro, "data-accept": "1", onclick: handleConfirm }, tn("s.focus.acceptRecommendation"))
            : null,
          h(
            acceptTarget(it, ctx.state) ? "button.btn" : "button.btn.sig",
            { type: "button", disabled: ro, dataset: { fk: "confirm" }, onclick: handleConfirm },
            tn("s.decide.confirmAsIs"),
          ),
        ];

  return h(
    "section.slab",
    { "aria-label": tn("s.tour.exactConfirmation"), "data-tour": "confirm", dataset: { flash: "" } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(agent), face(me)),
      h("div.say", null, h("b", null, tn("s.inbox.asksForYourExactConfirmation", { 0: agent?.name || tn("s.inbox.anAgent") })), h("span", null, pkg.policy || tn("s.inbox.protectedOperation"))),
      pill,
    ),
    h(
      "dl",
      null,
      h("dt", null, tn("s.inbox.whatHappens")), h("dd", null, pkg.what || "—"),
      h("dt", null, tn("s.inbox.whatChanges")), h("dd", null, pkg.changes || "—"),
      irreversible
        ? h("div.irreversible-row", null, h("dt", null, tn("s.inbox.canTBeUndone")), h("dd", null, pkg.irreversible))
        : [h("dt", null, tn("s.inbox.canTBeUndone")), h("dd", null, pkg.irreversible || "—")],
      h("dt", null, tn("s.inbox.howToRevert")), h("dd", null, pkg.undo || "—"),
    ),
    contextBlock(ctx, it, { pkg }),
    h("div.obj", { role: "group", "aria-label": tn("s.inbox.exactObject") }, copyBtn, objectLines(pkg.object, cs.changed)),
    confirmDiff(it, pkg) ? diffBlock(confirmDiff(it, pkg).before, confirmDiff(it, pkg).after) : null,
    adviceNote(it, ctx.state),
    note,
    h("div.slab-f", null, h(`span.hint${cs.state === "expired" ? ".exp" : ""}`, null, hint), ...buttons),
  );
}

function decisionCard(ctx, it) {
  const q = questionFor(it, ctx.state);
  // Without item.question the linked questions are still answerable next to their pairs.
  if (!q) return itemQuestions(it, ctx.state).length ? null : missingRefNotice(it);
  // Already drawn next to its pair.
  return questionShownInPairs(it, ctx.state, q.id) ? null : questionCard(ctx, it, q);
}

/** The answer card for one question of an item: its own, or one linked from a comparison pair. */
function questionCard(ctx, it, q) {
  const main = q.id === questionFor(it, ctx.state)?.id;
  const agent = ctx.person(q.askedBy || it.owner);
  const me = ctx.person(ctx.state.project.operator);
  const ro = ctx.readOnly || it.status === "done" || it.status === "cancelled";
  const rec = main ? recommendationOf(it) : null;
  const recommendedId = rec?.option || q.recommended;
  const draft = (ctx.ui.answers[q.id] ||= { choice: q.answer?.choice || recommendedId || q.options?.[0]?.id, text: q.answer?.text || "" });

  const opts = h(
    "fieldset.opts",
    { disabled: ro },
    h("legend", null, q.prompt),
    (q.options || []).map((o) =>
      h(
        "div.opt-block",
        null,
        h(
          "label.opt",
          null,
          h("input", { type: "radio", name: `q-${q.id}`, value: o.id, checked: draft.choice === o.id, onchange: () => (draft.choice = o.id) }),
          h("span.oid", null, o.id),
          h("span.ol", null, o.label),
          o.id === recommendedId ? h("span.pill.sig", null, tn("s.focus.recommended")) : h("span"),
          o.detail ? h("span.od", null, o.detail) : null,
        ),
        renderVisuals(o.visuals, "option"),
      ),
    ),
  );
  const ta = h("textarea.ta", {
    "aria-label": tn("s.inbox.anythingTheAgentShouldKnow"),
    placeholder: tn("s.inbox.anythingTheAgentShouldKnow"),
    disabled: ro,
    value: draft.text,
    oninput: (e) => (draft.text = e.target.value),
  });

  const answered = q.answer;
  const target = main ? acceptTarget(it, ctx.state) : null;
  // Stay on the item while another of its questions is still open.
  const nextAfter = () => (itemQuestions(it, ctx.state).every((x) => x.id === q.id || x.answer) ? nextOpenHref(ctx, it) : null);
  
  const handleAnswer = () => {
    const nextHref = nextAfter();
    const choice = draft.choice;
    return ctx.act(
      async () => {
        await ctx.store.answer(q.id, choice, draft.text);
        if (!nextHref) return;
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      tn("s.app.answered", { 0: it.id }),
      null,
      undoOf(ctx, it.id, `answer ${choice}`),
    );
  };

  return h(
    "section.slab",
    { "aria-label": tn("s.focus.decision"), dataset: { flash: "", question: q.id } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(agent), face(me)),
      h("div.say", null, h("b", null, tn("s.inbox.needsADecision2", { 0: agent?.name || tn("s.inbox.anAgent") })), h("span", null, recommendedId ? tn("s.inbox.recommends", { 0: recommendedId }) : tn("s.inbox.pickOneOption"))),
      answered ? h("span.pill.grn", null, tn("s.app.answered", { 0: answered.choice })) : h("span.pill.amb", null, tn("s.inbox.needsADecision")),
    ),
    main ? adviceNote(it, ctx.state) : null,
    contextBlock(ctx, it, { question: q, main }),
    opts,
    ta,
    h(
      "div.slab-f",
      null,
      h("span.hint", null, answered ? [tn("s.inbox.youAnswered", { 0: answered.choice }), relTimeEl(answered.at, ctx, { abs: true })] : tn("s.inbox.theAgentPicksThisUp")),
      target
        ? h(
            "button.btn.sig",
            {
              type: "button",
              disabled: ro,
              "data-accept": "1",
              onclick: () => {
                draft.choice = target.choice;
                const nextHref = nextAfter();
                return ctx.act(
                  async () => {
                    await ctx.store.answer(target.questionId, target.choice, draft.text);
                    if (!nextHref) return;
                    ctx.setPendingFocus("detail");
                    ctx.go(nextHref);
                  },
                  tn("s.app.answered", { 0: it.id }),
                  null,
                  undoOf(ctx, it.id, `answer ${target.choice}`),
                );
              },
            },
            tn("s.focus.acceptRecommendation"),
          )
        : null,
      h(
        target ? "button.btn" : "button.btn.sig",
        { type: "button", disabled: ro, dataset: { fk: main ? "confirm" : `answer-${q.id}` }, onclick: handleAnswer },
        answered ? tn("s.inbox.updateAnswer") : tn("s.inbox.sendAnswer"),
      ),
    ),
  );
}

function blockedLine(block) {
  if (!block.by.length) return tn("s.inbox.blockedTheBoardDoesNot");
  return tn("s.inbox.blockedBy", { 0: block.by.map((b) => (b.title ? `${b.id} ${b.title}` : b.id)).join(", ") });
}

/** The task card prints the summary itself when it has no checklist of the person's own steps. */
function taskCardShowsSummary(it) {
  return it.kind === "task" && (it.needs === "you" || it.status === "done") && !stepsByWho(it).yours.length;
}

function taskCard(ctx, it) {
  const me = ctx.person(ctx.state.project.operator);
  const d = dueIn(it, ctx.today);
  const done = it.status === "done";
  const ro = ctx.readOnly || it.status === "cancelled";
  const block = taskBlockers(it, ctx.state);
  const action = actionOf(it);
  const reply = replyOnly(action);
  const dueParts = it.due ? [tn("s.inbox.due", { 0: fmtDay(parseDay(it.due)) }), d != null && !done ? [" · ", relTimeEl(it.due, ctx, { future: true })] : null] : tn("s.focus.noDeadline");
  const asked = done ? null : askedLine(it, ctx);
  const metaLine = asked ? [asked, " · ", dueParts] : dueParts;
  // Agent side steps are not the person's checklist; the Progress pane still lists every step.
  const mine = stepsByWho(it).yours;

  const handleMarkDone = () => {
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.setStatus(it.id, "done");
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      tn("s.app.markedDone", { 0: it.id }),
      null,
      undoOf(ctx, it.id, tn("s.inbox.markedDone")),
    );
  };

  const handleReopen = () =>
    ctx.act(
      async () => {
        await ctx.store.setStatus(it.id, "todo");
      },
      tn("s.inbox.reopened", { 0: it.id }),
      null,
      undoOf(ctx, it.id, "reopened"),
    );

  return h(
    "section.slab",
    { "aria-label": tn("s.inbox.yourTask"), dataset: { flash: "" } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(me)),
      h("div.say", null, h("b", null, done ? tn("s.model.done") : action ? action.text : block.blocked ? tn("s.model.blocked") : tn("s.inbox.yoursToDo")), h("span", null, block.blocked && !done && (!it.confirm || block.by.length) ? blockedLine(block) : metaLine)),
      done ? h("span.pill.grn", null, tn("s.model.done")) : d != null && d <= 2 ? h(`span.pill.${d < 0 ? "red" : "amb"}`, null, dueLabel(d)) : h("span.pill", null, tn("s.lite.you")),
    ),
    mine.length
      ? h("ol.steps", { style: "padding:12px 18px 0;border-top:1px solid var(--edge)" }, mine.map((s) => h(`li.step${s.state === "done" ? ".done" : s.state === "now" ? ".now" : ""}`, null, h("i"), h("span", null, s.label))))
      : it.summary
        ? h("p.sub", { dataset: { taskSummary: "" }, style: "margin:0;padding:12px 18px 0;border-top:1px solid var(--edge)" }, it.summary)
        : null,
    done || it.status === "cancelled" ? null : actionBody(it, ctx),
    done || it.status === "cancelled" ? null : noActionNotice(it, ctx),
    it.confirm && !done ? null : h(
      "div.slab-f",
      null,
      h("span.hint", null, done ? tn("s.inbox.markedDone") : block.blocked ? tn("s.inbox.blockedSoThereMayBe") : !action ? "" : reply ? tn("s.inbox.replyTheBoardCannotTake", { 0: action.where }) : tn("s.inbox.markItDoneWhenIt")),
      done
        ? h("button.btn", { type: "button", disabled: ro, onclick: handleReopen }, tn("s.inbox.reopen"))
        : h(reply || !action || block.blocked ? "button.btn" : "button.btn.sig", { type: "button", disabled: ro, dataset: { fk: "confirm" }, onclick: handleMarkDone }, tn("s.focus.markDone")),
    ),
  );
}

/** The item's issue coverage: bar, counts and the buckets in words. Null without issue links. */
function issueLine(it) {
  const bar = issueBar(it, it.id);
  if (!bar) return null;
  return h("div.rm-line.rm-sum.iss-line", null, h("span.lbl", null, tx("rm.issues")), bar, h("span.rm-legend", null, issueDetail(issueCoverage(it))));
}

function linkedWork(ctx, it) {
  const links = [...(it.links || [])].sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
  // The same counts as the roadmap row and bar: PRs merged of PRs, issues resolved of issues.
  const label = workLine(it);
  return h(
    "section.linked",
    { "aria-labelledby": "h-linked" },
    h("h3", { id: "h-linked" }, tn("s.inbox.linkedWork"), label ? h("span", { dataset: { work: "" } }, label) : null),
    issueLine(it),
    links.length ? workChips(links, ctx) : h("p.sub", { style: "margin:0" }, tn("s.inbox.noIssuesOrPullRequests")),
  );
}

function confirmSteps(it, ctx) {
  const cs = confirmation(it, ctx.state);
  const has = cs.state !== "none";
  const ok = cs.state === "valid";
  const done = it.status === "done";
  return [
    { label: tn("s.inbox.packagePrepared"), state: has ? "done" : "now" },
    { label: tn("s.inbox.preflightReadOnly"), state: has ? "done" : "todo" },
    { label: tn("s.inbox.youConfirm"), state: ok ? "done" : has ? "now" : "todo" },
    { label: tn("s.inbox.agentExecutes"), state: done ? "done" : ok ? "now" : "todo" },
    { label: tn("s.inbox.postflightRecorded"), state: done ? "done" : "todo" },
  ];
}

const NEEDS = { get confirm() { return tn("s.tour.exactConfirmation"); }, get decision() { return tn("s.inbox.yourDecision"); }, get task() { return tn("s.lite.you"); } };

/** The package a confirm item shows, or null. */
function pkgOf(ctx, it) {
  return it.kind === "confirm" ? confirmation(it, ctx.state).pkg || null : null;
}

/** A dependency is a link to its item. An id the board does not have stays plain text. */
function depLink(ctx, id) {
  const dep = ctx.item(id);
  if (!dep) return h("span", null, id);
  return h("a", { href: ctx.itemHref(dep), dataset: { dep: id }, title: dep.title }, `${id} · ${dep.title}`, dep.status === "done" ? tn("s.inbox.done") : "");
}

/** "Waiting on a pull request · #12 · note". The ref is a link only when it is an item id or an http(s) URL. */
export function waitingOnLine(ctx, it) {
  const w = waitingOnOf(it);
  if (!w) return null;
  const url = w.ref ? explicitUrl(w.ref) : null;
  const ref = !w.ref ? null : w.kind === "card" && ctx.item(w.ref) ? depLink(ctx, w.ref) : url ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, w.ref) : h("span.mono", null, w.ref);
  return h("span.waiton", { dataset: { waitKind: w.kind } }, h("b", null, tx(`wait.short.${w.kind}`)), ref ? [" · ", ref] : null, w.note ? [" · ", w.note] : null);
}

export function propsPane(ctx, it) {
  const owner = ctx.person(it.owner);
  const t = ctx.turn(it);
  const ms = it.milestone && ctx.state.milestones?.find((m) => m.id === it.milestone);
  const steps = it.kind === "confirm" ? confirmSteps(it, ctx) : it.steps || null;
  const summary = linkStateSummary(it);
  const selId = `status-${it.id}-${Math.random().toString(36).slice(2, 6)}`;

  return h(
    "div",
    null,
    h(
      "div.pgrp",
      null,
      h("h4", null, tn("s.inbox.properties")),
      h(
        "div.prop",
        null,
        h("label", { for: selId }, tn("s.inbox.status")),
        h(
          "span.v",
          null,
          h(
            "select",
            { id: selId, disabled: ctx.readOnly, dataset: { fk: `status-${it.id}` }, onchange: (e) => ctx.act(() => ctx.store.setStatus(it.id, e.target.value)) },
            Object.entries(STATUSES).map(([k, v]) => h("option", { value: k, selected: k === it.status }, v)),
          ),
        ),
      ),
      h("div.prop", null, h("span", null, tn("s.inbox.needs")), h("span.v", null, t === "you" ? NEEDS[it.kind] : t === "waiting" ? tn("s.inbox.agent") : tn("s.inbox.nothing"))),
      h("div.prop", null, h("span", null, tn("s.inbox.owner")), h("span.v", null, face(owner, "face sm"), owner?.name || it.owner)),
      fromPill(ctx, it) ? h("div.prop", { dataset: { prop: "plannedSprint" } }, h("span", null, tx("plan.prop")), h("span.v", null, fromPill(ctx, it))) : null,
      it.agent ? h("div.prop", null, h("span", null, tn("s.inbox.agent")), h("span.v", null, ctx.person(it.agent)?.name || it.agent)) : null,
      it.group ? h("div.prop", null, h("span", null, tn("s.inbox.group")), h("span.v", null, it.group)) : null,
      it.parentAgent ? h("div.prop", null, h("span", null, tn("s.inbox.reportsTo")), h("span.v", null, ctx.person(it.parentAgent)?.name || it.parentAgent)) : null,
      it.model
        ? h("div.prop", { dataset: { prop: "model" } }, h("span", null, tx("item.model")), h("span.v", null, h("span.chip", null, modelLabel(ctx.state, it.model)), it.reviewer ? h("span.sub", null, `${tx("item.reviewer")} · ${modelLabel(ctx.state, it.reviewer)}`) : null))
        : it.reviewer
          ? h("div.prop", { dataset: { prop: "reviewer" } }, h("span", null, tx("item.reviewer")), h("span.v", null, h("span.chip", null, modelLabel(ctx.state, it.reviewer))))
          : null,
      it.modelWhy ? h("div.prop.top-a", { dataset: { prop: "model-why" } }, h("span", null, tx("item.modelWhy")), h("span.v", null, it.modelWhy)) : null,
      byList(it).length ? h("div.prop", null, h("span", null, tn("s.inbox.by")), h("span.v", null, byList(it).map((id) => rosterName(ctx.state, id)).join(", "))) : null,
      it.rigor ? h("div.prop", { dataset: { prop: "rigor" } }, h("span", null, tn("s.inbox.rigor")), h("span.v", null, h("span.chip", null, it.rigor), it.rigorNote ? h("span.sub", null, it.rigorNote) : null)) : null,
      it.doneWhen ? h("div.prop.top-a", { dataset: { prop: "done-when" } }, h("span", null, tn("s.inbox.doneWhen")), h("span.v", null, it.doneWhen)) : null,
      waitingOnOf(it) ? h("div.prop.top-a", { dataset: { prop: "waiting-on" } }, h("span", null, tx("wait.on")), h("span.v", null, waitingOnLine(ctx, it))) : null,
      it.deps?.length ? h("div.prop.top-a", { dataset: { prop: "deps" } }, h("span", null, tn("s.inbox.dependsOn")), h("span.v", null, h("span.depl", null, it.deps.map((id) => depLink(ctx, id))))) : null,
      it.updatedAt ? h("div.prop", { dataset: { prop: "updated" } }, h("span", null, tn("s.inbox.updated")), h("span.v", null, relTimeEl(it.updatedAt, ctx))) : null,
      it.blockedSince ? h("div.prop", { dataset: { prop: "blocked-since" } }, h("span", null, tn("s.inbox.blockedSince")), h("span.v", null, relTimeEl(it.blockedSince, ctx))) : null,
      pkgOf(ctx, it)?.preparedAt ? h("div.prop", { dataset: { prop: "prepared" } }, h("span", null, tn("s.inbox.prepared")), h("span.v", null, relTimeEl(pkgOf(ctx, it).preparedAt, ctx))) : null,
      askedAtOf(it, ctx.state) ? h("div.prop", { dataset: { prop: "asked" } }, h("span", null, tn("s.inbox.asked")), h("span.v", null, relTimeEl(askedAtOf(it, ctx.state), ctx))) : null,
      it.start || it.due
        ? h("div.prop", null, h("span", null, tn("s.inbox.window")), h("span.v.mono", null, [it.start && fmtDay(parseDay(it.start)), it.due && fmtDay(parseDay(it.due))].filter(Boolean).join(" – "), it.due ? [" · ", relTimeEl(it.due, ctx, { future: true })] : null))
        : null,
    ),
    steps
      ? h("div.pgrp", null, h("h4", null, tn("s.inbox.progress")), h("ol.steps", null, steps.map((s) => h(`li.step${s.state === "done" ? ".done" : s.state === "now" ? ".now" : ""}`, null, h("i"), h("span", null, s.label)))))
      : null,
    h(
      "div.pgrp",
      null,
      h("h4", null, tn("s.inbox.linked")),
      h("div.prop", null, h("span", null, tn("s.inbox.work")), h("span.v", null, linkCountLabel(it) || tn("s.inbox.none"))),
      summary ? h("div.prop", null, h("span", null, tn("s.inbox.state")), h("span.v", null, summary)) : null,
      ms ? h("div.prop", null, h("span", null, tn("s.inbox.milestone")), h("span.v", null, `${ms.title} · ${fmtDay(parseDay(ms.date))}`)) : null,
      h("div.prop", null, h("span", null, tn("s.inbox.sprint")), h("span.v", null, ctx.state.sprints.find((s) => s.id === it.sprint)?.name || it.sprint)),
    ),
  );
}

function thread(ctx, it) {
  const events = ctx.state.activity.filter((a) => a.item === it.id);
  const draft = ctx.ui.notes[it.id] || "";
  const ro = ctx.readOnly;
  const hintId = `attach-hint-${it.id}`;
  const ta = h("textarea", {
    id: `note-${it.id}`,
    rows: 2,
    placeholder: tn("s.inbox.leaveANoteFor", { 0: noteAddressee(it, ctx.state) }),
    "aria-label": tn("s.inbox.note"),
    "aria-describedby": hintId,
    disabled: ro,
    value: draft,
    dataset: { fk: "note" },
    oninput: (e) => (ctx.ui.notes[it.id] = e.target.value),
    onpaste: (e) => {
      const files = filesFromData(e.clipboardData);
      if (!files.length) return;
      e.preventDefault();
      armSound();
      takeFiles(ctx, it.id, files);
    },
    onkeydown: (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        submit();
      }
    },
  });
  const submit = () => {
    const text = (ctx.ui.notes[it.id] || "").trim();
    if (!text) return;
    ctx.ui.notes[it.id] = "";
    ctx.act(() => ctx.store.addNote(it.id, text), tn("s.inbox.noteAdded"), "note", undoOf(ctx, it.id, "note"));
  };
  const fileInput = h("input.attach-input", {
    type: "file",
    accept: ATTACH_ACCEPT,
    multiple: true,
    tabindex: "-1",
    disabled: ro,
    "aria-hidden": "true",
    onchange: (e) => {
      const files = [...(e.target.files || [])];
      e.target.value = "";
      armSound();
      takeFiles(ctx, it.id, files);
    },
  });
  const error = ctx.ui.attachError[it.id] || "";
  const linkOpen = Boolean(ctx.ui.attachLinkOpen[it.id]);
  let form;
  let dragDepth = 0;
  form = h(
    "form.compose",
    {
      onsubmit: (e) => (e.preventDefault(), submit()),
      ondragenter: (e) => {
        e.preventDefault();
        dragDepth += 1;
        form.classList.add("drop");
      },
      ondragover: (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      },
      ondragleave: () => {
        dragDepth -= 1;
        if (dragDepth <= 0) {
          dragDepth = 0;
          form.classList.remove("drop");
        }
      },
      ondrop: (e) => {
        e.preventDefault();
        dragDepth = 0;
        form.classList.remove("drop");
        armSound();
        takeFiles(ctx, it.id, filesFromData(e.dataTransfer));
      },
    },
    ta,
    error ? h("p.attach-msg", { role: "alert" }, error) : null,
    attachmentChips(ctx, it),
    linkOpen ? linkRow(ctx, it) : null,
    h(
      "div.row",
      null,
      h(
        "span.tools",
        null,
        fileInput,
        h(
          "button.clip",
          { type: "button", "aria-label": tn("s.inbox.attachAFile"), "aria-describedby": hintId, "data-tour": "attachments", disabled: ro, dataset: { fk: "attach" }, onclick: () => fileInput.click() },
          icon("clip"),
        ),
        h(
          "button.clip",
          {
            type: "button",
            "aria-label": tn("s.inbox.pasteALink"),
            "aria-expanded": linkOpen ? "true" : "false",
            disabled: ro,
            onclick: () => {
              ctx.ui.attachLinkOpen[it.id] = !ctx.ui.attachLinkOpen[it.id];
              if (ctx.ui.attachLinkOpen[it.id]) ctx.setPendingFocus("attach-link");
              ctx.redraw();
            },
          },
          icon("link"),
        ),
      ),
      h(
        "span.hint",
        null,
        ctx.state.project.notesHint || tn("s.inbox.agentsReadNotesOnTheir"),
        " ",
        h("span.attach-hint", { id: hintId }, tn("s.inbox.attachAScreenshotOrPaste")),
      ),
      h("button.btn", { type: "submit", disabled: ro }, tn("s.inbox.addNote")),
    ),
  );
  return h(
    "section.thread",
    { "aria-labelledby": "h-activity" },
    h("h3", { id: "h-activity" }, tn("s.inbox.activity"), events.length ? h("span", null, String(events.length)) : null),
    events.map((ev) => {
      const p = ctx.person(ev.actor);
      return h(
        "div.ev",
        null,
        avatar(p),
        h("span", null, h("b", { style: "font-weight:500" }, p?.name || ev.actor), " ", ev.kind === "note" ? h("span.note", null, ev.text) : ev.text),
        h("span.ev-t", null, agoTime(ev.at, ctx), ev.repliedAt ? [tn("s.inbox.replied"), relTimeEl(ev.repliedAt, ctx)] : null),
      );
    }),
    events.length ? null : h("p.sub", { style: "margin:0" }, tn("s.inbox.noActivityYet")),
    form,
  );
}

const ATTACH_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,application/json,.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv,.json";

const TYPE_LABEL = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/jpg": "JPEG",
  "image/gif": "GIF",
  "image/webp": "WebP",
  "application/pdf": "PDF",
  get "text/plain"() { return tn("s.inbox.text"); },
  "text/csv": "CSV",
  "application/json": "JSON",
};

function filesFromData(data) {
  if (!data) return [];
  const files = [];
  if (data.files && data.files.length) {
    for (const file of data.files) files.push(file);
    return files;
  }
  if (!data.items) return [];
  for (const item of data.items) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile?.();
    if (file) files.push(file);
  }
  return files;
}

function humanFiles(ctx, itemId) {
  return (ctx.state.overlayAttachments || []).filter((file) => file && file.item === itemId);
}

function agentFiles(item) {
  const list = Array.isArray(item?.attachments) ? item.attachments : [];
  const out = [];
  for (const raw of list) {
    if (!raw || typeof raw.name !== "string") continue;
    const name = raw.name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (!name) continue;
    out.push({
      source: "agent",
      name,
      url: typeof raw.url === "string" ? raw.url : "",
      type: typeof raw.type === "string" ? raw.type : "",
      size: Number.isFinite(raw.size) && raw.size >= 0 ? raw.size : null,
    });
  }
  return out;
}

function attachmentCount(ctx, item) {
  return agentFiles(item).length + humanFiles(ctx, item.id).length;
}

function fileMeta(file) {
  const parts = [];
  const label = TYPE_LABEL[String(file.type || "").split(";")[0].trim().toLowerCase()];
  if (label) parts.push(label);
  else if (file.type) parts.push(String(file.type));
  if (Number.isFinite(file.size) && file.size > 0) parts.push(formatByteCount(file.size));
  return parts.join(" · ");
}

function previewImage(src) {
  return h("img", {
    class: "prev",
    alt: "",
    src,
    width: 44,
    height: 44,
    onerror: (e) => e.currentTarget.remove(),
  });
}

function showAttachError(ctx, itemId, message) {
  playSound("refused");
  ctx.ui.attachError[itemId] = message;
  if (/paste a link|pegá un enlace/i.test(message)) {
    ctx.ui.attachLinkOpen[itemId] = true;
    ctx.setPendingFocus("attach-link");
  }
  ctx.redraw();
}

function readAsDataUrl(file, mime) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      const comma = raw.indexOf(",");
      if (comma < 0) {
        reject(new Error(tn("s.inbox.couldNotReadThatFile")));
        return;
      }
      resolve(`data:${mime};base64,${raw.slice(comma + 1)}`);
    };
    reader.onerror = () => reject(reader.error || new Error(tn("s.inbox.couldNotReadThatFile")));
    reader.readAsDataURL(file);
  });
}

async function storeAttachment(ctx, itemId, file) {
  const message = attachmentRefusal(ctx.state.overlayAttachments, itemId, file);
  if (message) {
    showAttachError(ctx, itemId, message);
    return false;
  }
  try {
    ctx.ui.attachError[itemId] = "";
    await ctx.store.addAttachment(itemId, file);
    playSound("landed");
    ctx.announce?.(tn("s.inbox.attached", { 0: file.name }));
    return true;
  } catch (err) {
    showAttachError(ctx, itemId, err?.message || tn("s.inbox.thatFileWasNotAttached"));
    return false;
  }
}

async function takeFiles(ctx, itemId, files) {
  if (ctx.readOnly) {
    showAttachError(ctx, itemId, tn("s.store.thisSprintIsReadOnly"));
    return;
  }
  for (const file of files) {
    const classified = classifyFile(file);
    if (classified.message) {
      showAttachError(ctx, itemId, classified.message);
      return;
    }
    let url;
    try {
      url = await readAsDataUrl(file, classified.type);
    } catch (err) {
      showAttachError(ctx, itemId, err?.message || tn("s.inbox.couldNotReadThatFile"));
      return;
    }
    const ok = await storeAttachment(ctx, itemId, {
      name: classified.name,
      type: classified.type,
      size: classified.size || file.size || 0,
      url,
    });
    if (!ok) return;
  }
}

async function submitLink(ctx, itemId) {
  armSound();
  if (ctx.readOnly) {
    showAttachError(ctx, itemId, tn("s.store.thisSprintIsReadOnly"));
    return;
  }
  const raw = String(ctx.ui.attachDraft[itemId] || "").trim();
  const href = safeUrl(raw);
  if (!href || !/^https?:\/\//i.test(raw)) {
    showAttachError(ctx, itemId, tn("s.store.thatLinkNeedsToBe"));
    return;
  }
  const ok = await storeAttachment(ctx, itemId, { name: linkAttachmentName(href), url: href });
  if (!ok) return;
  ctx.ui.attachDraft[itemId] = "";
  ctx.ui.attachLinkOpen[itemId] = false;
  ctx.redraw();
}

function linkRow(ctx, it) {
  return h(
    "div.attach-link",
    null,
    h("input", {
      type: "url",
      inputmode: "url",
      placeholder: "https://",
      "aria-label": tn("s.inbox.linkToAttach"),
      autocomplete: "off",
      spellcheck: "false",
      value: ctx.ui.attachDraft[it.id] || "",
      dataset: { fk: "attach-link" },
      oninput: (e) => (ctx.ui.attachDraft[it.id] = e.target.value),
      onkeydown: (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          submitLink(ctx, it.id);
        } else if (e.key === "Escape") {
          e.preventDefault();
          ctx.ui.attachLinkOpen[it.id] = false;
          ctx.setPendingFocus("attach");
          ctx.redraw();
        }
      },
    }),
    h("button.btn", { type: "button", onclick: () => submitLink(ctx, it.id) }, tn("s.inbox.addLink")),
  );
}

function attachmentChips(ctx, it) {
  const files = humanFiles(ctx, it.id);
  if (!files.length) return null;
  return h(
    "div.attach-chips",
    null,
    files.map((file) => {
      const preview = attachmentPreviewUrl(file.url, file.type);
      return h(
        "span.achip",
        null,
        preview ? h("img", { alt: "", src: preview, width: 18, height: 18, onerror: (e) => e.currentTarget.remove() }) : icon("clip"),
        h("span.nm", null, file.name),
        ctx.readOnly
          ? null
          : h(
              "button",
              {
                type: "button",
                "aria-label": tn("s.inbox.remove", { 0: file.name }),
                onclick: () => {
                  ctx.store.removeAttachment(it.id, file.id).catch((err) => showAttachError(ctx, it.id, err?.message || tn("s.inbox.couldNotRemoveThatFile")));
                },
              },
              icon("close"),
            ),
      );
    }),
  );
}

function attachmentsBlock(ctx, it) {
  const rows = [
    ...agentFiles(it).map((file) => ({ ...file, href: safeUrl(file.url) })),
    ...humanFiles(ctx, it.id).map((file) => ({ ...file, source: "human", href: safeUrl(file.url, { allowDataImage: true }) })),
  ];
  if (!rows.length) return null;
  return h(
    "section.files",
    { "aria-labelledby": "h-files" },
    h("h3", { id: "h-files" }, tn("s.tour.attachments"), h("span", null, String(rows.length))),
    h(
      "div",
      { role: "list" },
      rows.map((file) => {
        const preview = attachmentPreviewUrl(file.url, file.type);
        const meta = fileMeta(file);
        return h(
          "div.file",
          { role: "listitem" },
          h("div.mark", { "aria-hidden": "true" }, preview ? previewImage(preview) : icon("clip")),
          h(
            "div.body",
            null,
            file.href
              ? h("a.nm", { href: file.href, target: "_blank", rel: "noopener noreferrer" }, file.name)
              : h("div.nm", null, file.name),
            meta ? h("div.sub", null, meta) : null,
          ),
          file.source === "human" && !ctx.readOnly
            ? h(
                "button.rm",
                {
                  type: "button",
                  "aria-label": tn("s.inbox.remove", { 0: file.name }),
                  onclick: () => {
                    ctx.store.removeAttachment(it.id, file.id).catch((err) => showAttachError(ctx, it.id, err?.message || tn("s.inbox.couldNotRemoveThatFile")));
                  },
                },
                icon("close"),
              )
            : null,
        );
      }),
    ),
  );
}
