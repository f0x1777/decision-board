import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import { fmtStamp } from "../model.js";
import { avatar, topbar } from "./common.js";

export function logView(ctx) {
  const mineOnly = ctx.route.tab === "yours";
  const op = ctx.state.project.operator;
  const entries = ctx.state.activity.filter((a) => !mineOnly || a.actor === op);
  const seg = h(
    "nav.seg",
    { "aria-label": "Log filter" },
    h("a", { href: ctx.href("log", null, { tab: null, sprint: null }), aria: { current: mineOnly ? null : "true" } }, "Everything"),
    h("a", { href: ctx.href("log", null, { tab: "yours", sprint: null }), aria: { current: mineOnly ? "true" : null } }, "Your decisions"),
  );
  return h(
    "section.view",
    { "aria-labelledby": "h-log" },
    h("div.top", null, h("h1", { id: "h-log" }, tn("nav.log")), h("span.crumb", null, "· every decision, newest first"), h("span.sp"), seg),
    h(
      "div.scroll",
      null,
      h(
        "div.set.wide",
        null,
        entries.length
          ? h(
              "ol.sbox.feed",
              { style: "list-style:none;margin:0" },
              entries.map((a) => {
                const p = ctx.person(a.actor);
                const it = ctx.item(a.item);
                return h(
                  "li.fe",
                  null,
                  avatar(p),
                  h("p.wrap", null, it ? h("a.iid", { href: ctx.itemHref(it), "aria-label": `${it.id}: ${it.title}` }, it.id) : null, h("b", { style: "font-weight:500" }, p?.name || a.actor), " ", a.text),
                  h("time", { datetime: a.at }, fmtStamp(a.at, ctx.tz)),
                );
              }),
            )
          : h("div.empty", null, h("b", null, "Nothing logged yet"), "Confirmations, answers and notes appear here."),
      ),
    ),
  );
}
