import { h } from "../h.js";
import { t as tn } from "../i18n.js";
import {
  EMPTY_COPY,
  WEEKDAYS,
  collectActivity,
  collectUndated,
  countPhrase,
  filterEvents,
  heatLevel,
  hoursFor,
  slotLabel,
  summarize,
  weekdayOf,
} from "../analytics.js";
import { addDays, fmtDay, fmtStamp, isoDay, parseDay, groupProgress, sprintProgress, sprintRange } from "../model.js";
import { laneDot, linkPill, sprintBanner, topbar } from "./common.js";
import { sprintSeg } from "./overview.js";
import { rosterBreakdown, rosterName } from "../stack.js";
import { flowSections } from "./flow.js";

const TYPES = [
  ["both", "Both"],
  ["pr", "PRs"],
  ["commit", "Commits"],
  ["you", "Yours"],
];

export function analyticsView(ctx) {
  const range = sprintRange(ctx.sprint);
  const start = isoDay(range.start);
  const end = isoDay(range.end);
  const days = [];
  for (let i = 0; i < range.days; i += 1) days.push(isoDay(addDays(range.start, i)));

  const type = TYPES.some(([id]) => id === ctx.route.tab) ? ctx.route.tab : "both";
  const laneId = ctx.route.lane && ctx.lane(ctx.route.lane) ? ctx.route.lane : null;
  const ui = ctx.ui.analytics || (ctx.ui.analytics = { day: null, slot: null });

  const all = collectActivity(ctx.state, { start, end, tz: ctx.tz });
  const events = filterEvents(all, { type, group: laneId });
  // Linked PRs with no `updated` time still count in the totals.
  const undated = filterEvents(collectUndated(ctx.state, ctx.sprint.id, all), { type, group: laneId });
  const summary = summarize(events, undated);
  const day = selectedDay(ui, days, events, isoDay(ctx.today));
  const hours = hoursFor(events, day);
  const maxHeat = Math.max(0, ...summary.heat.flat().map((cell) => cell.total));

  const windowLabel = ctx.readOnly ? `${fmtDay(range.start)} – ${fmtDay(range.end)}` : "this sprint";

  return h(
    "section.view",
    { "aria-label": "Analytics" },
    topbar(tn("nav.analytics"), ctx.sprint.name, sprintSeg(ctx, "analytics")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.ov",
        null,
        h("p.an-lead", { id: "an-hot", "data-tour": "analytics" }, summary.caption),
        filters(ctx, type, laneId),
        sprintLine(ctx, laneId),
        progressSection(ctx, laneId),
        events.length || undated.length ? body(ctx, { summary, events, days, day, hours, windowLabel, maxHeat, ui, type }) : emptyState(all.length, type),
        type === "commit" || type === "you" ? null : flowSections(ctx, { start, end, laneId }),
        rosterBlock(ctx),
      ),
    ),
  );
}

function rosterBlock(ctx) {
  const rows = rosterBreakdown(ctx.state);
  if (!rows.length) return null;
  return h(
    "section.an-sec",
    { "aria-label": "Roster" },
    h("h2", null, "Roster"),
    h(
      "ul.roster-counts",
      null,
      rows.map((row) => h("li", null, `${rosterName(ctx.state, row.id)} · ${row.items === 1 ? "1 item" : `${row.items} items`} · ${row.prs === 1 ? "1 PR" : `${row.prs} PRs`}`)),
    ),
  );
}

function filters(ctx, type, laneId) {
  return h(
    "div.an-filters",
    null,
    h(
      "nav.seg",
      { "aria-label": "Activity type" },
      TYPES.map(([id, label]) =>
        h(
          "a",
          {
            href: ctx.href("analytics", null, { tab: id === "both" ? null : id }),
            aria: { current: type === id ? "true" : null },
          },
          label,
        ),
      ),
    ),
    h(
      "nav.seg",
      { "aria-label": "Lane" },
      h("a", { href: ctx.href("analytics", null, { lane: null }), aria: { current: laneId ? null : "true" } }, "All"),
      ctx.state.lanes.map((lane) =>
        h(
          "a",
          {
            href: ctx.href("analytics", null, { lane: lane.id }),
            aria: { current: laneId === lane.id ? "true" : null },
          },
          lane.name,
        ),
      ),
    ),
  );
}

