import { h, icon } from "../h.js";
import {
  STATUSES, confirmation, dueIn, fmtDay, fmtStamp, lastBy, linkCountLabel, linkStateSummary,
  parseDay, previewDataset, questionFor, safeUrl, turn,
} from "../model.js";
import { agoTime, avatar, confirmInPlace, dueLabel, face, kindIcon, laneDot, linkPill, sprintBanner, statusPill, topbar } from "./common.js";

const TABS = [
  ["open", "Open"],
  ["waiting", "Waiting on agent"],
  ["resolved", "Resolved"],
];
const TAB_OF_TURN = { you: "open", waiting: "waiting", resolved: "resolved" };

/** Href of the next still-open row, computed before the overlay changes. */
function nextOpenHref(ctx, currentItem) {
  const all = inboxGroups(ctx).flatMap((g) => g.items);
  const i = all.findIndex((x) => x.id === currentItem.id);
  const next = i >= 0 ? all[i + 1] : null;
  return next ? ctx.itemHref(next) : ctx.href("inbox", null, {});
}

function undoOf(ctx, itemId, label) {
  return () => {
    const eventId = ctx.store.lastCommitted();
    return eventId ? { eventId, itemId, label } : null;
  };
}

/** "Nothing…" is the low-risk answer and stays one click. */
function needsSecondConfirm(text) {
  const t = String(text || "").trim();
  if (!t || t === "—" || t === "-") return false;
  return !/^nothing\b/i.test(t);
}

const byDue = (a, b) => (a.due || "9999") .localeCompare(b.due || "9999") || a.id.localeCompare(b.id);

/** Groups for the current tab, in display order. Exported for j/k. */
export function inboxGroups(ctx) {
  const tab = currentTab(ctx);
  const items = ctx.visibleItems.filter((it) => TAB_OF_TURN[ctx.turn(it)] === tab).sort(byDue);
  if (tab === "open") {
    return [
      { key: "confirm", title: "Confirm", sub: "exact object", items: items.filter((i) => i.kind === "confirm") },
      { key: "decision", title: "Decide", sub: "agent asks", items: items.filter((i) => i.kind === "decision") },
      { key: "task", title: "Yours to do", sub: "", items: items.filter((i) => i.kind === "task") },
    ].filter((g) => g.items.length);
  }
  if (tab === "waiting") {
    const order = { blocked: 0, in_review: 1, in_progress: 2, todo: 3 };
    return [{ key: "waiting", title: "Waiting on agent", sub: "", items: items.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || byDue(a, b)) }].filter((g) => g.items.length);
  }
  return [{ key: "resolved", title: "Resolved", sub: "", items }].filter((g) => g.items.length);
}

export function currentTab(ctx) {
  if (ctx.route.tab && TABS.some(([k]) => k === ctx.route.tab)) return ctx.route.tab;
  const sel = ctx.route.id && ctx.item(ctx.route.id);
  if (sel) return TAB_OF_TURN[ctx.turn(sel)];
  return "open";
}

export function selectedItem(ctx) {
  const explicit = ctx.route.id && ctx.item(ctx.route.id);
  if (explicit) return explicit;
  const first = inboxGroups(ctx)[0]?.items[0];
  return first || null;
}

