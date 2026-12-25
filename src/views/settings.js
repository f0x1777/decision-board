import { h } from "../h.js";
import { getLocale, t as tn } from "../i18n.js";
import { fmtDay, fmtDayLong, parseDay, sprintRange } from "../model.js";
import { mermaidChoice, readPings, setMermaidChoice, setSoundEnabled, soundEnabled } from "../prefs.js";
import { mermaidDefaultOn, mermaidHostAllowsNetwork, refreshMermaid } from "../mermaid.js";
import { armSound, playSound } from "../sound.js";
import { replayTour } from "../tour.js";
import { confirmInPlace, shortDay, sprintBanner } from "./common.js";
import { nextSprintDraft, pendingRequests, slugId, sprintErrors, sprintRole } from "../sprints.js";
import { sprintSwitch } from "./sprintswitch.js";
import { pageHead } from "../ui.js";

const LENGTHS = [1, 2, 3, 4, 5, 6, 7, 8, "month"];

export function settingsView(ctx) {
  const s = ctx.sprint;
  const ro = ctx.readOnly;
  const draft = (ctx.ui.sprintDrafts[s.id] ||= structuredClone(s));
  draft.keyDate ||= { date: "", label: "" };

  const endsNote = h("small", null, rangeText(draft));
  const msg = h("span.msg", { role: "status" }, ro ? tn("set.ro") : "");
  const update = (fn) => (e) => {
    fn(e.target);
    endsNote.textContent = rangeText(draft);
    msg.textContent = tn("set.unsaved");
    msg.className = "msg";
  };
  const id = (k) => `sp-${k}`;

  const form = h(
    "form.sbox",
    {
      "aria-label": tn("set.formAria", { name: s.name }),
      onsubmit: (e) => {
        e.preventDefault();
        const errors = sprintErrors(draft);
        if (errors.length) {
          msg.textContent = errors.join(" ");
          msg.className = "msg err";
          return;
        }
        const clean = { ...draft, name: draft.name.trim() };
        if (!clean.keyDate?.date) delete clean.keyDate;
        ctx.act(() => ctx.store.saveSprint(clean), tn("set.saved")).then(() => delete ctx.ui.sprintDrafts[s.id]);
      },
    },
    row(h("label", { for: id("name") }, tn("set.field.name"), h("small", null, tn("set.nameHint"))),
      h("input.sel", { id: id("name"), type: "text", maxlength: 60, value: draft.name, disabled: ro, required: true, oninput: update((t) => (draft.name = t.value)) })),
    row(h("label", { for: id("len") }, tn("set.field.length"), h("small", null, tn("set.lenHint"))),
      h("select.sel", { id: id("len"), disabled: ro, onchange: update((t) => (draft.length = t.value === "month" ? "month" : Number(t.value))) },
        LENGTHS.map((l) => h("option", { value: String(l), selected: String(draft.length) === String(l) }, lengthText(l))))),
    row(h("label", { for: id("start") }, tn("set.field.start"), endsNote),
      h("input.sel.mono", { id: id("start"), type: "date", value: draft.start, disabled: ro, required: true, oninput: update((t) => (draft.start = t.value)) })),
    row(h("label", { for: id("key") }, tn("set.keyDate"), h("small", null, tn("set.keyHint"))),
      h("input.sel.mono", { id: id("key"), type: "date", value: draft.keyDate.date || "", disabled: ro, oninput: update((t) => (draft.keyDate.date = t.value)) })),
    row(h("label", { for: id("keyl") }, tn("set.keyLabel"), h("small", null, tn("set.keyLabelHint"))),
      h("input.sel", { id: id("keyl"), type: "text", maxlength: 60, value: draft.keyDate.label || "", disabled: ro, oninput: update((t) => (draft.keyDate.label = t.value)) })),
    row(h("label", { for: id("auto") }, tn("set.auto"), h("small", null, tn("set.autoHint"))),
      h("input.toggle", { id: id("auto"), type: "checkbox", role: "switch", checked: Boolean(draft.autoNext), disabled: ro, onchange: update((t) => (draft.autoNext = t.checked)) })),
    h("div.sform-f", null, msg, ro ? null : h("button.btn.sig", { type: "submit" }, tn("set.save"))),
  );

  const sprints = [...ctx.state.sprints].sort((a, b) => b.start.localeCompare(a.start));
  const history = h(
    "div.sbox",
    { role: "list", "aria-label": tn("set.historyAria") },
    sprints.map((sp) => {
      const r = sprintRange(sp);
      const isCur = sp.id === ctx.state.currentSprint;
      const role = sprintRole(sp, ctx.state);
      return h(
        "a.hrow",
        { role: "listitem", href: ctx.href("settings", null, { sprint: isCur ? null : sp.id }), aria: { current: sp.id === s.id ? "true" : null } },
        h(isCur ? "b" : "span", null, sp.name),
        h("span.sub.mono", null, `${shortDay(r.start)} – ${shortDay(r.end)}`),
        h(isCur ? "span.pill.sig" : "span.pill", { dataset: { sprintRole: role } }, tn(`set.pill.${role}`)),
      );
    }),
  );

  return h(
    "section.view",
    { "aria-labelledby": "h-set" },
    pageHead({ title: tn("nav.settings"), sub: tn("set.sub"), actions: [sprintSwitch(ctx, "settings")] }),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.set",
        null,
        // Two columns on a wide screen: the sprint, then everything around it.
        h("div.set-col", null,
        h("h2", { id: "h-set" }, s.name),
        h("p", null, tn("set.lead")),
        form,
        h("h3", null, tn("set.history")),
        history,
        h("h3", { id: "next-sprint-h" }, tn("set.next.title")),
        nextSprintBox(ctx),
        ),
        h("div.set-col", null,
        h("h3", { id: "projects-h" }, tn("set.projects.title")),
        projectsBox(ctx),
        requestList(ctx),
        h("h3", null, tn("set.local")),
        h(
          "div.sbox",
          { "data-tour": "settings" },
          row(
            h("div.lbl", null, tn("set.tour"), h("small", null, tn("set.tourHint"))),
            h("button.btn", { type: "button", onclick: () => replayTour() }, tn("set.tourReplay")),
          ),
          pingRows(ctx),
          row(
            h("label", { for: "sound-on" }, tn("set.sound"), h("small", null, tn("set.soundHint"))),
            h("input.toggle", {
              id: "sound-on",
              type: "checkbox",
              role: "switch",
              checked: soundEnabled(),
              onchange: (e) => {
                const on = e.target.checked;
                setSoundEnabled(on);
                if (on) {
                  armSound();
                  playSound("landed");
                }
              },
            }),
          ),
          row(
            h("label", { for: "mermaid-on" }, tn("set.mermaid"), h("small", null, mermaidHostAllowsNetwork()
              ? tn("set.mermaidHint")
              : tn("set.mermaidOff"))),
            h("input.toggle", {
              id: "mermaid-on",
              type: "checkbox",
              role: "switch",
              checked: mermaidChoice() === "on" || (mermaidChoice() == null && mermaidDefaultOn()),
              disabled: !mermaidHostAllowsNetwork(),
              onchange: (e) => {
                setMermaidChoice(e.target.checked);
                refreshMermaid();
              },
            }),
          ),
          row(
            h("div.lbl", null, tn("set.clear"), h("small", null, tn("set.clearHint"))),
            h("button.btn", { type: "button", onclick: (e) => confirmInPlace(e.currentTarget, { prompt: tn("set.clearAsk"), commit: () => ctx.act(() => ctx.store.reset(), tn("set.cleared")) }) }, tn("set.clearBtn")),
          ),
        ),
        ),
      ),
    ),
  );
}

