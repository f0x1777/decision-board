import { h } from "../h.js";
import { t as tn, tc } from "../i18n.js";
import { collectPrRecords, funnelOf, prKey, prLinks, resolveStages, stageInfo, stageOf } from "../flow.js";
import { pageHead } from "../ui.js";
import { disclose, moreList } from "./anparts.js";
import { explicitUrl, issueCoverage, safeColor } from "../model.js";
import { readRoadmapGroup, writeRoadmapGroup } from "../prefs.js";
import { issueBar, laneDot, sprintBanner, statusPill } from "./common.js";
import { sprintSeg } from "./overview.js";

/** Timeline | Pipeline switch for the Roadmap. Pipeline is `?tab=pipeline`. */
export function roadmapModeSeg(ctx, current) {
  return h(
    "div.rm-line",
    null,
    h("span.lbl", { id: "rm-view-lbl" }, tn("s.app.view")),
    h(
      "nav.seg",
      { "aria-labelledby": "rm-view-lbl" },
      h("a", { href: ctx.href("roadmap", null, { tab: null }), aria: { current: current === "timeline" ? "true" : null }, dataset: { fk: "rm-view-timeline" } }, tn("s.pipeline.timeline")),
      h("a", { href: ctx.href("roadmap", null, { tab: "pipeline" }), aria: { current: current === "pipeline" ? "true" : null }, dataset: { fk: "rm-view-pipeline" } }, tn("s.pipeline.pipeline")),
    ),
  );
}

/** A stage as a chip: a dot in the stage color and its label. */
export function stageChip(stages, id) {
  const info = stageInfo(stages, id);
  return h("span.stg", { style: { "--c": safeColor(info.color) }, dataset: { stage: id } }, h("i", { "aria-hidden": "true" }), info.label);
}

function groupKey(mode, item) {
  if (mode === "agent") return item.agent || "";
  if (mode === "lane") return item.lane || "";
  return "";
}

function groupTitle(ctx, mode, id) {
  if (!id) return mode === "agent" ? tn("s.pipeline.noAgent") : mode === "lane" ? tn("s.flow.noLane") : tn("s.pipeline.allItems");
  return mode === "agent" ? ctx.person(id)?.name || id : ctx.lane(id)?.name || id;
}

function prRow(ctx, stages, link, stageFor) {
  const number = Number.isInteger(link.number) ? `#${link.number}` : "PR";
  const url = explicitUrl(link.url);
  const title = typeof link.title === "string" ? link.title : "";
  const stage = stageFor(link);
  return h(
    "li.pl-pr",
    { dataset: { stage } },
    url ? h("a.pl-n", { href: url, target: "_blank", rel: "noopener noreferrer" }, number) : h("span.pl-n", null, number),
    h("span.pl-t", null, title),
    stageChip(stages, stage),
  );
}