export function inboxView(ctx) {
  const tab = currentTab(ctx);
  const groups = inboxGroups(ctx);
  const sel = selectedItem(ctx);
  const counts = { open: 0, waiting: 0, resolved: 0 };
  for (const it of ctx.visibleItems) counts[TAB_OF_TURN[ctx.turn(it)]] += 1;

  const seg = h(
    "nav.seg",
    { "aria-label": "Inbox filter" },
    TABS.map(([k, label]) =>
      h("a", { href: ctx.href("inbox", null, { tab: k === "open" ? null : k }), aria: { current: k === tab ? "true" : null } }, label, h("span.sr-only", null, ` (${counts[k]})`)),
    ),
  );

  const lane = ctx.route.lane && ctx.lane(ctx.route.lane);
  const laneChip = lane
    ? h("span.chipf", null, laneDot(lane), lane.name, h("button", { type: "button", "aria-label": `Clear lane filter ${lane.name}`, onclick: () => ctx.go(ctx.href("inbox", null, { lane: null })) }, icon("close")))
    : null;

  const view = h(
    "section.view",
    { "aria-labelledby": "h-inbox" },
    h("div.top", null, h("h1", { id: "h-inbox" }, "Inbox"), h("span.crumb", null, `· ${counts.open} need${counts.open === 1 ? "s" : ""} you`), laneChip, h("span.sp"), seg),
    sprintBanner(ctx),
    h(
      `div.inbox${ctx.route.id ? ".has-detail" : ""}`,
      null,
      listPane(ctx, groups, sel, tab),
      h("div.read", { role: "region", "aria-label": "Selected item" }, sel ? readPane(ctx, sel) : h("div.read-in", null, h("div.empty", null, h("b", null, "Nothing selected"), "Pick an item from the list."))),
      sel ? h("aside.props", { "aria-label": "Properties" }, propsPane(ctx, sel)) : h("aside.props", { "aria-label": "Properties" }),
    ),
  );
  return view;
}

function listPane(ctx, groups, sel, tab) {
  if (!groups.length) {
    const msg = {
      open: ["Nothing needs you", "Agents are working. New asks show up here."],
      waiting: ["Nothing is waiting on an agent", "Everything open is in your hands."],
      resolved: ["Nothing resolved yet", "Confirmed, answered and done items land here."],
    }[tab];
    return h("div.list", null, h("div.empty", null, h("b", null, msg[0]), msg[1]));
  }
  return h(
    "nav.list",
    { "aria-label": "Inbox items" },
    groups.map((g) => [
      h("h2.grp", { id: `g-${g.key}` }, h("b", null, g.title), g.sub ? ` ${g.sub}` : "", ` · ${g.items.length}`),
      h("ul", { "aria-labelledby": `g-${g.key}` }, g.items.map((it) => h("li", null, listRow(ctx, it, sel)))),
    ]),
  );
}

function listRow(ctx, it, sel) {
  const t = ctx.turn(it);
  const owner = ctx.person(it.owner);
  const cs = it.kind === "confirm" ? confirmation(it, ctx.state) : null;
  const lc = linkCountLabel(it);
  return h(
    "a.item",
    {
      href: ctx.itemHref(it),
      aria: { current: sel && sel.id === it.id ? "true" : null },
      dataset: { id: it.id, fk: `item-${it.id}`, ...previewDataset(it) },
      onclick: () => ctx.setNavSource("list"),
    },
    kindIcon(it, t),
    h("span.t", null, it.title),
    h("span.w.mono", null, it.id),
    h("span.s", null, `${owner?.name || it.owner} · ${it.summary || ""}`),
    lc || cs?.state === "expired"
      ? h("span.lc", null, lc ? h("span", null, lc) : null, cs?.state === "expired" ? h("span.exp", null, "Confirmation expired") : null)
      : null,
  );
}

// ---------- reading pane ----------

function readPane(ctx, it) {
  const lane = ctx.lane(it.lane);
  const backHref = ctx.href("inbox", null, {});
  return h(
    "div.read-in",
    null,
    h("a.btn.ghost.back", { href: backHref, onclick: () => ctx.setNavSource("list") }, icon("back"), "Inbox"),
    h(
      "div.kicker",
      null,
      h("span.mono", null, it.id),
      h("span", { "aria-hidden": "true" }, "·"),
      lane ? h("span", { style: "display:inline-flex;align-items:center;gap:6px" }, laneDot(lane), lane.name) : null,
      it.week ? [h("span", { "aria-hidden": "true" }, "·"), h("span", null, `Week ${it.week}`)] : null,
      h("span", { "aria-hidden": "true" }, "·"),
      statusPill(it.status),
    ),
    h("h2", { id: "detail-title", tabindex: "-1" }, it.title),
    it.lede ? h("p.lede", null, it.lede) : null,
    actionCard(ctx, it),
    linkedWork(ctx, it),
    h("div.props-inline", null, propsPane(ctx, it)),
    thread(ctx, it),
  );
}

function actionCard(ctx, it) {
  if (it.kind === "confirm") return confirmCard(ctx, it);
  if (it.kind === "decision") return decisionCard(ctx, it);
  if (it.needs === "you" || it.status === "done") return taskCard(ctx, it);
  return null;
}

