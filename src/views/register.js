import { h } from "../h.js";
import { openDialog, pageHead } from "../ui.js";
import { t as tn, tc } from "../i18n.js";
import { zonedParts } from "../analytics.js";
import { collectRegister, decisionStatus, filterRegister, groupByDay, parseChoice, pendingDecisions, rangeFor, RANGES, registerFacets } from "../register.js";
import { isoDay } from "../model.js";
import { dayHeading, relTimeEl, statusPill } from "./common.js";
import { absTime } from "../reltime.js";
import { getLocale } from "../i18n.js";

const WHO_KEY = { operator: "log.who.you", agent: "log.who.agent" };

const decCount = (n) => tn(n === 1 ? "dec.count.one" : "dec.count", { n });

/** The register kinds this page knows; any other is the agent's own word. */
const KINDS = ["decision", "confirmation", "answer", "scope", "priority", "release", "policy", "risk", "note"];
const kindLabel = (kind) => (KINDS.includes(kind) ? tn(`regkind.${kind}`) : kind);

function whoLabel(ctx, actor) {
  if (WHO_KEY[actor]) return tn(WHO_KEY[actor]);
  return ctx.person(actor)?.name || actor;
}

function uiState(ctx) {
  return ctx.ui.register || (ctx.ui.register = { q: "", who: "", kind: "", range: "all", from: "", to: "", status: "", sel: "", moreOpen: false });
}

/** Item chips for one entry. An id that is not an item stays as plain text. */
export function itemLinks(ctx, entry) {
  return entry.items.map((id) => {
    const it = ctx.item(id);
    return it ? h("a.iid", { href: ctx.itemHref(it), "aria-label": `${it.id}: ${it.title}`, title: it.title }, it.id) : h("span.iid", null, id);
  });
}

// A short id (D28) fits the narrow column; a long one gets its own line instead of breaking into pieces.
const idTag = (id) => h(`span.rg-id${String(id).length > 6 ? ".long" : ""}`, null, id);

export function registerEntry(ctx, e, { onSelect = null, selected = false, status = null } = {}) {
  const st = status || decisionStatus(e, ctx.state);
  const choice = parseChoice(e.text);
  // What the board recorded itself has a generated id; the card it was about says more.
  const card = e.origin === "board" ? ctx.item(e.items[0]) : null;
  const body = [
    choice ? h("span.rg-choice", null, h("b", null, choice.id), choice.label ? ` ${choice.label}` : "") : null,
    card ? h("p.rg-t.rg-card", null, card.title) : null,
    h(card ? "p.rg-t.rg-said" : "p.rg-t", null, e.text),
  ];
  return h(
    `li.rg-e${selected ? ".is-sel" : ""}`,
    { dataset: { id: e.id, kind: e.kind, who: e.actor, status: st } },
    e.origin === "board" ? null : idTag(e.id),
    h(
      "div.rg-b",
      null,
      // A native button selects the entry, so the keyboard and screen readers get it for free.
      onSelect ? h("button.rg-pick", { type: "button", "aria-pressed": selected ? "true" : "false", dataset: { pick: e.id }, onclick: () => onSelect(e.id) }, body) : body,
      h(
        "div.rg-m",
        null,
        h(`span.rg-st.st-${st}`, null, tn(`dec.status.${st}`)),
        h("span.rg-who", null, whoLabel(ctx, e.actor)),
        h("span.rg-kind", null, kindLabel(e.kind)),
        e.items.length ? h("span.rg-items", null, itemLinks(ctx, e)) : null,
        // A plain-text source repeats on most rows; it stays in the detail pane.
        e.sourceUrl ? h("a.rg-src", { href: e.sourceUrl, target: "_blank", rel: "noopener noreferrer" }, tn("dec.source")) : null,
        relTimeEl(e.at, ctx),
      ),
    ),
  );
}