function emptyState(total, type) {
  if (total && type === "you") {
    return h(
      "div.empty",
      null,
      h("b", null, "No decisions from you in this sprint"),
      "Confirmations, answers, and choices stay in this browser and are counted here. They are not written into the board JSON.",
    );
  }
  if (total) return h("div.empty", null, h("b", null, "Nothing matches this filter"), "Choose Both or All to see the sprint again.");
  return h(
    "div.empty",
    null,
    h("b", null, EMPTY_COPY.title),
    EMPTY_COPY.body,
    h("pre.an-ex", null, EMPTY_COPY.example),
  );
}

function body(ctx, { summary, events, days, day, hours, windowLabel, maxHeat, ui, type }) {
  const listed = listFor(events, ui.slot);
  return h(
    "div",
    null,
    kpiRow(summary.kpis, windowLabel, summary.undated),
    groupSection(ctx, summary),
    daySection(ctx, summary, days, day, ui),
    hourSection(ctx, hours, day, ui),
    hotSection(ctx, summary, maxHeat, ui),
    listSection(ctx, listed, events, ui, type),
  );
}

function kpiRow(kpis, windowLabel, undated = 0) {
  const tiles = [
    [kpis.open, "open"],
    [kpis.merged, "merged"],
    [kpis.review, "in review"],
    [kpis.commits, "commits"],
  ];
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-kpi" },
    h("h2", { id: "an-kpi" }, "This sprint", windowLabel === "this sprint" ? null : h("span", null, windowLabel)),
    h(
      "div.kpis.an-kpis",
      null,
      tiles.map(([n, label]) => h("div.kpi", null, h("b", null, String(n)), h("span", null, label))),
    ),
    kpis.yours ? h("p.an-note", null, `${countPhrase(kpis.yours, "decision")} from you, kept in this browser.`) : null,
    undated
      ? h(
          "p.an-note",
          { id: "an-undated" },
          `${countPhrase(undated, "linked pull request")} ${undated === 1 ? "has" : "have"} no \`updated\` time. ${undated === 1 ? "It counts" : "They count"} in these totals and by group, not in the charts by day and hour.`,
        )
      : null,
  );
}

const PROGRESS_SEGS = [
  ["done", "an.progress.done", "--green"],
  ["review", "an.progress.review", "--violet"],
  ["progress", "an.progress.doing", "--blue"],
  ["blocked", "an.progress.blocked", "--red"],
  ["todo", "an.progress.todo", "--ink"],
];
const segColor = (token) => (token === "--ink" ? "color-mix(in srgb, var(--ink) 35%, var(--panel))" : `var(${token})`);

/** Items of the sprint in view, narrowed to the selected lane. */
const scopedItems = (ctx, laneId) => (laneId ? ctx.sprintItems.filter((it) => it.lane === laneId) : ctx.sprintItems);

/** The sprint's item progress, the same count as the Overview. Shown even when there is no PR or commit activity. */
function sprintLine(ctx, laneId) {
  const progress = sprintProgress(scopedItems(ctx, laneId));
  if (!progress.total) return null;
  const vars = { pct: progress.pct, done: progress.done, total: progress.total };
  const lane = laneId ? ctx.lane(laneId) : null;
  return h("p.an-note", { dataset: { sprintProgress: "" } }, lane ? tn("an.progress.lineLane", { ...vars, lane: lane.name }) : tn("an.progress.line", vars));
}

/** Item progress per group: the same sprintProgress the Overview uses, plus linked work still open. */
function progressSection(ctx, laneId) {
  const rows = groupProgress(scopedItems(ctx, laneId), ctx.state.lanes);
  if (!rows.length) return null;
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-progress", dataset: { groupProgress: "" } },
    h("h2", { id: "an-progress" }, tn("an.progress.title")),
    h("p.an-note", null, tn("an.progress.note")),
    h(
      "div",
      null,
      rows.map((r) =>
        h(
          "div.an-row",
          { dataset: { lane: r.lane.id } },
          h("span.nm", null, r.lane.color ? laneDot(r.lane) : null, r.lane.name),
          h(
            "span.mix",
            { role: "img", "aria-label": tn("an.progress.row", { done: r.done, total: r.total, pct: r.pct }) },
            PROGRESS_SEGS.map(([key, , token]) => (r[key] ? h("i", { style: { width: `${(r[key] / r.total) * 100}%`, background: segColor(token) } }) : null)),
          ),
          h("span.meta", null, `${tn("an.progress.row", { done: r.done, total: r.total, pct: r.pct })} · ${tn(r.openIssues === 1 ? "an.progress.openIssue" : "an.progress.openIssues", { n: r.openIssues })} · ${tn(r.openPrs === 1 ? "an.progress.openPr" : "an.progress.openPrs", { n: r.openPrs })}`),
        ),
      ),
    ),
    h("div.legend", { "aria-hidden": "true" }, PROGRESS_SEGS.map(([, label, token]) => h("span", null, h("i", { style: { background: segColor(token) } }), tn(label)))),
  );
}