const projectIds = (ctx) => (ctx.projects || []).map((p) => p.id).filter(Boolean);

function sendRequest(ctx, input, done) {
  // The draft is cleared only when the request was recorded; a refusal keeps what the viewer typed.
  ctx.act(async () => {
    await ctx.store.request(input, projectIds(ctx));
    done();
    ctx.redraw();
  }, tn("set.req.saved"));
}

/** A planned sprint after the current one, or a form that requests the next one. */
function nextSprintBox(ctx) {
  const planned = [...ctx.state.sprints]
    .filter((sp) => sprintRole(sp, ctx.state) === "planned")
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  if (planned) {
    const r = sprintRange(planned);
    return h(
      "div.sbox",
      { dataset: { nextSprint: "planned" } },
      row(
        h("div.lbl", null, tn("set.next.planned", { name: planned.name, range: `${shortDay(r.start)} – ${shortDay(r.end)}` })),
        h("a.btn", { href: ctx.href("settings", null, { sprint: planned.id }) }, tn("set.next.open")),
      ),
    );
  }
  const draft = (ctx.ui.nextSprintDraft ||= { ...nextSprintDraft(ctx.state, getLocale()), text: "" });
  const msg = h("span.msg", { role: "status" });
  const id = (k) => `ns-${k}`;
  return [h("p.set-lead", null, tn("set.next.lead")), h(
    "form.sbox",
    {
      "aria-labelledby": "next-sprint-h",
      dataset: { nextSprint: "request" },
      onsubmit: (e) => {
        e.preventDefault();
        const { text, ...sprint } = draft;
        sendRequest(ctx, { type: "sprint", sprint, text }, () => delete ctx.ui.nextSprintDraft);
      },
    },
    row(h("label", { for: id("name") }, tn("set.field.name")),
      h("input.sel", { id: id("name"), type: "text", maxlength: 60, required: true, value: draft.name, oninput: (e) => (draft.name = e.target.value) })),
    row(h("label", { for: id("id") }, tn("set.field.id"), h("small", null, tn("set.field.idHint"))),
      h("input.sel", { id: id("id"), type: "text", maxlength: 64, required: true, pattern: "[A-Za-z0-9._\\-]{1,64}", value: draft.id, oninput: (e) => (draft.id = e.target.value) })),
    row(h("label", { for: id("start") }, tn("set.field.start")),
      h("input.sel.mono", { id: id("start"), type: "date", required: true, value: draft.start, oninput: (e) => (draft.start = e.target.value) })),
    row(h("label", { for: id("len") }, tn("set.field.length")),
      h("select.sel", { id: id("len"), onchange: (e) => (draft.length = e.target.value === "month" ? "month" : Number(e.target.value)) },
        LENGTHS.map((l) => h("option", { value: String(l), selected: String(draft.length) === String(l) }, lengthText(l))))),
    row(h("label", { for: id("note") }, tn("set.field.note"), h("small", null, tn("set.field.noteHint"))),
      h("input.sel", { id: id("note"), type: "text", maxlength: 300, value: draft.text, oninput: (e) => (draft.text = e.target.value) })),
    h("div.sform-f", null, msg, h("button.btn.sig", { type: "submit", dataset: { fk: "request-sprint" } }, tn("set.next.request"))),
  )];
}

