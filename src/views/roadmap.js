import { h } from "../h.js";
import { addDays, daysBetween, fmtDay, parseDay, previewDataset, safeColor, sprintRange } from "../model.js";
import { laneDot, sprintBanner } from "./common.js";
import { sprintSeg } from "./overview.js";

export function roadmapView(ctx) {
  const r = sprintRange(ctx.sprint);
  const laneOrder = new Map(ctx.state.lanes.map((l, i) => [l.id, i]));
  const rows = ctx.sprintItems
    .filter((it) => it.start && it.due)
    .sort((a, b) => (laneOrder.get(a.lane) ?? 9) - (laneOrder.get(b.lane) ?? 9) || a.start.localeCompare(b.start));

  const todayIdx = daysBetween(r.start, ctx.today);
  const showToday = todayIdx >= 0 && todayIdx < r.days;
  const pctOf = (n) => `calc(100% / ${r.days} * ${n})`;

  const head = [];
  for (let i = 0; i < r.days; i++) {
    const d = addDays(r.start, i);
    head.push(h(`div${i % 7 === 0 ? ".wk" : ""}${showToday && i === todayIdx ? ".now" : ""}`, { title: showToday && i === todayIdx ? "Today" : null }, String(d.getUTCDate())));
  }

  return h(
    "section.view",
    { "aria-labelledby": "h-rm" },
    h("div.top", null, h("h1", { id: "h-rm" }, "Roadmap"), h("span.crumb", null, `· ${fmtDay(r.start)} – ${fmtDay(r.end)}`), h("span.sp"), sprintSeg(ctx, "roadmap")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.rm",
        null,
        rows.length
          ? h(
              "div.rm-wrap",
              null,
              h(
                "div.rm-grid",
                { style: { "--days": String(r.days), minWidth: `${Math.max(900, 220 + r.days * 22)}px` } },
                h("div"),
                h("div.rm-head", { "aria-hidden": "true", style: { gridTemplateColumns: `repeat(${r.days},1fr)` } }, head),
                rows.map((it, idx) => {
                  const lane = ctx.lane(it.lane);
                  const s = Math.max(0, daysBetween(r.start, parseDay(it.start)));
                  const e = Math.min(r.days - 1, daysBetween(r.start, parseDay(it.due)));
                  const href = ctx.itemHref(it);
                  return [
                    h("div.rm-l", null, h("a", { href, tabindex: "-1", dataset: previewDataset(it) }, laneDot(lane), h("b", null, it.title)), h("span.mono", null, it.id)),
                    h(
                      "div.rm-r",
                      null,
                      showToday ? h("div.today-line", { style: { left: pctOf(todayIdx + 0.5) }, "aria-hidden": "true" }) : null,
                      e >= s
                        ? h(
                            `a.bar${it.status === "done" ? ".done" : ""}`,
                            {
                              href,
                              style: { left: pctOf(s), width: pctOf(e - s + 1), "--c": safeColor(lane?.color) },
                              dataset: previewDataset(it),
                              "aria-label": `${it.id} ${it.title}, ${fmtDay(parseDay(it.start))} to ${fmtDay(parseDay(it.due))}`,
                            },
                            it.summary || it.title,
                          )
                        : null,
                    ),
                  ];
                }),
              ),
            )
          : h("div.set", null, h("div.empty", null, h("b", null, "No dated items in this sprint"), "Items with both start and due dates appear here as bars.")),
      ),
    ),
  );
}