function groupSection(ctx, summary) {
  const byId = new Map(summary.groups.map((g) => [g.id, g]));
  const rows = ctx.state.lanes.map((lane) => ({ lane, stats: byId.get(lane.id) || blankGroup(lane.id) }));
  for (const stats of summary.groups) {
    if (!ctx.lane(stats.id)) rows.push({ lane: { id: stats.id, name: stats.id || "Other", color: "" }, stats });
  }
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-groups" },
    h("h2", { id: "an-groups" }, tn("an.deliveries.title")),
    h("p.an-note", null, tn("an.deliveries.note")),
    h(
      "div",
      null,
      rows.map(({ lane, stats }) => groupRow(lane, stats)),
    ),
    h(
      "div.legend",
      { "aria-hidden": "true" },
      [
        ["Merged", "--green"],
        ["In review", "--violet"],
        ["Open", "--blue"],
        ["Other", "--ink"],
      ].map(([label, token]) => h("span", null, h("i", { style: { background: token === "--ink" ? "color-mix(in srgb, var(--ink) 35%, var(--panel))" : `var(${token})` } }), label)),
    ),
  );
}

function blankGroup(id) {
  return { id, open: 0, merged: 0, review: 0, other: 0, prs: 0, commits: 0, yours: 0, total: 0 };
}

function groupRow(lane, stats) {
  const meta = `${stats.open} open / ${stats.merged} merged · ${countPhrase(stats.commits, "commit")}${stats.yours ? ` · ${countPhrase(stats.yours, "decision")}` : ""}`;
  const segs = [
    [stats.merged, "var(--green)"],
    [stats.review, "var(--violet)"],
    [stats.open, "var(--blue)"],
    [stats.other, "color-mix(in srgb, var(--ink) 35%, var(--panel))"],
  ];
  return h(
    "div.an-row",
    null,
    h("span.nm", null, lane.color ? laneDot(lane) : null, lane.name),
    h(
      "span.mix",
      { "aria-hidden": "true" },
      stats.prs
        ? segs.map(([n, color]) => (n ? h("i", { style: { width: `${(n / stats.prs) * 100}%`, background: color } }) : null))
        : null,
    ),
    h("span.meta", null, meta),
  );
}

function daySection(ctx, summary, days, day, ui) {
  const infos = days.map((d) => summary.days.get(d) || { day: d, weekday: weekdayOf(d), prs: 0, commits: 0, yours: 0, total: 0 });
  const max = Math.max(1, ...infos.map((info) => info.total));
  const current = infos.find((info) => info.day === day) || infos[0];
  const cap = h("p.an-cap", { id: "an-day-cap" }, dayCaption(current));
  const show = (text) => {
    cap.textContent = text;
  };
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-days" },
    h("h2", { id: "an-days" }, tn("an.deliveries.day")),
    cap,
    h(
      "div.an-bars",
      { role: "group", "aria-label": "Events by day" },
      infos.map((info) => dayButton(ctx, info, max, info.day === day, ui, show, dayCaption(current))),
    ),
    h(
      "div.legend",
      { "aria-hidden": "true" },
      [
        ["PRs", "var(--signal)"],
        ["Commits", "var(--violet)"],
        ["Your decisions", "color-mix(in srgb, var(--ink) 55%, var(--panel))"],
      ].map(([label, background]) => h("span", null, h("i", { style: { background } }), label)),
    ),
    dayTable(infos),
  );
}

function dayButton(ctx, info, max, pressed, ui, show, fallback) {
  const label = dayCaption(info);
  const pct = Math.round((info.total / max) * 100);
  return h(
    "button.an-col",
    {
      type: "button",
      "aria-label": label,
      "aria-pressed": pressed ? "true" : "false",
      dataset: { fk: `day-${info.day}` },
      onclick: () => {
        ctx.ui.analytics.day = info.day;
        ctx.ui.analytics.slot = null;
        ctx.setPendingFocus(`day-${info.day}`);
        ctx.redraw();
      },
      onfocus: () => show(label),
      onblur: () => show(fallback),
      onmouseenter: () => show(label),
      onmouseleave: () => show(fallback),
    },
    h(
      "span.an-bar",
      { style: { height: `${pct}%` }, "aria-hidden": "true" },
      info.prs ? h("i.pr", { style: { flex: String(info.prs) } }) : null,
      info.commits ? h("i.cm", { style: { flex: String(info.commits) } }) : null,
      info.yours ? h("i.you", { style: { flex: String(info.yours) } }) : null,
    ),
  );
}

