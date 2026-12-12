import { h, icon } from "../h.js";
import { t as tn } from "../i18n.js";
import { AUDIT_KINDS, auditEntries, auditSummary, filterAudit } from "../audit.js";
import { fmtDayLong, parseDay } from "../model.js";
import { relTimeEl } from "./common.js";

const PAGE = 200;
const KIND_ICON = { confirm: "confirm", decision: "decision", note: "copy", update: "log", merge: "check", release: "out", opened: "pr", closed: "close", commit: "pr" };

function uiState(ctx) {
  return ctx.ui.log || (ctx.ui.log = { q: "", kinds: new Set(), limit: PAGE });
}

function whoName(ctx, who) {
  if (who === "operator") return tn("log.who.you");
  if (who === "repo") return tn("log.who.repo");
  if (who === "agent") return tn("log.who.agent");
  return ctx.person(who)?.name || who;
}

function clock(iso, tz) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

function row(ctx, r) {
  const items = r.items.map((id) => {
    const it = ctx.item(id);
    return it ? h("a.iid", { href: ctx.itemHref(it), title: it.title, "aria-label": `${it.id}: ${it.title}` }, it.id) : h("span.iid", null, id);
  });
  const pr = r.pr ? (r.pr.url ? h("a.iid.pr", { href: r.pr.url, target: "_blank", rel: "noopener noreferrer" }, r.pr.number != null ? `#${r.pr.number}` : "PR") : h("span.iid.pr", null, r.pr.number != null ? `#${r.pr.number}` : "PR")) : null;
  return h(
    "li.au",
    { dataset: { kind: r.kind, who: r.who } },
    h("span.au-time.mono", null, clock(r.at, ctx.tz)),
    h(`span.au-kind.k-${r.kind}`, null, icon(KIND_ICON[r.kind] || "log"), tn(`log.kind.${r.kind}`)),
    h("span.au-who", null, whoName(ctx, r.who)),
    h("p.au-what", null, r.text),
    h("span.au-obj", null, pr, items),
    relTimeEl(r.at, ctx),
  );
}

export function logView(ctx) {
  const ui = uiState(ctx);
  const mineOnly = ctx.route.tab === "yours";
  const all = auditEntries(ctx.state, { tz: ctx.tz });
  const week = auditSummary(all, ctx.now);
  const totals = {};
  for (const r of all) totals[r.kind] = (totals[r.kind] || 0) + 1;
  const kinds = AUDIT_KINDS.filter((k) => totals[k]);

  const list = h("div.au-list", { "aria-live": "polite" });
  const count = h("span.crumb", { id: "log-count" });
  const paint = () => {
    const shown = filterAudit(all, { kinds: ui.kinds, who: mineOnly ? "operator" : "", q: ui.q });
    count.textContent = `· ${shown.length === all.length ? tn("log.count", { n: all.length }) : tn("log.countOf", { n: shown.length, total: all.length })}`;
    list.replaceChildren();
    if (!all.length) {
      list.append(h("div.empty", null, h("b", null, tn("log.empty.title")), tn("log.empty.body")));
      return;
    }
    if (!shown.length) {
      list.append(h("div.empty", null, h("b", null, tn("log.none")), h("button.btn", { type: "button", onclick: () => { ui.q = ""; ui.kinds.clear(); ctx.redraw(); } }, tn("log.clear"))));
      return;
    }
    const page = shown.slice(0, ui.limit);
    let day = null;
    let ol = null;
    for (const r of page) {
      if (r.day !== day) {
        day = r.day;
        const n = shown.filter((x) => x.day === day).length;
        ol = h("ol.au-ol");
        list.append(h("section.au-day", { dataset: { day } }, h("h3", null, fmtDayLong(parseDay(day)), h("span", null, tn("log.count", { n }))), ol));
      }
      ol.append(row(ctx, r));
    }
    if (shown.length > page.length) {
      list.append(h("button.btn.au-more", { type: "button", onclick: () => { ui.limit += PAGE; paint(); } }, tn("log.more", { n: Math.min(PAGE, shown.length - page.length), left: shown.length - page.length })));
    }
  };

  const toggle = (k) => {
    if (ui.kinds.has(k)) ui.kinds.delete(k);
    else ui.kinds.add(k);
    ui.limit = PAGE;
    ctx.setPendingFocus(`log-k-${k}`);
    ctx.redraw();
  };
  const summary = h(
    "section.au-sum",
    { dataset: { auditSummary: "" }, "aria-label": tn("log.week") },
    h("span.au-sum-h", null, tn("log.week")),
    kinds.length ? kinds.map((k) => h("span.au-stat", { dataset: { kind: k } }, h("b", null, String(week[k] || 0)), tn(`log.kind.${k}`))) : null,
  );
  const chips = h(
    "div.au-kinds",
    { role: "group", "aria-label": tn("log.filter") },
    h("button.rm-chip", { type: "button", "aria-pressed": ui.kinds.size ? "false" : "true", dataset: { fk: "log-k-all" }, onclick: () => { ui.kinds.clear(); ui.limit = PAGE; ctx.redraw(); } }, tn("log.all")),
    kinds.map((k) =>
      h("button.rm-chip", { type: "button", "aria-pressed": ui.kinds.has(k) ? "true" : "false", dataset: { fk: `log-k-${k}`, kind: k } }, h(`i.au-dot.k-${k}`, { "aria-hidden": "true" }), tn(`log.kind.${k}`), h("span.n.mono", null, String(totals[k]))),
    ),
  );
  for (const b of chips.querySelectorAll("button[data-kind]")) b.addEventListener("click", () => toggle(b.dataset.kind));
  const search = h("input.rg-q", {
    type: "search",
    placeholder: tn("log.search"),
    "aria-label": tn("log.search"),
    value: ui.q,
    dataset: { fk: "log-q" },
    oninput: (e) => {
      ui.q = e.target.value;
      ui.limit = PAGE;
      paint();
    },
  });
  const seg = h(
    "nav.seg",
    { "aria-label": tn("log.scope") },
    h("a", { href: ctx.href("log", null, { tab: null, sprint: null }), aria: { current: mineOnly ? null : "true" } }, tn("log.everything")),
    h("a", { href: ctx.href("log", null, { tab: "yours", sprint: null }), aria: { current: mineOnly ? "true" : null } }, tn("log.yours")),
  );
  paint();
  return h(
    "section.view",
    { "aria-labelledby": "h-log" },
    h("div.top", null, h("h1", { id: "h-log" }, tn("nav.log")), count, h("span.sp"), seg),
    h("div.scroll", null, h("div.set.wide.audit", null, summary, h("div.au-tools", null, search, chips), list)),
  );
}
