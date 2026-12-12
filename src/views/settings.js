import { h } from "../h.js";
import { getLocale, t as tn } from "../i18n.js";
import { fmtDay, fmtDayLong, lengthLabel, parseDay, sprintPhase, sprintRange, validateSprint } from "../model.js";
import { mermaidChoice, readPings, setMermaidChoice, setSoundEnabled, soundEnabled } from "../prefs.js";
import { mermaidDefaultOn, mermaidHostAllowsNetwork, refreshMermaid } from "../mermaid.js";
import { armSound, playSound } from "../sound.js";
import { replayTour } from "../tour.js";
import { confirmInPlace, sprintBanner } from "./common.js";
import { nextSprintDraft, pendingRequests, slugId, sprintRole } from "../sprints.js";
import { sprintSwitch } from "./sprintswitch.js";

const LENGTHS = [1, 2, 3, 4, 5, 6, 7, 8, "month"];

export function settingsView(ctx) {
  const s = ctx.sprint;
  const ro = ctx.readOnly;
  const draft = (ctx.ui.sprintDrafts[s.id] ||= structuredClone(s));
  draft.keyDate ||= { date: "", label: "" };

  const endsNote = h("small", null, rangeText(draft));
  const msg = h("span.msg", { role: "status" }, ro ? "Past sprints are read-only." : "");
  const update = (fn) => (e) => {
    fn(e.target);
    endsNote.textContent = rangeText(draft);
    msg.textContent = "Unsaved changes";
    msg.className = "msg";
  };
  const id = (k) => `sp-${k}`;

  const form = h(
    "form.sbox",
    {
      "aria-label": `Settings for ${s.name}`,
      onsubmit: (e) => {
        e.preventDefault();
        const errors = validateSprint(draft);
        if (errors.length) {
          msg.textContent = errors.join(" ");
          msg.className = "msg err";
          return;
        }
        const clean = { ...draft, name: draft.name.trim() };
        if (!clean.keyDate?.date) delete clean.keyDate;
        ctx.act(() => ctx.store.saveSprint(clean), "Sprint saved").then(() => delete ctx.ui.sprintDrafts[s.id]);
      },
    },
    row(h("label", { for: id("name") }, "Name", h("small", null, "Shown in the sidebar and the history")),
      h("input.sel", { id: id("name"), type: "text", maxlength: 60, value: draft.name, disabled: ro, required: true, oninput: update((t) => (draft.name = t.value)) })),
    row(h("label", { for: id("len") }, "Length", h("small", null, "Lays out the weeks, calendar and roadmap")),
      h("select.sel", { id: id("len"), disabled: ro, onchange: update((t) => (draft.length = t.value === "month" ? "month" : Number(t.value))) },
        LENGTHS.map((l) => h("option", { value: String(l), selected: String(draft.length) === String(l) }, lengthLabel(l))))),
    row(h("label", { for: id("start") }, "Starts", endsNote),
      h("input.sel.mono", { id: id("start"), type: "date", value: draft.start, disabled: ro, required: true, oninput: update((t) => (draft.start = t.value)) })),
    row(h("label", { for: id("key") }, "Key date", h("small", null, "Counted down in the overview")),
      h("input.sel.mono", { id: id("key"), type: "date", value: draft.keyDate.date || "", disabled: ro, oninput: update((t) => (draft.keyDate.date = t.value)) })),
    row(h("label", { for: id("keyl") }, "Key date label", h("small", null, "What happens on the key date")),
      h("input.sel", { id: id("keyl"), type: "text", maxlength: 60, value: draft.keyDate.label || "", disabled: ro, oninput: update((t) => (draft.keyDate.label = t.value)) })),
    row(h("label", { for: id("auto") }, "Auto-create the next sprint", h("small", null, "Carries open items forward when this one ends")),
      h("input.toggle", { id: id("auto"), type: "checkbox", role: "switch", checked: Boolean(draft.autoNext), disabled: ro, onchange: update((t) => (draft.autoNext = t.checked)) })),
    h("div.sform-f", null, msg, ro ? null : h("button.btn.sig", { type: "submit" }, "Save sprint")),
  );

  const sprints = [...ctx.state.sprints].sort((a, b) => b.start.localeCompare(a.start));
  const history = h(
    "div.sbox",
    { role: "list", "aria-label": "Sprint history" },
    sprints.map((sp) => {
      const r = sprintRange(sp);
      const isCur = sp.id === ctx.state.currentSprint;
      const phase = sprintPhase(sp, ctx.today);
      return h(
        "a.hrow",
        { role: "listitem", href: ctx.href("settings", null, { sprint: isCur ? null : sp.id }), aria: { current: sp.id === s.id ? "true" : null } },
        h(isCur ? "b" : "span", null, sp.name),
        h("span.sub.mono", null, `${fmtDay(r.start)} – ${fmtDay(r.end)}`),
        isCur ? h("span.pill.sig", null, "Current") : h("span.pill", null, phase === "upcoming" ? "Upcoming" : "Closed"),
      );
    }),
  );

  return h(
    "section.view",
    { "aria-labelledby": "h-set" },
    h("div.top", null, h("h1", null, tn("nav.settings")), h("span.sp"), sprintSwitch(ctx, "settings")),
    sprintBanner(ctx),
    h(
      "div.scroll",
      null,
      h(
        "div.set",
        null,
        h("h2", { id: "h-set" }, s.name),
        h("p", null, "Time-boxed windows for the board. Past sprints stay readable; agents write to the current one."),
        form,
        h("h3", null, "History"),
        history,
        h("h3", { id: "next-sprint-h" }, tn("set.next.title")),
        nextSprintBox(ctx),
        h("h3", { id: "projects-h" }, tn("set.projects.title")),
        projectsBox(ctx),
        requestList(ctx),
        h("h3", null, "Local data"),
        h(
          "div.sbox",
          { "data-tour": "settings" },
          row(
            h("div.lbl", null, "Guided tour", h("small", null, "A short walk through the board. You can skip it.")),
            h("button.btn", { type: "button", onclick: () => replayTour() }, "Replay the guided tour"),
          ),
          pingRows(ctx),
          row(
            h("label", { for: "sound-on" }, "Feedback sounds", h("small", null, "Quiet tones when you confirm, decline, or attach a file. Off until you turn them on.")),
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
            h("label", { for: "mermaid-on" }, "Render Mermaid diagrams (loads from CDN)", h("small", null, mermaidHostAllowsNetwork()
              ? "Off in the single-file board. GitHub Pages starts with this on. A visuals spec is still what to write."
              : "This host does not load scripts from the network. The source stays text.")),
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
            h("div.lbl", null, "Clear your local decisions", h("small", null, "Removes confirmations, answers and notes stored on this host. The board JSON is not touched.")),
            h("button.btn", { type: "button", onclick: (e) => confirmInPlace(e.currentTarget, { prompt: "Clear everything?", commit: () => ctx.act(() => ctx.store.reset(), "Local decisions cleared") }) }, "Clear"),
          ),
        ),
      ),
    ),
  );
}

