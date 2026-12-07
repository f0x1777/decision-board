import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { countPhrase, zonedParts } from "../analytics.js";
import { collectRegister, filterRegister, groupByDay, rangeFor, RANGES, registerFacets } from "../register.js";
import { fmtDay, fmtStamp, isoDay, parseDay } from "../model.js";

const WHO_LABEL = { operator: "You", agent: "Agent" };

function whoLabel(ctx, actor) {
  if (WHO_LABEL[actor]) return WHO_LABEL[actor];
  return ctx.person(actor)?.name || actor;
}

function uiState(ctx) {
  return ctx.ui.register || (ctx.ui.register = { q: "", who: "", kind: "", range: "all", from: "", to: "" });
}

/** Item chips for one entry. An id that is not an item stays as plain text. */
export function itemLinks(ctx, entry) {
  return entry.items.map((id) => {
    const it = ctx.item(id);
    return it ? h("a.iid", { href: ctx.itemHref(it), "aria-label": `${it.id}: ${it.title}`, title: it.title }, it.id) : h("span.iid", null, id);
  });
}

export function registerEntry(ctx, e) {
  return h(
    "li.rg-e",
    { dataset: { id: e.id, kind: e.kind, who: e.actor } },
    h("span.rg-id", null, e.id),
    h(
      "div.rg-b",
      null,
      h("p.rg-t", null, e.text),
      h(
        "div.rg-m",
        null,
        h("span.rg-who", null, whoLabel(ctx, e.actor)),
        h("span.rg-kind", null, e.kind),
        e.items.length ? h("span.rg-items", null, itemLinks(ctx, e)) : null,
        e.sourceUrl
          ? h("a.rg-src", { href: e.sourceUrl, target: "_blank", rel: "noopener noreferrer" }, "Source")
          : e.source
            ? h("span.rg-src", null, e.source)
            : null,
        h("time", { datetime: e.at }, fmtStamp(e.at, ctx.tz)),
      ),
    ),
  );
}

export function registerView(ctx) {
  const ui = uiState(ctx);
  const all = collectRegister(ctx.state, { tz: ctx.tz });
  const facets = registerFacets(all);
  const item = ctx.route.tab && ctx.item(ctx.route.tab) ? ctx.route.tab : "";
  const today = zonedParts(ctx.now, ctx.tz)?.day || isoDay(ctx.today);
  const itemIds = [...new Set(all.flatMap((e) => e.items))].filter((id) => ctx.item(id));

  const list = h("div.rg-list", { "aria-live": "polite" });
  const count = h("span.crumb", { id: "rg-count" });
  const paint = () => {
    const range = rangeFor(ui.range, today, { from: ui.from, to: ui.to });
    const shown = filterRegister(all, { q: ui.q, who: ui.who, kind: ui.kind, item, range });
    count.textContent = `· ${shown.length === all.length ? countPhrase(all.length, "decision") : `${shown.length} of ${all.length}`}`;
    list.replaceChildren();
    if (!all.length) {
      list.append(
        h(
          "div.empty",
          null,
          h("b", null, "No decisions recorded yet"),
          "Agents publish a `register` array in the board JSON: id, at, actor, kind, text, items. Your confirmations, answers and choices on this board appear here too.",
          h("pre.an-ex", null, `{\n  "id": "D12",\n  "at": "2026-12-05T18:20:00Z",\n  "actor": "operator",\n  "kind": "scope",\n  "text": "Ship the importer behind a flag.",\n  "items": ["PLT-12"]\n}`),
        ),
      );
      return;
    }
    if (!shown.length) {
      list.append(
        h(
          "div.empty",
          null,
          h("b", null, "Nothing matches these filters"),
          h(
            "button.btn",
            {
              type: "button",
              onclick: () => {
                Object.assign(ui, { q: "", who: "", kind: "", range: "all", from: "", to: "" });
                if (item) ctx.go(ctx.href("register", null, { tab: null }));
                else ctx.redraw();
              },
            },
            "Clear filters",
          ),
        ),
      );
      return;
    }
    for (const group of groupByDay(shown)) {
      list.append(
        h(
          "section.rg-day",
          { dataset: { day: group.day } },
          h("h3", null, fmtDay(parseDay(group.day)), h("span", null, countPhrase(group.entries.length, "decision"))),
          h("ol.rg-ol", null, group.entries.map((e) => registerEntry(ctx, e))),
        ),
      );
    }
  };

  const pick = (key) => (e) => {
    ui[key] = e.target.value;
    ctx.setPendingFocus(`rg-${key}`);
    ctx.redraw();
  };
  const select = (key, label, options, value) =>
    h(
      "label.rg-f",
      null,
      h("span", null, label),
      h("select", { dataset: { fk: `rg-${key}` }, onchange: pick(key) }, h("option", { value: "" }, "All"), options.map(([v, text]) => h("option", { value: v, selected: v === value }, text))),
    );

  const itemSelect = h(
    "label.rg-f",
    null,
    h("span", null, "Item"),
    h(
      "select",
      { dataset: { fk: "rg-item" }, onchange: (e) => ctx.go(ctx.href("register", null, { tab: e.target.value || null })) },
      h("option", { value: "" }, "All"),
      itemIds.map((id) => h("option", { value: id, selected: id === item }, `${id} · ${ctx.item(id).title}`.slice(0, 80))),
    ),
  );

  const custom = ui.range === "custom";
  const controls = h(
    "div.rg-tools",
    null,
    h(
      "input.rg-q",
      {
        type: "search",
        placeholder: "Search decisions",
        "aria-label": "Search decisions",
        value: ui.q,
        dataset: { fk: "rg-q" },
        oninput: (e) => {
          ui.q = e.target.value;
          paint();
        },
      },
    ),
    h(
      "div.rg-row",
      null,
      select("who", "Who", facets.who.map((w) => [w, whoLabel(ctx, w)]), ui.who),
      select("kind", "Kind", facets.kinds.map((k) => [k, k]), ui.kind),
      itemSelect,
    ),
    h(
      "div.rg-row",
      null,
      h(
        "div.seg",
        { role: "group", "aria-label": "Date range" },
        RANGES.map(([id, label]) =>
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
            label,
          ),
        ),
      ),
      custom
        ? h(
            "div.rg-dates",
            null,
            h("label.rg-f", null, h("span", null, "From"), h("input", { type: "date", value: ui.from, dataset: { fk: "rg-from" }, onchange: pick("from") })),
            h("label.rg-f", null, h("span", null, "To"), h("input", { type: "date", value: ui.to, dataset: { fk: "rg-to" }, onchange: pick("to") })),
          )
        : null,
    ),
  );

  paint();
  return h(
    "section.view",
    { "aria-labelledby": "h-rg" },
    h("div.top", null, h("h1", { id: "h-rg" }, tn("nav.register")), count),
    h("div.scroll", null, h("div.set.wide", null, controls, list)),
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
    h("h3", { id: "h-rg-item" }, "Decisions", h("span", null, countPhrase(rows.length, "decision"))),
    h("ol.rg-ol", null, shown.map((e) => registerEntry(ctx, e))),
    h("a.rg-all", { href: ctx.href("register", null, { tab: it.id }) }, rows.length > shown.length ? `All ${rows.length} decisions` : "Open in the register"),
  );
}