/** The context of one decision: what was chosen, by whom and when, the full text and the items it touched. */
function decisionDetail(ctx, e, all) {
  if (!e) return h("div.rg-hint", null, h("b", null, tn("dec.detail.none")), tn("dec.detail.hint"));
  const status = decisionStatus(e, ctx.state);
  const choice = parseChoice(e.text);
  const related = all.filter((x) => x.id !== e.id && x.items.some((id) => e.items.includes(id))).slice(0, 5);
  return h(
    "div.rg-detail-in",
    { dataset: { detail: e.id } },
    h("div.rg-d-h", null, h(`span.rg-st.st-${status}`, null, tn(`dec.status.${status}`)), h("span.rg-kind", null, kindLabel(e.kind)), e.origin === "board" ? null : h("span.mono.sub", null, e.id)),
    choice ? h("p.rg-d-choice", null, tn("dec.chose"), " ", h("b", null, choice.id), choice.label ? ` · ${choice.label}` : "") : null,
    h("p.rg-d-who", null, whoLabel(ctx, e.actor), " · ", absTime(e.at, ctx.tz, getLocale()) || e.at),
    h("p.rg-d-text", null, e.text),
    e.sourceUrl ? h("a.rg-src", { href: e.sourceUrl, target: "_blank", rel: "noopener noreferrer" }, e.source) : e.source ? h("p.sub", null, e.source) : null,
    e.items.length
      ? h(
          "div.rg-d-items",
          null,
          h("h4", null, tn("dec.detail.items")),
          e.items.map((id) => {
            const it = ctx.item(id);
            return h("div.rg-d-item", null, it ? h("a.iid", { href: ctx.itemHref(it) }, it.id) : h("span.iid", null, id), it ? h("span", null, it.title) : h("span.sub", null, tn("dec.detail.notOnBoard")), it ? statusPill(it.status) : null);
          }),
        )
      : null,
    related.length
      ? h("div.rg-d-rel", null, h("h4", null, tn("dec.detail.related")), related.map((x) => h("p", null, x.origin === "board" ? null : h("span.mono.sub", null, x.id), " ", x.text.slice(0, 160))))
      : null,
  );
}