function objectLines(obj, changed = []) {
  const entries = Object.entries(obj || {});
  return entries.map(([k, v], i) =>
    h(
      "span",
      { style: "display:block" },
      h("span.k", null, `${k}: `),
      h(changed.includes(k) ? "span.chg" : "span", null, Array.isArray(v) ? (v.length ? v.map(String).join(", ") : "[]") : typeof v === "object" && v ? JSON.stringify(v) : String(v)),
    ),
  );
}

function confirmCard(ctx, it) {
  const cs = confirmation(it, ctx.state);
  if (cs.state === "none") {
    return h("div.slab", { dataset: { flash: "" } }, h("div.slab-h", null, h("div.say", null, h("b", null, "No package yet"), h("span", null, `${ctx.person(it.owner)?.name || "The agent"} is still preparing the exact object.`))));
  }
  const pkg = cs.pkg;
  const agent = ctx.person(pkg.requestedBy || it.owner);
  const me = ctx.person(ctx.state.project.operator);
  const notYet = lastBy(ctx.state.decisions, it.id);
  const ro = ctx.readOnly || it.status === "done";

  const pill = {
    pending: h("span.pill.sig", null, "Needs confirmation"),
    valid: h("span.pill.grn", null, "Confirmed"),
    expired: h("span.pill.red", null, "Expired"),
  }[cs.state];

  let copyBtn;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(pkg.object, null, 2));
      copyBtn.textContent = "Copied";
    } catch {
      copyBtn.textContent = "Copy failed";
    }
    setTimeout(() => (copyBtn.textContent = "Copy"), 1600);
  };
  copyBtn = h("button.copy", { type: "button", onclick: copy, "aria-label": "Copy the exact object as JSON" }, "Copy");

  let note = null;
  if (cs.state === "expired") {
    note = h(
      "div.slab-note",
      { role: "status" },
      h("b", null, "Confirmation expired — object changed. "),
      `You confirmed on ${fmtStamp(cs.c.at, ctx.tz)}. Changed since: `,
      h("span.mono", null, cs.changed.join(", ")),
      ". Review the highlighted lines and confirm again.",
    );
  } else if (cs.state === "valid") {
    note = h("div.slab-note.ok", { role: "status" }, h("b", null, "Confirmed as is. "), `${fmtStamp(cs.c.at, ctx.tz)} · valid while the object stays exactly like this.`);
  }

  let hint = "Valid only for this exact object";
  if (cs.state === "pending" && notYet?.decision === "not_yet") hint = `You said not yet on ${fmtStamp(notYet.at, ctx.tz)}`;
  if (cs.state === "valid") hint = it.status === "done" ? "Executed and recorded" : `${agent?.name || "The agent"} executes next`;

  const irreversible = needsSecondConfirm(pkg.irreversible);

  const commitConfirm = () => {
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.confirm(it.id, pkg.object);
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      `Confirmed ${it.id}`,
      null,
      undoOf(ctx, it.id, "confirmation"),
    );
  };

  const handleConfirm = (e) => {
    if (!irreversible) return commitConfirm();
    confirmInPlace(e.currentTarget, { prompt: "Confirm — can't be undone?", commit: commitConfirm });
  };

  const handleNotYet = () => {
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.decide(it.id, "not_yet", "");
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      `Not yet · ${it.id}`,
      null,
      undoOf(ctx, it.id, "not yet"),
    );
  };

  const buttons =
    cs.state === "valid"
      ? []
      : [
          h("button.btn", { type: "button", disabled: ro, onclick: handleNotYet }, "Not yet"),
          h(
            "button.btn.sig",
            { type: "button", disabled: ro, dataset: { fk: "confirm" }, onclick: handleConfirm },
            "Confirm as is",
          ),
        ];

  return h(
    "section.slab",
    { "aria-label": "Exact confirmation", dataset: { flash: "" } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(agent), face(me)),
      h("div.say", null, h("b", null, `${agent?.name || "An agent"} asks for your exact confirmation`), h("span", null, pkg.policy || "Protected operation")),
      pill,
    ),
    h(
      "dl",
      null,
      h("dt", null, "What happens"), h("dd", null, pkg.what || "—"),
      h("dt", null, "What changes"), h("dd", null, pkg.changes || "—"),
      irreversible
        ? h("div.irreversible-row", null, h("dt", null, "Can't be undone"), h("dd", null, pkg.irreversible))
        : [h("dt", null, "Can't be undone"), h("dd", null, pkg.irreversible || "—")],
      h("dt", null, "How to revert"), h("dd", null, pkg.undo || "—"),
    ),
    h("div.obj", { role: "group", "aria-label": "Exact object" }, copyBtn, objectLines(pkg.object, cs.changed)),
    note,
    h("div.slab-f", null, h(`span.hint${cs.state === "expired" ? ".exp" : ""}`, null, hint), ...buttons),
  );
}

