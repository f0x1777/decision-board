import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { ring } from "../h.js";
import { LINK_STATES, actionType, dueIn, fmtDay, isoDay, parseDay, previewDataset, sprintProgress } from "../model.js";
import { actionBadge, face, kindIcon, sprintBanner, statusIcon, topbar } from "./common.js";
import { sprintSeg } from "./overview.js";
import { availability, compactNumber, coordinatorModels, modelSlot, tokenReport, usageByModel } from "../modelguide.js";
import { providerFor } from "../providers.js";
import { count, modelName, usageWindow } from "./models.js";

export function teamView(ctx) {
  const items = ctx.sprintItems;
  const moving = items.filter((i) => i.status === "in_progress" || i.status === "in_review").length;
  const agents = ctx.state.people.filter((p) => p.kind === "agent");
  const me = ctx.person(ctx.state.project.operator) || { id: ctx.state.project.operator || "you", name: tn("s.lite.you"), kind: "human", initials: "Y" };

  return h(
    "section.view",
    { "aria-labelledby": "h-team" },
    h("div.top", null, h("h1", { id: "h-team" }, tn("nav.team")), h("span.crumb", null, tn("team.crumb", { agents: agents.length, moving })), h("span.sp"), sprintSeg(ctx, "team")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      teamBand(ctx),
      h(
        "div.team",
        null,
        youColumn(ctx, me, items),
        agents.length ? agents.map((a) => agentColumn(ctx, a, items)) : h("div.empty", null, h("b", null, tn("s.team.noAgentsOnThisBoard")), tn("s.team.peopleMarkedAsAgentsAppear")),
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
    h("div.col-h", null, face(me), h("div.who", null, h("b", null, me.name), h("span", null, me.role || tn("s.team.operator"))), ring(frac, "var(--amber)")),
    h(
      "div.col-s",
      null,
      h("div", null, h("b", null, String(mine.length)), h("span", null, tn("counts.forYou.short"))),
      h("div", null, h("b", null, String(mine.filter((i) => i.kind === "confirm").length)), h("span", null, tn("team.confirm"))),
      h("div", null, h("b", { style: late ? "color:var(--red)" : null }, String(late)), h("span", null, tn("s.team.late"))),
    ),
    mine.length ? mine.map((it) => task(ctx, it, kindIcon(it, "you"), [it.id, it.kind === "task" && it.due ? fmtDay(parseDay(it.due)) : tn(`kind.${it.kind}`)])) : h("p.none", null, tn("s.team.nothingWaitingOnYou")),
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
    return task(ctx, it, statusIcon(it.status), [it.id, it.model, pr ? `#${pr.number} ${(LINK_STATES[pr.state] || pr.state || "").toLowerCase()}` : null, it.status === "blocked" ? tn("s.model.blocked").toLowerCase() : null]);
  };
  return h(
    "section.col",
    { "aria-label": agent.name },
    h(
      "div.col-h",
      null,
      face(agent),
      h("div.who", null, h("b", null, agent.name), h("span", null, [agent.role, modelText(ctx, agent.model)].filter(Boolean).join(" · "))),
      ring(c("done") / Math.max(1, sprintProgress(own).total), "var(--green)"),
    ),
    h(
      "div.col-s",
      null,
      h("div", null, h("b", null, String(c("in_progress") + c("in_review"))), h("span", null, tn("s.team.moving"))),
      h("div", null, h("b", { style: c("blocked") ? "color:var(--red)" : null }, String(c("blocked"))), h("span", null, tn("team.blocked"))),
      h("div", null, h("b", null, String(c("done"))), h("span", null, tn("team.done"))),
    ),
    sorted.length
      ? [
          open.map(card),
          // Finished work stays one click away instead of burying the open work.
          closed.length ? h("details.tk-done", null, h("summary", null, tn("team.closed", { n: closed.length })), closed.map(card)) : null,
        ]
      : h("p.none", null, tn("s.team.noItemsThisSprint")),
  );
}

function task(ctx, it, ico, chips) {
  const act = actionType(it, ctx.state);
  return h("a.tk", { href: ctx.itemHref(it), dataset: { ...(act ? { act } : {}), ...previewDataset(it) } }, ico, h("div", { style: "min-width:0" }, h("p", null, it.title), h("div.chips", null, actionBadge(act), chips.filter(Boolean).map((c) => h("span.chip", null, c)))));
}

/** A person's model as written, shown by its roster name when it is a roster id. */
function modelText(ctx, ref) {
  if (typeof ref !== "string" || !ref.trim()) return "";
  const hit = (ctx.state.roster || []).find((m) => m && m.id === ref.trim());
  return hit?.name || ref.trim();
}

// ---------- coordinators and tokens by model ----------

const AVAIL_PILL = { available: "grn", limited: "amb", disabled: "red" };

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
          av ? h(`span.pill.${AVAIL_PILL[av.status]}`, { dataset: { status: av.status } }, tn(`mg.avail.${av.status}`)) : h("span"),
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
