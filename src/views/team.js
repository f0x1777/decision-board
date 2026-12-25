import { h } from "../h.js";
import { getLocale, t as tn } from "../i18n.js";
import { absTime } from "../reltime.js";
import { LINK_STATES, actionType, dueIn, fmtDay, isoDay, parseDay, previewDataset } from "../model.js";
import { actionBadge, face, kindIcon, relTimeEl, sprintBanner, statusIcon } from "./common.js";
import { pageHead, stat, statusMix } from "../ui.js";
import { inSet, isBlocked, isCounted, isDone, isMoving } from "../counts.js";
import { sprintSeg } from "./overview.js";
import { availability, compactNumber, coordinatorModels, modelSlot, tokenReport, usageByModel } from "../modelguide.js";
import { providerFor } from "../providers.js";
import { availPill, count, modelName, usageWindow } from "./models.js";

// Which list a column shows, per person. A re-render rebuilds the page.
const picked = new Map();
const ORDER = { blocked: 0, in_progress: 1, in_review: 2, todo: 3, done: 4 };
const byStatus = (a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9);
const labels = () => ({ done: tn("tm.done"), in_review: tn("tm.inReview"), in_progress: tn("tm.inProgress"), blocked: tn("tm.blocked"), todo: tn("tm.todo") });

export function teamView(ctx) {
  const items = ctx.sprintItems;
  const agents = ctx.state.people.filter((p) => p.kind === "agent");
  const me = ctx.person(ctx.state.project.operator) || { id: ctx.state.project.operator || "you", name: tn("s.lite.you"), kind: "human", initials: "Y" };
  const agentIds = new Set(agents.map((a) => a.id));
  // Everything that has no column of its own, so the done counts of the columns add up to the total.
  const rest = items.filter((i) => !agentIds.has(i.owner) && !(i.owner === me.id && (isDone(i) || ctx.turn(i) === "you")));
  const asOf = ctx.state.project.asOf;

  return h(
    "section.view",
    { "aria-labelledby": "h-team" },
    pageHead({
      id: "h-team",
      title: tn("nav.team"),
      sub: [tn("tm.sub"), asOf ? ` ${tn("tm.asOf")} ${absTime(asOf, ctx.tz, getLocale())}.` : ""],
      actions: [sprintSeg(ctx, "team")],
    }),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      totals(ctx, items),
      h(
        "div.team",
        null,
        youColumn(ctx, me, items),
        agents.length ? agents.map((a) => agentColumn(ctx, a, items)) : h("div.empty", null, h("b", null, tn("s.team.noAgentsOnThisBoard")), tn("s.team.peopleMarkedAsAgentsAppear")),
        agents.length && rest.length ? otherColumn(ctx, rest) : null,
      ),
      teamBand(ctx),
    ),
  );
}

/** The board-wide numbers; each opens the same list in the inbox. */
function totals(ctx, items) {
  const to = (tab) => ctx.href("inbox", null, { tab, lane: null, agent: null, rigor: null });
  const one = (set, text, value) => stat({ value: h("a", { href: to(set), dataset: { total: set || "open" } }, String(value)), text });
  const counted = items.filter(isCounted);
  const counts = Object.fromEntries(Object.keys(labels()).map((key) => [key, counted.filter((i) => i.status === key).length]));
  return h(
    "section.stats.tm-totals",
    { "aria-label": tn("tm.totals") },
    stat({ value: h("a", { href: to("done"), dataset: { total: "done" } }, tn("tm.doneOf", { done: inSet("done", items, ctx).length, total: counted.length })), text: tn("tm.allWork"), graphic: statusMix(counts, labels()) }),
    one("moving", tn("tm.moving"), inSet("moving", items, ctx).length),
    one("blocked", tn("tm.blocked"), inSet("blocked", items, ctx).length),
    one(null, tn("tm.forYou"), items.filter((i) => ctx.turn(i) === "you").length),
  );
}