/** The projects on this page, how a new one gets here, and a request form. */
function projectsBox(ctx) {
  const list = (ctx.projects || []).length ? ctx.projects : [{ id: ctx.state.project.id, name: ctx.state.project.name }];
  const draft = (ctx.ui.projectDraft ||= { name: "", id: "", idTouched: false, text: "" });
  const idInput = h("input.sel", {
    id: "np-id",
    type: "text",
    maxlength: 64,
    required: true,
    pattern: "[A-Za-z0-9._\\-]{1,64}",
    value: draft.id,
    oninput: (e) => {
      draft.id = e.target.value;
      draft.idTouched = true;
    },
  });
  return [h("p.set-lead", null, tn("set.projects.lead"), " ", tn(ctx.store.canFetch?.() ? "set.projects.fetch" : "set.projects.inline")), h(
    "div.sbox",
    { dataset: { projects: "" } },
    h(
      "ul.proj-list",
      { "aria-labelledby": "projects-h" },
      list.map((p) =>
        h(
          "li.srow",
          null,
          h("span", null, h("b", null, p.name || p.id), " ", h("span.sub.mono", null, p.id)),
          p.id === ctx.state.project.id ? h("span.pill.sig", null, tn("set.projects.this")) : h("a.textbtn", { href: ctx.projectEntryHref ? ctx.projectEntryHref(p.id) : ctx.projectHref(p.id, "overview", null, { sprint: null, lane: null, tab: null, agent: null, rigor: null }) }, tn("set.projects.open")),
        ),
      ),
    ),
    h(
      "form",
      {
        "aria-label": tn("set.projects.addTitle"),
        dataset: { addProject: "" },
        onsubmit: (e) => {
          e.preventDefault();
          sendRequest(ctx, { type: "project", project: { id: draft.id, name: draft.name }, text: draft.text }, () => delete ctx.ui.projectDraft);
        },
      },
      h("div.srow.srow-h", null, h("b", null, tn("set.projects.addTitle"))),
      row(h("label", { for: "np-name" }, tn("set.field.name")),
        h("input.sel", {
          id: "np-name",
          type: "text",
          maxlength: 60,
          required: true,
          value: draft.name,
          dataset: { fk: "add-project" },
          oninput: (e) => {
            draft.name = e.target.value;
            if (!draft.idTouched) idInput.value = draft.id = slugId(draft.name);
          },
        })),
      row(h("label", { for: "np-id" }, tn("set.field.id")), idInput),
      row(h("label", { for: "np-note" }, tn("set.field.note")),
        h("input.sel", { id: "np-note", type: "text", maxlength: 300, value: draft.text, oninput: (e) => (draft.text = e.target.value) })),
      h("div.sform-f", null, h("span.msg", { role: "status" }), h("button.btn.sig", { type: "submit" }, tn("set.projects.add"))),
    ),
  )];
}