function decisionCard(ctx, it) {
  const q = questionFor(it, ctx.state);
  if (!q) return null;
  const agent = ctx.person(q.askedBy || it.owner);
  const me = ctx.person(ctx.state.project.operator);
  const ro = ctx.readOnly || it.status === "done";
  const draft = (ctx.ui.answers[q.id] ||= { choice: q.answer?.choice || q.recommended || q.options?.[0]?.id, text: q.answer?.text || "" });

  const opts = h(
    "fieldset.opts",
    { disabled: ro },
    h("legend", null, q.prompt),
    (q.options || []).map((o) =>
      h(
        "label.opt",
        null,
        h("input", { type: "radio", name: `q-${q.id}`, value: o.id, checked: draft.choice === o.id, onchange: () => (draft.choice = o.id) }),
        h("span.oid", null, o.id),
        h("span.ol", null, o.label),
        o.id === q.recommended ? h("span.pill.sig", null, "Recommended") : h("span"),
        o.detail ? h("span.od", null, o.detail) : null,
      ),
    ),
  );
  const ta = h("textarea.ta", {
    "aria-label": "Anything the agent should know (optional)",
    placeholder: "Anything the agent should know (optional)",
    disabled: ro,
    value: draft.text,
    oninput: (e) => (draft.text = e.target.value),
  });

  const answered = q.answer;
  
  const handleAnswer = () => {
    const nextHref = nextOpenHref(ctx, it);
    const choice = draft.choice;
    return ctx.act(
      async () => {
        await ctx.store.answer(q.id, choice, draft.text);
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      `Answered ${it.id}`,
      null,
      undoOf(ctx, it.id, `answer ${choice}`),
    );
  };

  return h(
    "section.slab",
    { "aria-label": "Decision", dataset: { flash: "" } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(agent), face(me)),
      h("div.say", null, h("b", null, `${agent?.name || "An agent"} needs a decision`), h("span", null, q.recommended ? `Recommends ${q.recommended} · you can add context` : "Pick one option")),
      answered ? h("span.pill.grn", null, `Answered ${answered.choice}`) : h("span.pill.amb", null, "Needs a decision"),
    ),
    opts,
    ta,
    h(
      "div.slab-f",
      null,
      h("span.hint", null, answered ? `You answered ${answered.choice} on ${fmtStamp(answered.at, ctx.tz)}` : "The agent picks this up on its next check"),
      h(
        "button.btn.sig",
        { type: "button", disabled: ro, dataset: { fk: "confirm" }, onclick: handleAnswer },
        answered ? "Update answer" : "Send answer",
      ),
    ),
  );
}