export function pipelineView(ctx) {
  const stages = resolveStages(ctx.state);
  // Stage selections belong to one project: a custom stage id means nothing on another board.
  const byProject = ctx.ui.rmStages || (ctx.ui.rmStages = new Map());
  const projectKey = ctx.state?.project?.id || "";
  if (!byProject.has(projectKey)) byProject.set(projectKey, new Set());
  const selected = byProject.get(projectKey);
  const mode = readRoadmapGroup();

  // Every PR in view, for the funnel: lane links plus links on this sprint's items.
  const laneLinks = ctx.state.lanes.flatMap((lane) => prLinks(lane));
  const itemLinks = ctx.sprintItems.flatMap((item) => prLinks(item));
  // Item links first: where a lane and an item list the same PR, the funnel counts the copy the item shows.
  const everything = [...itemLinks, ...laneLinks];
  // One stage per pull request, the same Analytics shows: the merged record across links and repository activity.
  const records = new Map(collectPrRecords(ctx.state).map((r) => [r.key, r]));
  const stageFor = (link) => {
    const record = records.get(prKey(link, "x"));
    return stageOf(record || link, stages);
  };
  const funnel = funnelOf(everything.map((link, i) => records.get(prKey(link, i)) || link), stages);
  const inSelection = (links) => (selected.size ? links.filter((link) => selected.has(stageFor(link))) : links);
  // A stage that no longer exists on this board cannot be un-selected from a chip; drop it.
  const known = new Set(funnel.rows.map((row) => row.id));
  for (const id of [...selected]) if (!known.has(id)) selected.delete(id);

  const toggle = (id) => {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    ctx.setPendingFocus(`pl-stage-${id || "none"}`);
    ctx.redraw();
  };

  const bar = h(
    "div.fn",
    { "aria-hidden": "true" },
    funnel.rows.map((row) => (row.count ? h("i", { style: { flex: String(row.count), background: safeColor(row.color) }, title: `${row.label}: ${row.count}` }) : null)),
  );
  const chips = h(
    "div.rm-chips.pl-chips",
    { role: "group", "aria-label": tn("s.pipeline.filterByStage") },
    h(
      "button.rm-chip",
      { type: "button", "aria-pressed": selected.size === 0 ? "true" : "false", dataset: { fk: "pl-stage-all" }, onclick: () => { selected.clear(); ctx.redraw(); } },
      tn("s.register.all"),
    ),
    funnel.rows.map((row) =>
      h(
        "button.rm-chip",
        { type: "button", "aria-pressed": selected.has(row.id) ? "true" : "false", dataset: { fk: `pl-stage-${row.id || "none"}`, stage: row.id }, onclick: () => toggle(row.id) },
        h("i.stg-dot", { style: { background: safeColor(row.color) }, "aria-hidden": "true" }),
        row.label,
        h("span.pl-c", null, String(row.count)),
      ),
    ),
  );

  // Group -> item -> PRs.
  const buckets = new Map();
  for (const item of ctx.sprintItems) {
    const key = mode === "none" ? "" : groupKey(mode, item);
    if (!buckets.has(key)) buckets.set(key, { id: key, items: [], links: [] });
    buckets.get(key).items.push(item);
  }
  // A lane PR that an item also lists shows once, under the item (the funnel counts that copy).
  const onItems = new Set(itemLinks.map((link, i) => prKey(link, `i${i}`)).filter((key) => !key.startsWith("x")));
  const lanelessOnly = (links) => links.filter((link, i) => {
    const key = prKey(link, `l${i}`);
    return key.startsWith("x") || !onItems.has(key);
  });
  if (mode === "lane") {
    for (const lane of ctx.state.lanes) {
      const links = lanelessOnly(prLinks(lane));
      if (!links.length) continue;
      if (!buckets.has(lane.id)) buckets.set(lane.id, { id: lane.id, items: [], links: [] });
      buckets.get(lane.id).links = links;
    }
  } else {
    // Lane-owned PRs stay visible when grouping by agent or not at all: they sit in the unassigned group.
    const direct = lanelessOnly(laneLinks);
    if (direct.length) {
      if (!buckets.has("")) buckets.set("", { id: "", items: [], links: [] });
      buckets.get("").links = direct;
    }
  }
  const rank = new Map();
  (mode === "lane" ? ctx.state.lanes : ctx.state.people || []).forEach((entry, i) => rank.set(entry.id, i));
  const groups = [...buckets.values()].sort((a, b) => {
    if (!a.id) return 1;
    if (!b.id) return -1;
    return (rank.has(a.id) ? rank.get(a.id) : 1000) - (rank.has(b.id) ? rank.get(b.id) : 1000);
  });

  const sections = [];
  for (const group of groups) {
    const rows = [];
    const direct = inSelection(group.links);
    const quiet = [];
    for (const item of group.items.slice().sort((a, b) => a.id.localeCompare(b.id))) {
      const all = prLinks(item);
      const prs = inSelection(all);
      // An item with issues but no pull request links still shows its issue coverage, unless a stage filter is on.
      const issuesOnly = !all.length && !selected.size && issueCoverage(item).total > 0;
      if (!all.length && !issuesOnly) {
        quiet.push(item);
        continue;
      }
      if (!prs.length && !issuesOnly) continue;
      rows.push(
        h(
          "li.pl-it",
          { dataset: { item: item.id } },
          h(
            "div.pl-ih",
            null,
            h("a.iid", { href: ctx.itemHref(item) }, item.id),
            h("a.pl-it-t", { href: ctx.itemHref(item) }, item.title),
            statusPill(item.status),
            h("span.pl-cnt", null, tc("count.prShort", prs.length)),
            issueBar(item, item.id, { compact: true }),
          ),
          prs.length ? h("ul.pl-prs", null, prs.map((link) => prRow(ctx, stages, link, stageFor))) : null,
        ),
      );
    }
    if (!rows.length && !direct.length && (selected.size || !quiet.length)) continue;
    sections.push(
      h(
        "section.pl-g",
        { dataset: { group: group.id } },
        h("h2.rm-g", null, mode === "lane" && group.id ? laneDot(ctx.lane(group.id)) : null, groupTitle(ctx, mode, group.id)),
        direct.length ? h("ul.pl-prs.pl-direct", null, direct.map((link) => prRow(ctx, stages, link, stageFor))) : null,
        rows.length ? h("ul.pl-its", null, rows) : null,
        quiet.length && !selected.size
          ? disclose(`quiet-${group.id}`, tn("pl.quiet", { list: tc("count.item", quiet.length) }), ctx.ui.plOpen || (ctx.ui.plOpen = new Set()), moreList(quiet, (item) => h("li", null, h("a", { href: ctx.itemHref(item) }, item.title), h("span.k", null, item.id))))
          : null,
      ),
    );
  }

  const empty = !everything.length && !ctx.sprintItems.some((item) => issueCoverage(item).total > 0);
  return h(
    "section.view",
    { "aria-labelledby": "h-rm" },
    pageHead({ id: "h-rm", title: tn("nav.roadmap"), sub: `${tc("count.pr", funnel.total)} · ${tn("fx.pl.lead")}`, actions: [sprintSeg(ctx, "roadmap")] }),
    sprintBanner(ctx),
    h(
      "div.rm-tools",
      null,
      roadmapModeSeg(ctx, "pipeline"),
      h(
        "div.rm-line",
        null,
        h("span.lbl", { id: "pl-group-lbl" }, tn("s.inbox.group")),
        h(
          "div.seg",
          { role: "group", "aria-labelledby": "pl-group-lbl" },
          [["lane", tn("s.analytics.lane")], ["agent", tn("s.inbox.agent")], ["none", tn("s.inbox.none")]].map(([id, label]) =>
            h("button", { type: "button", "aria-pressed": mode === id ? "true" : "false", dataset: { fk: `pl-group-${id}` }, onclick: () => { writeRoadmapGroup(id); ctx.redraw(); } }, label),
          ),
        ),
      ),
    ),
    h(
      "div.scroll",
      null,
      h(
        "div.pl",
        null,
        empty
          ? h(
              "div.empty",
              null,
              h("b", null, tn("s.pipeline.noPullRequestsLinkedYet")),
              tn("s.pipeline.putLinksWithTypePr"),
              h("pre.an-ex", null, `{ "type": "pr", "number": 131, "title": "Add the importer", "state": "open", "stage": "review" }`),
            )
          : h(
              "div",
              null,
              h("div.pl-sum", { id: "pl-funnel" }, bar, chips),
              sections.length ? sections : h("p.rm-note", null, tn("s.pipeline.nothingInThisFilter")),
            ),
      ),
    ),
  );
}