export function registerView(ctx) {
  const ui = uiState(ctx);
  const all = collectRegister(ctx.state, { tz: ctx.tz });
  const facets = registerFacets(all);
  const item = ctx.route.tab && ctx.item(ctx.route.tab) ? ctx.route.tab : "";
  const today = zonedParts(ctx.now, ctx.tz)?.day || isoDay(ctx.today);
  const itemIds = [...new Set(all.flatMap((e) => e.items))].filter((id) => ctx.item(id));
  const pending = ctx.readOnly ? [] : pendingDecisions(ctx.state, (it) => ctx.turn(it));
  const byId = new Map(ctx.state.items.map((it) => [it.id, it]));
  const statusOf = new Map(all.map((e) => [e.id, decisionStatus(e, ctx.state, byId)]));

  const list = h("div.rg-list", { "aria-live": "polite" });
  const detail = h("aside.rg-detail", { "aria-label": tn("dec.detail.title") });
  const count = h("span.crumb", { id: "rg-count" });
  const select = (id) => {
    ui.sel = id;
    paint();
    // A phone has no room for a second column: the context opens over the list.
    if (window.matchMedia("(max-width:900px)").matches) {
      openDialog({ title: tn("dec.detail.title"), closeLabel: tn("rmx.close"), body: decisionDetail(ctx, all.find((e) => e.id === id), all) });
      return;
    }
    // The list is rebuilt: put focus back on the same entry.
    list.querySelector(`button.rg-pick[data-pick="${CSS.escape(id)}"]`)?.focus();
  };
  const paint = () => {
    const range = rangeFor(ui.range, today, { from: ui.from, to: ui.to });
    const filtered = filterRegister(all, { q: ui.q, who: ui.who, kind: ui.kind, item, range });
    const shown = ui.status && ui.status !== "pending" ? filtered.filter((e) => statusOf.get(e.id) === ui.status) : ui.status === "pending" ? [] : filtered;
    const needle = ui.q.trim().toLowerCase();
    const pend = (!ui.status || ui.status === "pending") && !ui.who && !ui.kind && !item && ui.range === "all" ? pending.filter((p) => !needle || `${p.id} ${p.title}`.toLowerCase().includes(needle)) : [];
    // Pending asks are listed too, so they count in both figures.
    const n = shown.length + pend.length;
    const total = all.length + pending.length;
    const base = n === total ? decCount(total) : tn("dec.countOf", { n, total });
    count.textContent = `${pending.length ? `${tc("dec.pendingCount", pending.length)} · ` : ""}${base}`;
    list.replaceChildren();
    if (!all.length && !pending.length) {
      list.append(
        h(
          "div.empty",
          null,
          h("b", null, tn("dec.empty.title")),
          tn("dec.empty.body"),
          h("pre.an-ex", null, `{\n  "id": "D12",\n  "at": "2026-12-05T18:20:00Z",\n  "actor": "operator",\n  "kind": "scope",\n  "text": "Ship the importer behind a flag.",\n  "items": ["PLT-12"]\n}`),
        ),
      );
      detail.replaceChildren();
      return;
    }
    if (!shown.length && !pend.length) {
      list.append(
        h(
          "div.empty",
          null,
          h("b", null, tn("dec.none")),
          h(
            "button.btn",
            {
              type: "button",
              onclick: () => {
                Object.assign(ui, { q: "", who: "", kind: "", range: "all", from: "", to: "", status: "" });
                if (item) ctx.go(ctx.href("register", null, { tab: null }));
                else ctx.redraw();
              },
            },
            tn("log.clear"),
          ),
        ),
      );
      detail.replaceChildren(decisionDetail(ctx, null, all));
      return;
    }
    if (pend.length) {
      list.append(
        h(
          "section.rg-status",
          { dataset: { status: "pending" } },
          h("h2", null, tn("dec.status.pending"), h("span", null, String(pend.length))),
          h(
            "ol.rg-ol",
            null,
            pend.map((p) => {
              const it = ctx.item(p.item);
              return h(
                "li.rg-e.pending",
                { dataset: { id: p.id, status: "pending" } },
                idTag(p.id),
                h(
                  "div.rg-b",
                  null,
                  h("p.rg-t.q", null, p.title),
                  h(
                    "div.rg-m",
                    null,
                    h("span.rg-st.st-pending", null, tn("dec.status.pending")),
                    p.options ? h("span", null, tn("dec.options", { n: p.options })) : null,
                    p.recommended ? h("span", null, tn("dec.recommends", { label: p.recommended })) : null,
                    p.at ? relTimeEl(p.at, ctx) : null,
                    it ? h("a.rg-answer", { href: ctx.itemHref(it) }, tn("dec.answer")) : null,
                  ),
                ),
              );
            }),
          ),
        ),
      );
    }
    for (const status of ["answered", "executed"]) {
      const group = shown.filter((e) => statusOf.get(e.id) === status);
      if (!group.length) continue;
      const sec = h("section.rg-status", { dataset: { status } }, h("h2", null, tn(`dec.status.${status}`), h("span", null, String(group.length))));
      for (const day of groupByDay(group)) {
        sec.append(
          h(
            "section.rg-day",
            { dataset: { day: day.day } },
            h("h3", null, dayHeading(day.day, { year: false }), h("span", null, decCount(day.entries.length))),
            h("ol.rg-ol", null, day.entries.map((e) => registerEntry(ctx, e, { onSelect: select, selected: e.id === ui.sel, status: statusOf.get(e.id) }))),
          ),
        );
      }
      list.append(sec);
    }
    const sel = shown.find((e) => e.id === ui.sel) || null;
    detail.replaceChildren(decisionDetail(ctx, sel, all));
  };

  const pick = (key) => (e) => {
    ui[key] = e.target.value;
    ctx.setPendingFocus(`rg-${key}`);
    ctx.redraw();
  };
  const selectBox = (key, label, options, value) =>
    h(
      "label.rg-f",
      null,
      h("span", null, label),
      h("select", { dataset: { fk: `rg-${key}` }, onchange: pick(key) }, h("option", { value: "" }, tn("dec.f.all")), options.map(([v, text]) => h("option", { value: v, selected: v === value }, text))),
    );

  const itemSelect = h(
    "label.rg-f",
    null,
    h("span", null, tn("dec.f.item")),
    h(
      "select",
      { dataset: { fk: "rg-item" }, onchange: (e) => ctx.go(ctx.href("register", null, { tab: e.target.value || null })) },
      h("option", { value: "" }, tn("dec.f.all")),
      itemIds.map((id) => h("option", { value: id, selected: id === item }, `${id} · ${ctx.item(id).title}`.slice(0, 80))),
    ),
  );

  const custom = ui.range === "custom";
  const statusCounts = { pending: pending.length, answered: 0, executed: 0 };
  for (const st of statusOf.values()) statusCounts[st] += 1;
  const filtersOn = Boolean(ui.who || ui.kind || item || ui.range !== "all");
  const controls = h(
    "div.rg-tools",
    null,
    h("input.rg-q", {
      type: "search",
      placeholder: tn("dec.search"),
      "aria-label": tn("dec.search"),
      value: ui.q,
      dataset: { fk: "rg-q" },
      oninput: (e) => {
        ui.q = e.target.value;
        paint();
      },
    }),
    h(
      "div.rg-row",
      null,
      h(
        "div.rg-statuses",
        { role: "group", "aria-label": tn("dec.status.filter") },
        [["", tn("dec.status.all"), pending.length + all.length], ["pending", tn("dec.status.pending"), statusCounts.pending], ["answered", tn("dec.status.answered"), statusCounts.answered], ["executed", tn("dec.status.executed"), statusCounts.executed]].map(([id, label, n]) =>
          h(
            "button.rm-chip",
            {
              type: "button",
              "aria-pressed": ui.status === id ? "true" : "false",
              dataset: { fk: `rg-st-${id || "all"}`, status: id || "all" },
              onclick: () => {
                ui.status = id;
                ctx.setPendingFocus(`rg-st-${id || "all"}`);
                ctx.redraw();
              },
            },
            label,
            h("span.n.mono", null, String(n)),
          ),
        ),
      ),
    ),
    h(
      `details.rg-more`,
      { open: filtersOn || ui.moreOpen ? true : null, ontoggle: (e) => { ui.moreOpen = e.currentTarget.open; } },
      h("summary", null, tn("dec.filters"), filtersOn ? h("span.n.mono", null, "•") : null),
      h(
        "div.rg-row",
        null,
        selectBox("who", tn("dec.f.who"), facets.who.map((w) => [w, whoLabel(ctx, w)]), ui.who),
        selectBox("kind", tn("dec.f.kind"), facets.kinds.map((k) => [k, kindLabel(k)]), ui.kind),
        itemSelect,
      ),
      h(
        "div.rg-row",
        null,
        h(
          "div.seg",
          { role: "group", "aria-label": tn("dec.f.range") },
          RANGES.map(([id]) =>
            h(
              "button",
              {
                type: "button",
                "aria-pressed": ui.range === id ? "true" : "false",
                dataset: { fk: `rg-range-${id}` },
                onclick: () => {
                  ui.range = id;
                  ctx.setPendingFocus(`rg-range-${id}`);
                  ctx.redraw();
                },
              },
              tn(`dec.range.${id}`),
            ),
          ),
        ),
        custom
          ? h(
              "div.rg-dates",
              null,
              h("label.rg-f", null, h("span", null, tn("dec.f.from")), h("input", { type: "date", value: ui.from, dataset: { fk: "rg-from" }, onchange: pick("from") })),
              h("label.rg-f", null, h("span", null, tn("dec.f.to")), h("input", { type: "date", value: ui.to, dataset: { fk: "rg-to" }, onchange: pick("to") })),
            )
          : null,
      ),
    ),
  );

  paint();
  return h(
    "section.view",
    { "aria-labelledby": "h-rg" },
    pageHead({ id: "h-rg", title: tn("nav.register"), sub: tn("dec.sub"), actions: [count] }),
    h("div.scroll", null, h("div.set.wide.dec", null, controls, h("div.rg-split", null, list, detail))),
  );
}

/** "Decisions" block on an item's detail. Hidden when the item has none. */
export function itemDecisions(ctx, it) {
  const rows = collectRegister(ctx.state, { tz: ctx.tz }).filter((e) => e.items.includes(it.id));
  if (!rows.length) return null;
  const shown = rows.slice(0, 5);
  return h(
    "section.linked.rg-item",
    { "aria-labelledby": "h-rg-item" },
    h("h3", { id: "h-rg-item" }, tn("an.decisions"), h("span", null, tc("count.decision", rows.length))),
    h("ol.rg-ol", null, shown.map((e) => registerEntry(ctx, e))),
    h("a.rg-all", { href: ctx.href("register", null, { tab: it.id }) }, rows.length > shown.length ? tn("s.register.allDecisions", { 0: rows.length }) : tn("s.register.openInTheRegister")),
  );
}
