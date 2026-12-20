import { h } from "../h.js";
import { t } from "../i18n.js";
import { questionFor } from "../model.js";
import { childProgress, childrenOf, isAnswered, parentOf, readyToContinue } from "../nested.js";
import { statusPill } from "./common.js";

/** "Part of <parent>" above a child card. Null when the item has no parent on this board. */
export function nestedCrumb(ctx, it) {
  const parent = parentOf(ctx.state.items, it);
  if (!parent) return null;
  return h("nav.nest-crumb", { "aria-label": t("nest.part"), dataset: { nestCrumb: parent.id } }, t("nest.part"), " ", h("a", { href: ctx.itemHref(parent), onclick: () => ctx.setNavSource?.("list") }, h("span.mono", null, parent.id), " ", parent.title));
}

function childLine(ctx, c) {
  const q = questionFor(c, ctx.state);
  const answered = isAnswered(c);
  const detail = answered
    ? h("span.sub.nest-ans", null, `${t("nest.answered")}: ${c.lastAnswer.text || ""}`)
    : q?.options?.length
      ? h("span.sub.nest-opts", null, `${t("nest.options")}: ${q.options.map((o) => o.label || o.id).join(" / ")}`)
      : null;
  return h(
    "li.nest-child",
    { dataset: { nestChild: c.id, answered: answered ? "true" : "false" } },
    h("a.nest-link", { href: ctx.itemHref(c), onclick: () => ctx.setNavSource?.("list"), "aria-label": `${t("nest.open")} ${c.id}` }, h("span.mono", null, c.id), " ", h("b", null, c.title)),
    statusPill(c.status),
    c.needs ? h("span.pill.mut", null, t("nest.needs", { who: c.needs })) : null,
    detail,
  );
}

/** On a parent card: children as a compact list with a progress count. Null for an item with no children. */
export function nestedBlock(ctx, it) {
  const kids = childrenOf(ctx.state.items, it.id);
  if (!kids.length) return null;
  const { done, total } = childProgress(ctx.state.items, it.id);
  return h(
    "section.nest",
    { "aria-label": t("nest.title"), dataset: { nest: it.id } },
    h(
      "h3.nest-head",
      null,
      t("nest.title"),
      h("span.pill.sig.nest-progress", { dataset: { nestProgress: `${done}/${total}` } }, t("nest.progress", { done, total })),
      readyToContinue(ctx.state.items, it) ? h("span.pill.grn.nest-ready", { dataset: { nestReady: "" } }, t("nest.ready")) : null,
    ),
    h("ul.nest-list", null, kids.map((c) => childLine(ctx, c))),
  );
}

/** Summary line of a collapsible group of children in a list. */
export function nestGroupLabel(items, parentItem) {
  const { done, total } = childProgress(items, parentItem.id);
  return t("nest.group", { n: total, done, total });
}
