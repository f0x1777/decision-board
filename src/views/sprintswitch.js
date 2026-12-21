// The sprint switcher: the header control on sprint-scoped views and the
// previous/next steps on the sidebar sprint card. The choice lives in the
// address (?sprint=), so every view follows it and agents keep currentSprint.

import { h, icon } from "../h.js";
import { t } from "../i18n.js";
import { defaultSprintId, sprintChoices, sprintOptions, sprintParamFor, sprintRole } from "../sprints.js";

function sprintParam(ctx, sprint) {
  return sprintParamFor(ctx.state, sprint.id);
}

/**
 * The month selector in the sidebar card, so it is on every view. It lists every sprint in date order,
 * marks the default one (the sprint that contains today), and offers one click back to it.
 * The choice rides in the address (?sprint=) and app.js remembers it per board.
 */
export function sprintPicker(ctx) {
  const options = sprintOptions(ctx.state);
  if (options.length < 2) return null;
  const view = ctx.route.view === "needs" ? "overview" : ctx.route.view;
  const def = defaultSprintId(ctx.state);
  return h(
    "div.sprintpick",
    { dataset: { sprintPicker: "" } },
    h(
      "select",
      {
        "aria-label": t("sprint.pick"),
        title: t("sprint.pick"),
        dataset: { sprintPick: "" },
        onchange: (e) => ctx.go(ctx.href(view, null, { sprint: sprintParamFor(ctx.state, e.target.value) })),
      },
      options.map((o) => h("option", { value: o.id, selected: o.id === ctx.sprint?.id }, o.id === def ? `${o.name} · ${t("sprint.pick.now")}` : o.name)),
    ),
    ctx.sprint?.id !== def ? h("a.sp-back", { href: ctx.href(view, null, { sprint: null }), dataset: { sprintBack: "" } }, t("sprint.backToCurrent")) : null,
  );
}

/** `nav.seg` of links: the previous, current and next sprint, the one in view, and "All" when more exist. */
export function sprintSwitch(ctx, view) {
  const { shown, hidden } = sprintChoices(ctx.state, ctx.sprint?.id);
  const links = shown.map(({ sprint, role }) =>
    h(
      "a",
      {
        href: ctx.href(view, null, { sprint: sprintParam(ctx, sprint) }),
        title: t(`sprint.role.${role}`),
        dataset: { sprintRole: role },
        aria: { current: sprint.id === ctx.sprint?.id ? "true" : null },
      },
      sprint.name,
      role === "planned" ? h("small.seg-tag", null, t("sprint.tag.planned")) : null,
    ),
  );
  if (hidden > 0) {
    links.push(h("a", { href: ctx.href("settings", null, { sprint: null, tab: null }), title: t("sprint.allHint"), dataset: { sprintAll: "" } }, t("sprint.all", { n: hidden })));
  }
  return h("nav.seg", { "aria-label": t("ui.sprint"), dataset: { sprintSwitch: view } }, links);
}

/** Previous and next sprint links for the sidebar card, in date order. A missing end is a disabled step, so the pair never shifts. */
export function sprintSteps(ctx) {
  const list = [...ctx.state.sprints].sort((a, b) => String(a.start).localeCompare(String(b.start)) || String(a.id).localeCompare(String(b.id)));
  const i = list.findIndex((s) => s.id === ctx.sprint?.id);
  const view = ctx.route.view === "needs" ? "overview" : ctx.route.view;
  const step = (sprint, dir) =>
    sprint
      ? h(
          "a.sp-step",
          {
            href: ctx.href(view, null, { sprint: sprintParam(ctx, sprint) }),
            "aria-label": t(dir === "prev" ? "sprint.prev" : "sprint.next", { name: sprint.name }),
            title: `${sprint.name} · ${t(`sprint.role.${sprintRole(sprint, ctx.state)}`)}`,
            dataset: { sprintStep: dir },
          },
          icon(dir === "prev" ? "back" : "next"),
        )
      : h("span.sp-step", { "aria-hidden": "true", dataset: { sprintStep: `${dir}-none` } }, icon(dir === "prev" ? "back" : "next"));
  return [step(list[i - 1], "prev"), step(list[i + 1], "next")];
}