function taskCard(ctx, it) {
  const me = ctx.person(ctx.state.project.operator);
  const d = dueIn(it, ctx.today);
  const done = it.status === "done";
  const ro = ctx.readOnly;
  
  const handleMarkDone = () => {
    const nextHref = nextOpenHref(ctx, it);
    return ctx.act(
      async () => {
        await ctx.store.setStatus(it.id, "done");
        ctx.setPendingFocus("detail");
        ctx.go(nextHref);
      },
      `Marked ${it.id} done`,
      null,
      undoOf(ctx, it.id, "marked done"),
    );
  };

  const handleReopen = () =>
    ctx.act(
      async () => {
        await ctx.store.setStatus(it.id, "todo");
      },
      `Reopened ${it.id}`,
      null,
      undoOf(ctx, it.id, "reopened"),
    );

  return h(
    "section.slab",
    { "aria-label": "Your task", dataset: { flash: "" } },
    h(
      "div.slab-h",
      null,
      h("div.faces", null, face(me)),
      h("div.say", null, h("b", null, done ? "Done" : "Yours to do"), h("span", null, it.due ? `Due ${fmtDay(parseDay(it.due))}${d != null && !done ? ` · ${dueLabel(d) === "today" ? "today" : d < 0 ? dueLabel(d) : `in ${d} day${d === 1 ? "" : "s"}`}` : ""}` : "No due date")),
      done ? h("span.pill.grn", null, "Done") : d != null && d <= 2 ? h(`span.pill.${d < 0 ? "red" : "amb"}`, null, dueLabel(d)) : h("span.pill", null, "You"),
    ),
    it.steps?.length
      ? h("ol.steps", { style: "padding:12px 18px 0;border-top:1px solid var(--edge)" }, it.steps.map((s) => h(`li.step${s.state === "done" ? ".done" : s.state === "now" ? ".now" : ""}`, null, h("i"), h("span", null, s.label))))
      : null,
    h(
      "div.slab-f",
      null,
      h("span.hint", null, done ? "Marked done" : "Mark it done when it is finished"),
      done
        ? h("button.btn", { type: "button", disabled: ro, onclick: handleReopen }, "Reopen")
        : h("button.btn.sig", { type: "button", disabled: ro, dataset: { fk: "confirm" }, onclick: handleMarkDone }, "Mark done"),
    ),
  );
}

function linkedWork(ctx, it) {
  const links = [...(it.links || [])].sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
  const label = linkCountLabel(it);
  return h(
    "section.linked",
    { "aria-labelledby": "h-linked" },
    h("h3", { id: "h-linked" }, "Linked work", label ? h("span", null, label) : null),
    links.length
      ? h(
          "div",
          { role: "list" },
          links.map((l) => {
            const url = safeUrl(l.url);
            const lane = ctx.lane(l.lane);
            const what = l.type === "pr" ? "Pull request" : "Issue";
            return h(
              "div.lk",
              { role: "listitem" },
              h(`span.lico.st-${l.state}`, { title: what }, icon(l.type === "pr" ? "pr" : "issue")),
              h("span.num.mono", null, `#${l.number}`),
              h("span.tt", null, h("span.sr-only", null, `${what} `), l.title),
              h("span.meta", null, lane ? h("span", { style: "display:inline-flex;align-items:center;gap:6px" }, laneDot(lane), lane.name) : null, l.updated ? agoTime(l.updated, ctx) : null),
              linkPill(l.state),
              url
                ? h("a.ext", { href: url, target: "_blank", rel: "noopener noreferrer", "aria-label": `Open ${what.toLowerCase()} #${l.number} in a new tab` }, icon("out"))
                : h("span"),
            );
          }),
        )
      : h("p.sub", { style: "margin:0" }, "No issues or pull requests linked yet."),
  );
}

function confirmSteps(it, ctx) {
  const cs = confirmation(it, ctx.state);
  const has = cs.state !== "none";
  const ok = cs.state === "valid";
  const done = it.status === "done";
  return [
    { label: "Package prepared", state: has ? "done" : "now" },
    { label: "Preflight, read-only", state: has ? "done" : "todo" },
    { label: "You confirm", state: ok ? "done" : has ? "now" : "todo" },
    { label: "Agent executes", state: done ? "done" : ok ? "now" : "todo" },
    { label: "Postflight recorded", state: done ? "done" : "todo" },
  ];
}

const NEEDS = { confirm: "Exact confirmation", decision: "Your decision", task: "You" };