/** A column: who, four counts that each show their own list, and the list. */
function column(ctx, { key, name, head, sets, fallback, note, attrs = {} }) {
  const current = sets.find((set) => set.id === picked.get(key));
  const shown = current ? current.list : fallback;
  return h(
    "section.col.tm-col",
    { "aria-label": name, ...attrs },
    head,
    h(
      "div.col-s",
      null,
      sets.map((set) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": current === set ? "true" : "false",
            dataset: { set: set.id, fk: `tm-${key}-${set.id}`, ...(set.hot && set.list.length ? { hot: "" } : {}) },
            onclick: () => {
              if (current === set) picked.delete(key);
              else picked.set(key, set.id);
              ctx.redraw();
            },
          },
          h("b", null, String(set.list.length)),
          h("span", null, set.label),
        ),
      ),
    ),
    h("p.tm-showing", null, current ? current.label : note),
    shown.length ? h("div.tm-list", null, shown.map((it) => card(ctx, it, key))) : h("p.none", null, tn(current ? "tm.emptySet" : "tm.idle")),
  );
}

function card(ctx, it, key) {
  const pr = (it.links || []).find((l) => l.type === "pr" && l.state !== "merged" && l.state !== "closed");
  const prText = pr ? [pr.number != null ? `#${pr.number}` : pr.label || "PR", pr.state ? (LINK_STATES[pr.state] || pr.state).toLowerCase() : ""].filter(Boolean).join(" ") : null;
  const icon = key === "you" && ctx.turn(it) === "you" ? kindIcon(it, "you") : statusIcon(it.status);
  const who = key === "rest" ? ctx.person(it.owner)?.name || it.owner : null;
  const due = key === "you" && it.kind === "task" && it.due ? fmtDay(parseDay(it.due)) : null;
  return task(ctx, it, icon, [who, it.id, it.model ? modelText(ctx, it.model) : null, prText, due]);
}

function setsOf(list) {
  const counted = list.filter(isCounted);
  const of = (test) => counted.filter(test).sort(byStatus);
  return [
    { id: "moving", label: tn("tm.moving"), list: of(isMoving) },
    { id: "blocked", label: tn("tm.blocked"), list: of(isBlocked), hot: true },
    { id: "todo", label: tn("tm.todo"), list: of((i) => !isDone(i) && !isMoving(i) && !isBlocked(i)) },
    { id: "done", label: tn("tm.done"), list: of(isDone) },
  ];
}

function header(ctx, who, sub, list) {
  const counted = list.filter(isCounted);
  const counts = Object.fromEntries(Object.keys(labels()).map((key) => [key, counted.filter((i) => i.status === key).length]));
  return [h("div.col-h", null, who.face, h("div.who", null, h("b", null, who.name), sub ? h("span", null, sub) : null)), counted.length ? statusMix(counts, labels()) : null];
}

function youColumn(ctx, me, items) {
  const mine = items.filter((i) => ctx.turn(i) === "you");
  const own = items.filter((i) => i.owner === me.id);
  const sets = [
    { id: "you", label: tn("tm.forYou"), list: mine },
    { id: "confirm", label: tn("tm.confirm"), list: mine.filter((i) => i.kind === "confirm") },
    { id: "late", label: tn("tm.late"), list: mine.filter((i) => (dueIn(i, ctx.today) ?? 1) < 0), hot: true },
    { id: "done", label: tn("tm.done"), list: own.filter(isDone) },
  ];
  return column(ctx, {
    key: "you",
    name: me.name,
    head: header(ctx, { face: face(me), name: me.name }, me.role || tn("s.team.operator"), []),
    sets,
    fallback: mine,
    note: mine.length ? tn("tm.waitingOnYou") : tn("s.team.nothingWaitingOnYou"),
  });
}

function agentColumn(ctx, agent, items) {
  const own = items.filter((i) => i.owner === agent.id);
  return ownerColumn(ctx, agent.id, agent.name, { face: face(agent), name: agent.name }, [agent.role, modelText(ctx, agent.model)].filter(Boolean).join(" · "), own);
}

function otherColumn(ctx, rest) {
  return ownerColumn(ctx, "rest", tn("tm.others"), { face: null, name: tn("tm.others") }, tn("tm.othersWhy"), rest);
}