const projectIds = (ctx) => (ctx.projects || []).map((p) => p.id).filter(Boolean);

function sendRequest(ctx, input, done) {
  ctx.act(() => ctx.store.request(input, projectIds(ctx)), tn("set.req.saved")).then(done);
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
        h("div.lbl", null, tn("set.next.planned", { name: planned.name, range: `${fmtDay(r.start)} – ${fmtDay(r.end)}` })),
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
        LENGTHS.map((l) => h("option", { value: String(l), selected: String(draft.length) === String(l) }, lengthLabel(l))))),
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
          p.id === ctx.state.project.id ? h("span.pill.sig", null, tn("set.projects.this")) : h("a.textbtn", { href: ctx.projectHref(p.id, "overview", null, { sprint: null, lane: null, tab: null, agent: null, rigor: null }) }, tn("set.projects.open")),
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
      h("label", { for: "ping-on" }, "Board pings", h("small", null, canPing ? "Every few seconds, look for a new item that blocks other work. This browser can show a notification. The board JSON is not written." : "This page has the board inline, so there is nothing to poll.")),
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
      h("label", { for: "ping-seconds" }, "Every", h("small", null, "Seconds between checks. 15 to 300.")),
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
  if (validateSprint({ ...d, name: d.name || "x" }).some((e) => /Start|Length/.test(e))) return "Pick a start date and length";
  const r = sprintRange(d);
  return `${fmtDayLong(r.start)} · ends ${fmtDay(r.end)} · ${r.days} days`;
}