/** Requests this browser sent, with whether the data carries them yet. */
function requestList(ctx) {
  const list = pendingRequests(ctx.state, projectIds(ctx));
  if (!list.length) return null;
  return [
    h("h3", null, tn("set.req.title")),
    h(
      "div.sbox",
      { role: "list", dataset: { requests: "" } },
      list.map((r) => {
        const name = r.type === "sprint" ? r.sprint?.name || r.sprint?.id : r.project?.name || r.project?.id;
        const label = tn(r.type === "sprint" ? "set.req.sprint" : "set.req.project", { name });
        return h(
          "div.srow",
          { role: "listitem", dataset: { request: r.id } },
          h("span", null, h("b", null, label), r.text ? h("small", null, r.text) : null),
          r.done
            ? h("span.pill.sig", null, tn("set.req.added"))
            : h(
                "span",
                null,
                h("span.pill", null, tn("set.req.waiting")),
                " ",
                h("button.textbtn", { type: "button", onclick: () => ctx.act(() => ctx.store.revoke(r.id, null, `${tn("set.req.undone")} ${name}`), tn("set.req.undo")) }, tn("set.req.undo")),
              ),
        );
      }),
    ),
  ];
}

function pingRows(ctx) {
  const pings = readPings();
  const canPing = ctx.store.canFetch?.() === true;
  return [
    row(
      h("label", { for: "ping-on" }, tn("set.pings"), h("small", null, canPing ? tn("set.pingsHint") : tn("set.pingsInline"))),
      h("input.toggle", {
        id: "ping-on",
        type: "checkbox",
        role: "switch",
        checked: canPing && pings.on,
        disabled: !canPing,
        onchange: (e) => ctx.onPings(e.target.checked, Number(document.getElementById("ping-seconds")?.value || pings.seconds)),
      }),
    ),
    row(
      h("label", { for: "ping-seconds" }, tn("set.every"), h("small", null, tn("set.everyHint"))),
      h("input.sel.mono", {
        id: "ping-seconds",
        type: "number",
        min: "15",
        max: "300",
        step: "15",
        value: String(pings.seconds),
        disabled: !canPing,
        onchange: (e) => ctx.onPings(readPings().on, Number(e.target.value)),
      }),
    ),
  ];
}

function row(label, control) {
  return h("div.srow", null, label, control);
}

function rangeText(d) {
  // The fields the range is computed from; validateSprint's messages are in the board's language.
  const lengthOk = d.length === "month" || (Number.isInteger(d.length) && d.length >= 1 && d.length <= 8);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.start || "") || !lengthOk) return tn("set.range.pick");
  const r = sprintRange(d);
  return tn("set.range", { start: longDay(r.start), end: shortDay(r.end), n: r.days });
}

/** "Dec 1, 2026" / "1 dic 2026", calendar day in UTC. */
function longDay(d) {
  if (getLocale() === "en") return fmtDayLong(d);
  try {
    return new Intl.DateTimeFormat(getLocale(), { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(d).replace(/\./g, "");
  } catch {
    return fmtDayLong(d);
  }
}

function lengthText(len) {
  if (len === "month") return tn("set.len.month");
  return tn(Number(len) === 1 ? "set.len.week" : "set.len.weeks", { n: len });
}