function dayCaption(info) {
  const when = `${WEEKDAYS[info.weekday] || ""} ${fmtDay(parseDay(info.day))}`.replace(/\s+/g, " ").trim();
  return `${when} · ${countPhrase(info.prs, "pull request")} · ${countPhrase(info.commits, "commit")}${info.yours ? ` · ${countPhrase(info.yours, "decision")}` : ""}`;
}

function dayTable(infos) {
  return h(
    "table.sr-only",
    null,
    h("caption", null, "Events by day"),
    h("thead", null, h("tr", null, ["Day", "Pull requests", "Commits", "Decisions"].map((name) => h("th", { scope: "col" }, name)))),
    h(
      "tbody",
      null,
      infos.map((info) =>
        h("tr", null, h("th", { scope: "row" }, info.day), h("td", null, String(info.prs)), h("td", null, String(info.commits)), h("td", null, String(info.yours))),
      ),
    ),
  );
}

function hourSection(ctx, hours, day, ui) {
  const info = { day, weekday: weekdayOf(day), prs: hours.reduce((n, slot) => n + slot.prs, 0), commits: hours.reduce((n, slot) => n + slot.commits, 0), yours: hours.reduce((n, slot) => n + slot.yours, 0), total: hours.reduce((n, slot) => n + slot.total, 0) };
  const max = Math.max(1, ...hours.map((slot) => slot.total));
  const cap = h("p.an-cap", { id: "an-hour-cap" }, hourCaption(info, null));
  const show = (text) => {
    cap.textContent = text;
  };
  const fallback = hourCaption(info, null);
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-hours" },
    h("h2", { id: "an-hours" }, tn("an.deliveries.hour"), h("span", null, fmtDay(parseDay(day)))),
    cap,
    h(
      "div.an-bars.an-hours",
      { role: "group", "aria-label": `Events by hour on ${day}` },
      hours.map((slot) => hourButton(ctx, slot, day, max, ui, show, fallback)),
    ),
    h(
      "table.sr-only",
      null,
      h("caption", null, `Events by hour on ${day}`),
      h("thead", null, h("tr", null, ["Hour", "Pull requests", "Commits", "Decisions"].map((name) => h("th", { scope: "col" }, name)))),
      h(
        "tbody",
        null,
        hours.map((slot) =>
          h(
            "tr",
            null,
            h("th", { scope: "row" }, `${String(slot.hour).padStart(2, "0")}:00`),
            h("td", null, String(slot.prs)),
            h("td", null, String(slot.commits)),
            h("td", null, String(slot.yours)),
          ),
        ),
      ),
    ),
  );
}

function hourButton(ctx, slot, day, max, ui, show, fallback) {
  const label = `${String(slot.hour).padStart(2, "0")}:00 · ${countPhrase(slot.prs, "pull request")} · ${countPhrase(slot.commits, "commit")}${slot.yours ? ` · ${countPhrase(slot.yours, "decision")}` : ""}`;
  const pct = Math.round((slot.total / max) * 100);
  const pressed = Boolean(ui.slot && ui.slot.hour === slot.hour && (ui.slot.day ? ui.slot.day === day : weekdayOf(day) === ui.slot.weekday));
  return h(
    "button.an-col",
    {
      type: "button",
      "aria-label": label,
      "aria-pressed": pressed ? "true" : "false",
      dataset: { fk: `hour-${day}-${slot.hour}` },
      onclick: () => {
        ctx.ui.analytics.day = day;
        ctx.ui.analytics.slot = { weekday: weekdayOf(day), hour: slot.hour, day };
        ctx.setPendingFocus(`hour-${day}-${slot.hour}`);
        ctx.redraw();
      },
      onfocus: () => show(label),
      onblur: () => show(fallback),
      onmouseenter: () => show(label),
      onmouseleave: () => show(fallback),
    },
    h(
      "span.an-bar",
      { style: { height: `${pct}%` }, "aria-hidden": "true" },
      slot.prs ? h("i.pr", { style: { flex: String(slot.prs) } }) : null,
      slot.commits ? h("i.cm", { style: { flex: String(slot.commits) } }) : null,
      slot.yours ? h("i.you", { style: { flex: String(slot.yours) } }) : null,
    ),
  );
}