function ownerColumn(ctx, key, name, who, sub, own) {
  const sets = setsOf(own);
  const cancelled = own.filter((i) => !isCounted(i));
  if (cancelled.length) sets.push({ id: "cancelled", label: tn("tm.cancelled"), list: cancelled });
  const now = own.filter((i) => isCounted(i) && (isMoving(i) || isBlocked(i))).sort(byStatus);
  return column(ctx, {
    key,
    name,
    head: header(ctx, who, sub, own),
    sets,
    fallback: now,
    note: own.length ? tn("tm.now") : tn("s.team.noItemsThisSprint"),
  });
}

function task(ctx, it, ico, chips) {
  const act = actionType(it, ctx.state);
  return h("a.tk", { href: ctx.itemHref(it), dataset: { ...(act ? { act } : {}), ...previewDataset(it) } }, ico, h("div", { style: "min-width:0" }, h("p", { title: it.title }, it.title), h("div.chips", null, actionBadge(act), chips.filter(Boolean).map((c) => h("span.chip", null, c)))));
}

/** A person's model as written, shown by its roster name when it is a roster id. */
function modelText(ctx, ref) {
  if (typeof ref !== "string" || !ref.trim()) return "";
  const hit = (ctx.state.roster || []).find((m) => m && m.id === ref.trim());
  return hit?.name || ref.trim();
}

// ---------- coordinators and tokens by model ----------

function teamBand(ctx) {
  const rows = coordinatorModels(ctx.state);
  const hasUsage = Array.isArray(ctx.state.usage) && ctx.state.usage.length > 0;
  if (!rows.length && !hasUsage) return null;
  return h("div.team-band", null, rows.length ? coordinatorsCard(ctx, rows) : null, hasUsage ? tokensCard(ctx) : null);
}

function coordinatorsCard(ctx, rows) {
  const today = isoDay(ctx.today);
  return h(
    "section.card.tm-coord",
    { "aria-labelledby": "tm-coord-h" },
    h("h3", { id: "tm-coord-h" }, tn("team.coordinators")),
    h(
      "ul.tm-clist",
      null,
      rows.map(({ person, member, label }) => {
        const av = member && member.kind === "model" ? availability(ctx.state, member, today) : null;
        const provider = member ? providerFor(ctx.state, member)?.name || member.provider : "";
        return h(
          "li",
          { dataset: { person: person.id, model: member?.id || "" } },
          face(person),
          h("div.tm-who", null, h("b", null, person.name), person.role ? h("span", null, person.role) : null),
          h(
            "div.tm-model",
            null,
            label ? (member ? modelName(ctx.state, member.id, label) : h("span", null, label)) : h("span.tm-none", null, tn("team.noModel")),
            [provider, member?.tier ? tn("mg.tier", { key: member.tier }) : ""].filter(Boolean).length
              ? h("span.tm-meta", null, [provider, member?.tier ? tn("mg.tier", { key: member.tier }) : ""].filter(Boolean).join(" · "))
              : null,
          ),
          av ? h(`span.pill.${availPill(av).tone}`, { dataset: { status: av.status } }, availPill(av).text) : h("span"),
        );
      }),
    ),
  );
}

const SVG_NS = "http://www.w3.org/2000/svg";

function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, String(v));
  for (const kid of kids) if (kid) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

function pct(share) {
  const v = share * 100;
  return v > 0 && v < 1 ? "<1%" : `${Math.round(v)}%`;
}