export function propsPane(ctx, it) {
  const owner = ctx.person(it.owner);
  const t = ctx.turn(it);
  const ms = it.milestone && ctx.state.milestones?.find((m) => m.id === it.milestone);
  const steps = it.kind === "confirm" ? confirmSteps(it, ctx) : it.steps || null;
  const summary = linkStateSummary(it);
  const selId = `status-${it.id}-${Math.random().toString(36).slice(2, 6)}`;

  return h(
    "div",
    null,
    h(
      "div.pgrp",
      null,
      h("h4", null, "Properties"),
      h(
        "div.prop",
        null,
        h("label", { for: selId }, "Status"),
        h(
          "span.v",
          null,
          h(
            "select",
            { id: selId, disabled: ctx.readOnly, dataset: { fk: `status-${it.id}` }, onchange: (e) => ctx.act(() => ctx.store.setStatus(it.id, e.target.value)) },
            Object.entries(STATUSES).map(([k, v]) => h("option", { value: k, selected: k === it.status }, v)),
          ),
        ),
      ),
      h("div.prop", null, h("span", null, "Needs"), h("span.v", null, t === "you" ? NEEDS[it.kind] : t === "waiting" ? "Agent" : "Nothing")),
      h("div.prop", null, h("span", null, "Owner"), h("span.v", null, face(owner, "face sm"), owner?.name || it.owner)),
      it.model ? h("div.prop", null, h("span", null, "Model"), h("span.v", null, h("span.chip", null, it.model))) : null,
      it.start || it.due
        ? h("div.prop", null, h("span", null, "Window"), h("span.v.mono", null, [it.start && fmtDay(parseDay(it.start)), it.due && fmtDay(parseDay(it.due))].filter(Boolean).join(" – ")))
        : null,
    ),
    steps
      ? h("div.pgrp", null, h("h4", null, "Progress"), h("ol.steps", null, steps.map((s) => h(`li.step${s.state === "done" ? ".done" : s.state === "now" ? ".now" : ""}`, null, h("i"), h("span", null, s.label)))))
      : null,
    h(
      "div.pgrp",
      null,
      h("h4", null, "Linked"),
      h("div.prop", null, h("span", null, "Work"), h("span.v", null, linkCountLabel(it) || "None")),
      summary ? h("div.prop", null, h("span", null, "State"), h("span.v", null, summary)) : null,
      ms ? h("div.prop", null, h("span", null, "Milestone"), h("span.v", null, `${ms.title} · ${fmtDay(parseDay(ms.date))}`)) : null,
      h("div.prop", null, h("span", null, "Sprint"), h("span.v", null, ctx.state.sprints.find((s) => s.id === it.sprint)?.name || it.sprint)),
    ),
  );
}

function thread(ctx, it) {
  const events = ctx.state.activity.filter((a) => a.item === it.id);
  const draft = ctx.ui.notes[it.id] || "";
  const ta = h("textarea", {
    id: `note-${it.id}`,
    rows: 2,
    placeholder: `Leave a note for ${ctx.person(it.owner)?.name || "the agent"}…`,
    "aria-label": "Note",
    disabled: ctx.readOnly,
    value: draft,
    dataset: { fk: "note" },
    oninput: (e) => (ctx.ui.notes[it.id] = e.target.value),
    onkeydown: (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        submit();
      }
    },
  });
  const submit = () => {
    const text = (ctx.ui.notes[it.id] || "").trim();
    if (!text) return;
    ctx.ui.notes[it.id] = "";
    ctx.act(() => ctx.store.addNote(it.id, text), "Note added", "note", undoOf(ctx, it.id, "note"));
  };
  return h(
    "section.thread",
    { "aria-labelledby": "h-activity" },
    h("h3", { id: "h-activity" }, "Activity", events.length ? h("span", null, String(events.length)) : null),
    events.map((ev) => {
      const p = ctx.person(ev.actor);
      return h(
        "div.ev",
        null,
        avatar(p),
        h("span", null, h("b", { style: "font-weight:500" }, p?.name || ev.actor), " ", ev.kind === "note" ? h("span.note", null, ev.text) : ev.text),
        agoTime(ev.at, ctx),
      );
    }),
    events.length ? null : h("p.sub", { style: "margin:0" }, "No activity yet."),
    h(
      "form.compose",
      { onsubmit: (e) => (e.preventDefault(), submit()) },
      ta,
      h("div.row", null, h("span", null, ctx.state.project.notesHint || "Agents read notes on their next check"), h("button.btn", { type: "submit", disabled: ctx.readOnly }, "Add note")),
    ),
  );
}