function hourCaption(info) {
  return dayCaption(info);
}

function hotSection(ctx, summary, maxHeat, ui) {
  const hours = [0, 6, 12, 18];
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-heat" },
    h("h2", { id: "an-heat" }, "Hot days and hours"),
    h(
      "div.an-hot",
      null,
        h(
          "table.heat",
          null,
          h("caption", { class: "sr-only" }, "Events by weekday and hour"),
          h("colgroup", null, h("col.day"), h("col.hr", { span: "24" })),
        h(
          "thead",
          { "aria-hidden": "true" },
          h(
            "tr",
            null,
            h("th", null, ""),
            Array.from({ length: 24 }, (_, hour) => h("th.hr", { scope: "col" }, hours.includes(hour) ? String(hour) : "")),
          ),
        ),
        h(
          "tbody",
          null,
          WEEKDAYS.map((name, weekday) =>
            h(
              "tr",
              null,
              h("th", { scope: "row" }, name),
              summary.heat[weekday].map((cell, hour) =>
                h(
                  "td",
                  null,
                  h("button", {
                    type: "button",
                    "data-lv": String(heatLevel(cell.total, maxHeat)),
                    "aria-label": slotLabel(weekday, hour, cell),
                    "aria-pressed": ui.slot && ui.slot.weekday === weekday && ui.slot.hour === hour ? "true" : "false",
                    dataset: { fk: `slot-${weekday}-${hour}` },
                    onclick: () => {
                      ctx.ui.analytics.slot = { weekday, hour };
                      ctx.setPendingFocus(`slot-${weekday}-${hour}`);
                      ctx.redraw();
                    },
                  }),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        "ol.an-top",
        null,
        summary.top.length
          ? summary.top.map((row) => h("li", null, `${WEEKDAYS[row.weekday]} ${String(row.hour).padStart(2, "0")}:00 · ${countPhrase(row.total, "event")}`))
          : h("li", null, "No events in this sprint yet"),
      ),
    ),
  );
}

function listFor(events, slot) {
  if (!slot) return events;
  return events.filter((ev) => ev.weekday === slot.weekday && ev.hour === slot.hour && (slot.day == null || ev.day === slot.day));
}

function listSection(ctx, listed, events, ui, type) {
  const slot = ui.slot;
  const capped = listed.slice(0, 40);
  const more = listed.length - capped.length;
  const heading = slot
    ? `${slot.day ? fmtDay(parseDay(slot.day)) : WEEKDAYS[slot.weekday]} ${String(slot.hour).padStart(2, "0")}:00`
    : "Events";
  return h(
    "section.an-sec",
    { "aria-labelledby": "an-list" },
    h(
      "h2",
      { id: "an-list" },
      heading,
      h("span", null, String(listed.length)),
      slot
        ? h(
            "button.an-clear",
            {
              type: "button",
              onclick: () => {
                ctx.ui.analytics.slot = null;
                ctx.redraw();
              },
            },
            "Show all",
          )
        : null,
    ),
    capped.length
      ? h(
          "div.an-list",
          { role: "list" },
          capped.map((ev) => eventRow(ctx, ev)),
        )
      : h("p.an-note", null, type === "you" ? "No decisions in this hour." : "No events in this hour."),
    more > 0 ? h("p.an-note", null, `and ${more} more`) : null,
  );
}

function eventRow(ctx, ev) {
  const lane = ctx.lane(ev.group);
  const kind = ev.type === "pr" ? "PR" : ev.type === "commit" ? "Commit" : "You";
  return h(
    "div.an-ev",
    { role: "listitem" },
    h("span.k", null, kind),
    h("span.g", null, lane?.name || ev.group || "—"),
    h("span.tt", null, ev.title),
    ev.state ? linkPill(ev.state) : null,
    h("time", { datetime: ev.at }, fmtStamp(ev.at, ctx.tz)),
    ev.url ? h("a.ext", { href: ev.url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${ev.title}` }, "Open") : null,
  );
}

function selectedDay(ui, days, events, today) {
  if (ui.day && days.includes(ui.day)) return ui.day;
  const active = days.filter((day) => events.some((ev) => ev.day === day));
  const untilToday = active.filter((day) => day <= today);
  return untilToday.at(-1) || active.at(-1) || (days.includes(today) ? today : days.at(-1)) || today;
}