function tokensCard(ctx) {
  const rows = usageByModel(ctx.state, usageWindow(ctx));
  const report = tokenReport(rows, "tokensSprint", 6);
  const { slices, total } = report;
  const partial = new Set(rows.filter((r) => r.tokensSprint != null && r.partialSprint).map((r) => r.id));
  const label = (s) => (s.other ? tn("team.other") : s.label);
  const gaps = [...report.partial.map((n) => `${n} (${tn("team.someDays")})`), ...report.missing.map((n) => `${n} (${tn("team.noneCounted")})`)];
  return h(
    "section.card.tm-tokens",
    { "aria-labelledby": "tm-tok-h" },
    h("h3", { id: "tm-tok-h" }, tn("team.tokens")),
    tokenNote(ctx, slices, label),
    slices.length
      ? h(
          "div.tm-donut-wrap",
          null,
          donut(ctx, slices, total, label),
          h(
            "ul.tm-legend",
            { "aria-label": tn("team.tokens") },
            slices.map((s) =>
              h(
                "li",
                { dataset: { slice: s.id }, title: s.other ? s.members.join(", ") : "" },
                h("i.mg-sw", { style: { background: sliceColor(ctx, s) }, "aria-hidden": "true" }),
                h("span.tm-ln", null, label(s), s.other ? h("span.tm-meta", null, ` (${s.members.length})`) : null, partial.has(s.id) ? h("span.tm-partial", null, tn("team.partial")) : null),
                h("span.mono.tm-lv", { title: count(s.value) }, compactNumber(s.value)),
                h("span.mono.tm-lp", null, pct(s.share)),
              ),
            ),
          ),
        )
      : h("p.none", null, report.state === "zero" ? tn("team.tokensZero") : tn("team.tokensNone")),
    gaps.length ? h("p.tm-meta.tm-unknown", null, tn("team.unknown", { list: gaps.join(", ") })) : null,
  );
}

/** The chart's answer in one sentence, and how old the figures are. */
function tokenNote(ctx, slices, label) {
  const at = ctx.state.usageMeta?.generatedAt;
  return h(
    "p.tm-meta",
    null,
    slices.length ? `${tn("md.topModel", { name: label(slices[0]), share: Math.round(slices[0].share * 100) })}. ` : null,
    at ? [tn("mg.fresh"), " ", relTimeEl(at, ctx, { abs: true })] : tn("mg.freshUnknown"),
  );
}

function sliceColor(ctx, s) {
  const slot = s.other ? 0 : modelSlot(ctx.state, s.id);
  return slot ? `var(--m${slot})` : "var(--m0)";
}

/** Donut of token shares: thin ring, a 2px surface gap between arcs, the total in the middle. */
function donut(ctx, slices, total, label) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2 : 0;
  let at = 0;
  const arcs = slices.map((s) => {
    const len = s.share * c;
    const dash = Math.max(0.5, len - gap);
    const el = svg(
      "circle",
      {
        class: "tm-arc",
        cx: 60,
        cy: 60,
        r,
        fill: "none",
        stroke: sliceColor(ctx, s),
        "stroke-width": 14,
        "stroke-dasharray": `${dash} ${c - dash}`,
        "stroke-dashoffset": String(-at),
        transform: "rotate(-90 60 60)",
        "data-slice": s.id,
      },
      svg("title", null, `${label(s)}: ${count(s.value)} ${tn("team.tokensTotal")} (${pct(s.share)})`),
    );
    at += len;
    return el;
  });
  const fig = svg(
    "svg",
    { class: "tm-donut", viewBox: "0 0 120 120", role: "img", "aria-label": `${tn("team.tokens")}: ${slices.map((s) => `${label(s)} ${compactNumber(s.value)} (${pct(s.share)})`).join(", ")}` },
    svg("circle", { cx: 60, cy: 60, r, fill: "none", stroke: "var(--wash)", "stroke-width": 14 }),
    ...arcs,
    svg("text", { x: 60, y: 58, "text-anchor": "middle", class: "tm-total" }, compactNumber(total)),
    svg("text", { x: 60, y: 73, "text-anchor": "middle", class: "tm-total-l" }, tn("team.tokensTotal")),
  );
  // Hovering an arc lights its legend row, and the reverse.
  const wrap = h("div.tm-donut", null, fig);
  const light = (id) => {
    const card = wrap.closest(".tm-tokens");
    if (!card) return;
    card.querySelectorAll("[data-slice]").forEach((el) => el.classList.toggle("on", id != null && el.dataset.slice === id));
    card.classList.toggle("hovering", id != null);
  };
  wrap.addEventListener("mouseover", (e) => light(e.target?.dataset?.slice ?? null));
  wrap.addEventListener("mouseleave", () => light(null));
  queueMicrotask(() => {
    const card = wrap.closest(".tm-tokens");
    card?.querySelectorAll(".tm-legend [data-slice]").forEach((li) => {
      li.addEventListener("mouseenter", () => light(li.dataset.slice));
      li.addEventListener("mouseleave", () => light(null));
    });
  });
  return wrap;
}
