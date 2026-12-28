import { h, icon } from "./h.js";
import { createLocalStore, formatExport, githubNewIssueUrl, githubRepoTarget } from "./store.js";
import { connectTransport } from "./transport.js";
import { chainSyncs, createLocalInboxSync, localInboxConfig, probeLocalInbox, readLocalToken, shouldProbe, writeLocalToken } from "./localinbox.js";
import { forgetToken, githubConfig as rawGithubConfig, saveToken } from "./github.js";
import { apiConfig } from "./sameorigin.js";
import { deliveryEntries, pendingEntries } from "./delivery.js";
import { docsForPending, planIssues } from "./ghlink.js";
import { inSet, underAgent } from "./counts.js";
import { confirmation, daysBetween, densityOf, LINK_STATES, nowFor, parseDay, PROJECT_PALETTE, openQuestionFor, questionFor, resolveProjectColor, safeColor, safeUrl, sprintProgress, sprintRange, todayFor, turn } from "./model.js";
import { acceptTarget, linkLabel, pendingItems } from "./decide.js";
import { focusPanel } from "./views/focus.js";
import { armSound, playSound } from "./sound.js";
import { staleHint } from "./lite.js";
import { bindHoverPreview } from "./preview.js";
import { inboxGroups, inboxView, selectedItem } from "./views/inbox.js";
import { overviewView } from "./views/overview.js";
import { analyticsView } from "./views/analytics.js";
import { teamView } from "./views/team.js";
import { roadmapView } from "./views/roadmap.js";
import { registerView } from "./views/register.js";
import { collectRegister, pendingDecisions } from "./register.js";
import { logView } from "./views/log.js";
import { settingsView } from "./views/settings.js";
import { formatTitle, isOnboarded, noteChecklist, setOnboarded, readDensityPref, readLastProject, readPings, readProjectColors, readProjectViews, writeDensityPref, writeLastProject, writePings, writeProjectColor, writeProjectView } from "./prefs.js";
import { defaultSprintId, rememberedView, sprintParamFor, sprintRole } from "./sprints.js";
import { sprintPicker, sprintSteps } from "./views/sprintswitch.js";
import { planProgress } from "./plan.js";
import { bindTour, isTourOpen, startTour, tourAfterRender } from "./tour.js";
import { discoverBoards } from "./boards.js";
import { sprintBanner, setActionFilter } from "./views/common.js";
import { chooseMain, formatProjectHash, parseLocationHash } from "./catalog.js";
import { needsView } from "./views/needs.js";
import { agentTree, blockingItems, countLabel, flattenAgents } from "./writers.js";
import { hasModels } from "./providers.js";
import { getLocale, setLocale, t, tc, translate } from "./i18n.js";
import { absTime, refreshRelTimes, relTime } from "./reltime.js";
import { homeViewFor } from "./panels.js";
import { referenceView } from "./views/panels.js";
import { goalsView } from "./views/goals.js";
import { modelsView } from "./views/models.js";
import { readRemoteOnboarded, writeRemoteOnboarded } from "./onboardsync.js";

/** A board served with its own API (project.api) delivers by itself: no GitHub link or token UI. */
function githubConfig(project) {
  return apiConfig(project) ? null : rawGithubConfig(project);
}
const showIssueLink = (project) => !apiConfig(project) && Boolean(githubRepoTarget(project?.repo));

const VIEWS = { inbox: inboxView, overview: overviewView, analytics: analyticsView, models: modelsView, team: teamView, roadmap: roadmapView, register: registerView, log: logView, settings: settingsView, needs: needsView, reference: referenceView, goals: goalsView };
const dismissedIssues = new Set();
const openIssues = new Set();
const NAV = [
  ["inbox", "Inbox", "inbox"],
  ["overview", "Overview", "overview"],
  ["analytics", "Analytics", "analytics"],
  ["team", "Who's doing what", "team"],
  ["roadmap", "Roadmap", "roadmap"],
  ["log", "Log", "log"],
];

const $ = (sel) => document.querySelector(sel);
const els = { main: $("#main"), side: $("#side"), mbar: $("#mbar"), scrim: $("#scrim"), tabs: $("#tabs"), pal: $("#pal"), exp: $("#export"), live: $("#live"), toasts: $("#toasts") };

// One store per project. The UI never writes board JSON.
let projects = [];
let multi = false;
let mainId = null;
let store = null;
let state = null;
let live = null;
let booted = false;
let prevRoute = null;
let navSource = null; // "list" when the user moved within the inbox list
let pendingFocus = null; // "confirm" | "detail" | "list" | data-fk value
// Unsent drafts and view state, one set per project: two boards can share item and sprint ids.
const uiByProject = new Map();
function uiFor(projectId) {
  const key = projectId || "";
  if (!uiByProject.has(key)) uiByProject.set(key, { notes: {}, answers: {}, sprintDrafts: {}, attachError: {}, attachLinkOpen: {}, attachDraft: {}, analytics: { day: null, slot: null } });
  return uiByProject.get(key);
}

// ---------- routing ----------
// One project: #view[/itemId][?sprint=&lane=&tab=]
// Several:     #/p/<projectId>/<view>[/itemId][?sprint=&lane=&tab=]
// A bare #inbox opens the main project, then the first.

function hashOpts() {
  const stateOf = (id) => projects.find((p) => p.id === id)?.state;
  return { multi, ids: projects.map((p) => p.id), mainId, homeOf: (id) => homeViewFor(stateOf(id)), foldsReference: (id) => hasModels(stateOf(id)) };
}

function replaceHash(next) {
  if (!next || location.hash === next) return;
  const url = `${location.pathname}${location.search}${next}`;
  try {
    history.replaceState(null, "", url);
  } catch {
    location.hash = next;
  }
}

function syncHash() {
  const parsed = parseLocationHash(location.hash, hashOpts());
  if (parsed.redirect) replaceHash(parsed.redirect);
  const next = parsed.redirect ? parseLocationHash(parsed.redirect, hashOpts()) : parsed;
  live = next.redirect ? { ...next, redirect: null } : next;
  return live;
}

function parseRoute() {
  const parsed = live || parseLocationHash(location.hash, hashOpts());
  return {
    view: parsed.view in VIEWS ? parsed.view : "inbox",
    id: parsed.itemId || null,
    sprint: parsed.sprint,
    lane: parsed.lane,
    tab: parsed.tab,
    agent: parsed.agent,
    rigor: parsed.rigor,
    projectId: parsed.projectId,
  };
}

function makeHref(route, view, id, params, projectId = route.projectId) {
  const keepLane = view === "inbox" || view === "analytics";
  const keep = { sprint: route.sprint, lane: keepLane ? route.lane : null, agent: view === "inbox" ? route.agent : null, rigor: view === "inbox" && (!projectId || projectId === route.projectId) ? route.rigor : null, tab: view === route.view ? route.tab : null };
  const merged = { ...keep, ...params };
  return formatProjectHash({
    multi,
    projectId: projectId || state?.project?.id,
    view,
    itemId: view === "inbox" ? id : null,
    sprint: merged.sprint,
    lane: merged.lane,
    tab: merged.tab,
    agent: merged.agent,
    rigor: merged.rigor,
  });
}

// ---------- context ----------

function buildCtx() {
  const route = parseRoute();
  const people = new Map((state.people || []).map((p) => [p.id, p]));
  const lanes = new Map(state.lanes.map((l) => [l.id, l]));
  const items = new Map(state.items.map((i) => [i.id, i]));

  // An item link opens that item's sprint, whatever ?sprint= says, so read-only follows the item.
  // No ?sprint=: the sprint that contains today, else the board's currentSprint (sprints.js defaultSprintId).
  const defaultId = defaultSprintId(state);
  let sprintId = route.sprint || defaultId;
  if (route.id && items.get(route.id)?.sprint) sprintId = items.get(route.id).sprint;
  const sprint = state.sprints.find((s) => s.id === sprintId) || state.sprints.find((s) => s.id === defaultId) || state.sprints[0];

  const turnCache = new Map();
  const sprintItems = state.items.filter((i) => i.sprint === sprint.id);
  let visibleItems = sprintItems;
  if (route.lane) visibleItems = visibleItems.filter((item) => item.lane === route.lane);
  if (route.rigor) visibleItems = visibleItems.filter((item) => item.rigor === route.rigor);
  if (route.agent) visibleItems = visibleItems.filter((item) => item.agent === route.agent || item.group === route.agent || item.parentAgent === route.agent);
  const acks = projects.find((p) => p.store === store)?.acks || null;
  const ctx = {
    state,
    store,
    acks,
    delivery: deliveryState(acks),
    deliveryAct: { connect: () => connectGithubFromUi(), send: () => sendPending(), exportAnswers: () => sendAnswers(), opened: (ids) => markLinkOpened(ids) },
    route,
    ui: uiFor(state.project?.id),
    sprint,
    readOnly: sprint.id !== state.currentSprint,
    now: nowFor(state),
    today: todayFor(state),
    tz: state.project.timezone || "UTC",
    sprintItems,
    visibleItems,
    person: (id) => people.get(id),
    lane: (id) => lanes.get(id),
    item: (id) => items.get(id),
    turn: (it) => {
      if (!turnCache.has(it.id)) turnCache.set(it.id, turn(it, state));
      return turnCache.get(it.id);
    },
    density: densityOf(state.project, readDensityPref()),
    setDensity: (value) => {
      writeDensityPref(value);
      render();
    },
    projects,
    projectAccent: (id) => accentFor(id),
    href: (view, id, params = {}) => makeHref(route, view, id, params),
    projectHref: (projectId, view, id, params = {}) => makeHref(route, view, id, params, projectId),
    projectEntryHref: (projectId) => projectEntryHash(projects.find((p) => p.id === projectId)),
    itemHref: (it) => makeHref(route, "inbox", it.id, { sprint: sprintParamFor(state, it.sprint), tab: null, lane: null, agent: null, rigor: route.rigor && it.rigor === route.rigor ? route.rigor : null }),
    onPings: (on, seconds) => {
      writePings({ on, seconds });
      if (on) requestPingPermission();
      syncPings();
      render();
    },
    go: (hash) => {
      location.hash = hash;
    },
    setNavSource: (s) => (navSource = s),
    setPendingFocus: (f) => (pendingFocus = f),
    act,
    announce,
    openFocus,
    redraw() {
      render();
    },
  };
  return ctx;
}

async function act(fn, message, focusAfter, undoInfo) {
  if (focusAfter) pendingFocus = focusAfter;
  try {
    await fn();
    if (message) {
      announce(message);
      const undo = typeof undoInfo === "function" ? undoInfo() : undoInfo;
      showToast({ text: message, undo });
    }
  } catch (err) {
    const errMsg = err?.message || t("s.app.thatDidNotWork");
    announce(errMsg);
    showToast({ text: errMsg, isError: true });
  }
}

function announce(text) {
  els.live.textContent = "";
  requestAnimationFrame(() => (els.live.textContent = text));
}

// ---------- toast system ----------

const toastStack = [];
const TOAST_DURATION = 5000;

function showToast({ text, undo, isError = false }) {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const toast = { id, text, undo, isError, timeoutId: null, pausedAt: null, remaining: TOAST_DURATION };
  toastStack.push(toast);
  renderToasts();
  startToastTimer(toast);
}

function startToastTimer(toast) {
  if (toast.timeoutId) clearTimeout(toast.timeoutId);
  toast.timeoutId = setTimeout(() => dismissToast(toast.id), toast.remaining);
  toast.startedAt = Date.now();
}

function pauseToastTimer(toast) {
  if (toast.timeoutId) {
    clearTimeout(toast.timeoutId);
    toast.timeoutId = null;
    toast.remaining = Math.max(0, toast.remaining - (Date.now() - toast.startedAt));
  }
}

function resumeToastTimer(toast) {
  if (!toast.timeoutId && toast.remaining > 0) {
    startToastTimer(toast);
  }
}

function dismissToast(id) {
  const idx = toastStack.findIndex((t) => t.id === id);
  if (idx >= 0) {
    const toast = toastStack[idx];
    if (toast.timeoutId) clearTimeout(toast.timeoutId);
    toastStack.splice(idx, 1);
    renderToasts();
  }
}

async function handleUndo(toast) {
  if (!toast.undo) return;
  dismissToast(toast.id);
  try {
    await store.revoke(toast.undo.eventId, toast.undo.itemId, toast.undo.label);
    showToast({ text: t("s.app.undone") });
  } catch (err) {
    showToast({ text: err?.message || t("s.app.couldNotUndo"), isError: true });
  }
}

let toastHoverBound = false;
function bindToastHover() {
  if (toastHoverBound || !els.toasts) return;
  toastHoverBound = true;
  const pauseAll = () => toastStack.forEach(pauseToastTimer);
  const resumeAll = () => toastStack.forEach(resumeToastTimer);
  els.toasts.addEventListener("mouseover", pauseAll);
  els.toasts.addEventListener("mouseout", (e) => {
    if (!els.toasts.contains(e.relatedTarget)) resumeAll();
  });
  els.toasts.addEventListener("focusin", pauseAll);
  els.toasts.addEventListener("focusout", (e) => {
    if (!els.toasts.contains(e.relatedTarget)) resumeAll();
  });
}

function renderToasts() {
  const container = els.toasts;
  if (!container) return;
  bindToastHover();

  const n = toastStack.length;
  const children = toastStack.map((toast, i) => {
    const depth = n - 1 - i;
    return h(
      `div.toast${toast.isError ? ".toast-error" : ""}`,
      { dataset: { id: toast.id }, style: { "--i": String(depth) } },
      h("span.toast-text", null, toast.text),
      toast.undo ? h("span.toast-dot", { "aria-hidden": "true" }, "·") : null,
      toast.undo
        ? h("button.toast-undo", { type: "button", onclick: () => handleUndo(toast) }, t("s.app.undo"))
        : null,
      h("button.toast-close", { type: "button", "aria-label": t("s.app.dismiss"), onclick: () => dismissToast(toast.id) }, icon("close")),
    );
  });

  container.replaceChildren(...children);
  if (container.matches(":hover") || container.matches(":focus-within")) toastStack.forEach(pauseToastTimer);
}

// ---------- render ----------

const hoverPreview = bindHoverPreview(document, (id) => state?.items?.find((it) => it.id === id) || null);

function render() {
  const skip = $("#skip");
  if (skip) skip.textContent = translate(state?.project?.locale, "page.skip");
  els.toasts?.setAttribute("aria-label", translate(state?.project?.locale, "page.notifications"));
  hoverPreview.hide();
  if (projState) closeProj(false);
  if (!projects.length) return;
  syncHash();
  const rec = projects.find((p) => p.id === live.projectId) || projects[0];
  store = rec.store;
  state = rec.state;
  if (!state) return;
  document.documentElement.lang = setLocale(state.project?.locale);
  paintAccent();
  const ctx = buildCtx();
  const sameRoute = prevRoute && prevRoute.projectId === ctx.route.projectId && prevRoute.view === ctx.route.view && prevRoute.id === ctx.route.id && prevRoute.tab === ctx.route.tab && prevRoute.sprint === ctx.route.sprint;

  // Remember scroll and focus across re-renders of the same screen.
  const scroll = {};
  if (sameRoute) {
    for (const sel of [".list", ".read", ".props", ".view>.scroll"]) scroll[sel] = document.querySelector(sel)?.scrollTop || 0;
    scroll[".rm-wrap:left"] = document.querySelector(".rm-wrap")?.scrollLeft || 0;
  }
  const focusKey = document.activeElement?.dataset?.fk || null;

  renderSide(ctx);
  renderMbar(ctx);
  renderTabs(ctx);
  const memory = typeof store.persistence === "function" && store.persistence() === "memory";
  const banners = [];
  if (memory) banners.push(memoryBanner());
  const deliveryNode = deliveryBanner(ctx);
  if (deliveryNode) banners.push(deliveryNode);
  const issues = issuesBanner();
  if (issues) banners.push(issues);
  const stale = staleLine();
  if (stale) banners.push(stale);
  const viewNode = VIEWS[ctx.route.view](ctx);
  // The sprint in view carries across views; the ones that do not draw its banner themselves get it here.
  if (ctx.readOnly && !SPRINT_VIEWS.has(ctx.route.view) && !viewNode.querySelector?.("[data-sprint-banner]")) banners.push(sprintBanner(ctx));
  els.main.replaceChildren(...banners, viewNode);
  rememberView(ctx);
  if (ctx.route.view === "inbox") noteChecklist("inbox");
  const titleProject = ctx.route.view === "needs" ? t("s.app.allProjects") : state.project.name;
  document.title = formatTitle(needsYouCount(), titleFor(ctx), titleProject);

  if (sameRoute) {
    for (const [sel, top] of Object.entries(scroll)) {
      if (sel === ".rm-wrap:left") {
        const el = document.querySelector(".rm-wrap");
        if (el) el.scrollLeft = top;
      } else {
        const el = document.querySelector(sel);
        if (el) el.scrollTop = top;
      }
    }
  }
  else window.scrollTo(0, 0);

  afterRender(ctx, focusKey, sameRoute);
  renderFocus(ctx);
  if (isTourOpen()) tourAfterRender();
  prevRoute = ctx.route;
  navSource = null;
}

// Views that place (or deliberately hide) the sprint banner themselves. Needs you spans projects.
const SPRINT_VIEWS = new Set(["inbox", "overview", "analytics", "roadmap", "team", "settings", "needs"]);

/** Keep this project's sprint in view and filters, so switching back restores them. */
function rememberView(ctx) {
  const id = ctx.state.project?.id;
  if (!id || ctx.route.view === "needs") return;
  const r = ctx.route;
  writeProjectView(id, { sprint: r.sprint || null, lane: r.lane || null, agent: r.agent || null, rigor: r.rigor || null });
}

/**
 * On a fresh load whose address names no sprint, open the month this viewer last chose on this board
 * (the choice is kept per board by rememberView). "Back to the current month" forgets it. Runs once, so
 * clicking that link is never undone.
 */
function restoreSprintChoice() {
  const first = parseLocationHash(location.hash, hashOpts());
  const at = first.redirect ? parseLocationHash(first.redirect, hashOpts()) : first;
  if (at.sprint || at.itemId || at.view === "needs") return;
  const id = at.projectId || mainId;
  const saved = rememberedView(readProjectViews()[id], projects.find((p) => p.id === id)?.state);
  if (!saved.sprint) return;
  replaceHash(formatProjectHash({ multi, projectId: id, view: at.view, sprint: saved.sprint, lane: at.lane, tab: at.tab, agent: at.agent, rigor: at.rigor }));
}

/** The address that opens a project where the viewer left it: its home view, sprint and filters. */
function projectEntryHash(project, view = homeViewFor(project?.state)) {
  const saved = rememberedView(readProjectViews()[project?.id], project?.state);
  return formatProjectHash({ multi, projectId: project?.id, view, ...saved });
}

function youCount(st) {
  if (!st) return 0;
  return st.items.filter((it) => it.sprint === st.currentSprint && turn(it, st) === "you").length;
}

function needsYouCount() {
  if (multi && live?.view === "needs") return projects.reduce((n, p) => n + youCount(p.state), 0);
  return youCount(state);
}

function titleFor(ctx) {
  if (ctx.route.view === "inbox" && ctx.route.id) return ctx.item(ctx.route.id)?.title || t("nav.inbox");
  return ctx.route.view in VIEWS ? t(`nav.${ctx.route.view}`) : undefined;
}

function afterRender(ctx, focusKey, sameRoute) {
  const r = ctx.route;
  if (r.view === "inbox") {
    const sel = selectedItem(ctx);
    const row = sel && document.querySelector(`.item[data-id="${CSS.escape(sel.id)}"]`);
    if (row && !sameRoute) row.scrollIntoView({ block: "nearest" });
    const arrived = r.id && !sameRoute && navSource !== "list";
    if (arrived) {
      document.querySelector(".read")?.scrollTo?.(0, 0);
      const card = document.querySelector("[data-flash]");
      if (card) {
        card.classList.add("flash");
        if (pendingFocus === "confirm") card.scrollIntoView({ block: "nearest" });
        setTimeout(() => card.classList.remove("flash"), 1700);
      }
    }
  }

  const f = pendingFocus;
  pendingFocus = null;
  if (isTourOpen()) return;
  if (f === "confirm") return focusConfirm();
  if (f === "detail") return document.querySelector("#detail-title")?.focus();
  if (f === "list") return document.querySelector(".item[aria-current='true']")?.focus();
  const key = f || (sameRoute ? focusKey : null);
  if (key) document.querySelector(`[data-fk="${CSS.escape(key)}"]`)?.focus();
  else if (!sameRoute && prevRoute && navSource !== "list") {
    if (r.view !== "inbox") els.main.focus({ preventScroll: true });
    else if (r.id && prevRoute.view !== "inbox") document.querySelector("#detail-title")?.focus({ preventScroll: true });
  }
}

function focusConfirm() {
  const b = document.querySelector('[data-fk="confirm"]:not(:disabled)');
  if (b) {
    b.focus({ preventScroll: true });
    b.scrollIntoView({ block: "nearest" });
  }
}

// ---------- sidebar and mobile bar ----------

function agentNav(ctx, cur) {
  const nodes = flattenAgents(agentTree(ctx.state, ctx.now));
  if (!nodes.length) return null;
  return h(
    "div",
    null,
    h("div.sec", { id: "agents-h" }, t("side.agents")),
    h(
      "nav",
      { "aria-labelledby": "agents-h", style: "display:flex;flex-direction:column;gap:2px" },
      nodes.map((node) =>
        countRow(
          ctx,
          { agent: node.id, lane: null },
          ctx.sprintItems.filter((i) => underAgent(i, node.id)),
          { current: cur === "inbox" && ctx.route.agent === node.id, name: node.name },
          node.name,
        ),
      ),
    ),
  );
}

/** A sidebar lane or agent: the open count opens that list, and a separate badge opens what waits on the operator. */
function countRow(ctx, filter, list, { current, name }, ...label) {
  const open = inSet("work", list, ctx).length;
  const you = list.filter((i) => ctx.turn(i) === "you").length;
  const to = (tab) => ctx.href("inbox", null, { ...filter, rigor: null, tab });
  return h(
    "div.lane-row",
    null,
    h(
      "a.lane",
      { href: to("work"), onclick: () => setActionFilter(null), aria: { label: `${name}, ${t("counts.open", { n: open })}`, current: current ? "true" : null } },
      ...label,
      open ? h("span.n.mono", null, String(open)) : null,
    ),
    you ? h("a.foryou.mono", { href: to(null), onclick: () => setActionFilter(null), title: t("counts.forYou"), "aria-label": t("counts.forYou.n", { n: you }) }, String(you)) : null,
  );
}

function counts(ctx) {
  return { you: ctx.sprintItems.filter((i) => ctx.turn(i) === "you").length };
}

function projectMark(name) {
  return (name || "B").slice(0, 1).toUpperCase();
}

function accentFor(id) {
  const project = projects.find((p) => p.id === id);
  return resolveProjectColor({
    id,
    board: project?.state?.project?.color,
    index: project?.indexColor,
    override: readProjectColors()[id],
  });
}

function paintAccent() {
  const accent = state?.project?.id ? accentFor(state.project.id) : "";
  if (!accent) return;
  document.documentElement.style.setProperty("--project", safeColor(accent));
  document.documentElement.dataset.projectColor = accent;
}

function projectDot(color) {
  return h("span.dot", { style: { background: safeColor(color) }, "aria-hidden": "true" });
}

function workspaceCopy(name, detail) {
  const hint = staleHint(state?.project, new Date());
  return h("div", null, h("span.with-dot", null, projectDot(accentFor(state.project.id)), h("span.wn", null, name)), h("small.tagline", { title: detail }, detail), hint ? h("small.stale", null, hint) : updatedLine());
}

/** "Updated 5 min ago" from project.updatedAt, shown while the board is fresh (the stale hint takes over after staleAfterHours). */
function updatedLine() {
  const iso = state?.project?.updatedAt;
  const locale = getLocale();
  const now = nowFor(state);
  const text = iso ? relTime(iso, now, locale, { past: true }) : "";
  if (!text) return null;
  return h("small.updated", null, `${t("s.inbox.updated")} `, h("time", { datetime: iso, title: absTime(iso, state.project.timezone || "UTC", locale), dataset: { rel: iso } }, text));
}

function staleLine() {
  const text = staleHint(state?.project, new Date());
  return text ? h("p.stale-hint", { role: "status" }, text) : null;
}

function issuesBanner() {
  const issues = state?.dataIssues || [];
  const id = state?.project?.id || "";
  if (!issues.length || dismissedIssues.has(id)) return null;
  const n = issues.length;
  const open = openIssues.has(id);
  return h(
    "div.banner",
    { role: "status", "data-issues": String(n) },
    h("span", null, h("b", null, tc("count.boardIssues", n)), " — "),
    h("button.textbtn", { type: "button", onclick: () => { if (open) openIssues.delete(id); else openIssues.add(id); render(); } }, open ? t("s.app.hide") : t("s.app.view")),
    h("button.textbtn", { type: "button", "aria-label": t("s.app.dismissDataIssues"), onclick: () => { dismissedIssues.add(id); render(); } }, t("s.app.dismiss")),
    open ? h("ul.issue-list", null, issues.map((item) => h("li", null, h("code", null, item.path || "/"), " ", item.message))) : null,
  );
}

function workspaceBlock(name, detail, where) {
  if (!multi) {
    return h("div.ws", null, h("span.logo", { "aria-hidden": "true" }, projectMark(name)), workspaceCopy(name, detail));
  }
  const n = youCount(state);
  return h(
    "div.ws.proj",
    null,
    h(
      "button.proj-btn",
      {
        type: "button",
        "data-proj-switch": where,
        "aria-haspopup": "dialog",
        "aria-expanded": projState ? "true" : "false",
        "aria-controls": "proj-pop",
        "aria-keyshortcuts": "p",
        onclick: (e) => toggleProj(e.currentTarget),
      },
      h("span.logo", { "aria-hidden": "true" }, projectMark(name)),
      workspaceCopy(name, detail),
      n ? h("span.n.hot", { "aria-label": t("s.app.needYou", { 0: n }) }, String(n)) : null,
    ),
  );
}

const linkStateLabel = (state) => LINK_STATES[state] || state;

function navEntries() {
  const base = NAV.slice();
  if (hasModels(state)) {
    const at = base.findIndex((entry) => entry[0] === "analytics");
    base.splice(at + 1, 0, ["models", "Models", "layers"]);
  }
  // Decisions shows when there is history or a current-sprint ask waiting on the operator.
  if (collectRegister(state).length || pendingDecisions(state, (it) => turn(it, state)).length) {
    const at = base.findIndex((entry) => entry[0] === "roadmap");
    base.splice(at + 1, 0, ["register", "Decisions", "decision"]);
  }
  const log = base.findIndex((entry) => entry[0] === "log");
  // With models, the reference notes live on the Models screen: one entry, not two.
  if ((state?.panels || []).length && !hasModels(state)) base.splice(log, 0, ["reference", "Reference", "reference"]);
  if ((state?.goals || []).length) base.splice(log, 0, ["goals", "Goals", "goals"]);
  if (!multi) return base;
  return [base[0], ["needs", t("s.app.needsYou"), "layers"], ...base.slice(1)];
}

function renderSide(ctx) {
  const c = counts(ctx);
  const across = projects.reduce((n, p) => n + youCount(p.state), 0);
  const cur = ctx.route.view;
  const name = state.project.name || t("s.app.board");
  const r = sprintRange(ctx.sprint);
  const items = ctx.sprintItems.filter((i) => i.status !== "cancelled");
  const pct = (s) => (items.length ? (items.filter((i) => i.status === s).length / items.length) * 100 : 0);
  // The same rounded-down figure as the Overview and Analytics.
  const done = sprintProgress(items).pct;
  const dayN = Math.min(r.days, Math.max(0, daysBetween(r.start, ctx.today) + 1));
  const key = ctx.sprint.keyDate;
  const keyIn = key?.date ? daysBetween(ctx.today, parseDay(key.date)) : null;

  els.side.replaceChildren(
    ...[
    workspaceBlock(name, state.project.tagline || t("s.app.decisionBoard"), "side"),
    h("button.find", { type: "button", "data-tour": "search", onclick: openPalette, "aria-keyshortcuts": "Meta+K Control+K /" }, icon("search"), t("side.search"), h("kbd", null, "⌘K")),
    h("button.side-act", { type: "button", "data-focus-open": "side", onclick: openFocus, "aria-keyshortcuts": "f" }, icon("focus"), t("side.focus"), h("kbd", null, "f")),
    answerActions(),
    h(
      "nav",
      { "aria-label": t("ui.views"), "data-tour": "views", style: "display:flex;flex-direction:column;gap:2px" },
      navEntries().map(([v, label, ic]) =>
        h(
          "a.nav",
          { href: ctx.href(v, null, { lane: null, tab: null, agent: null, rigor: null }), onclick: v === "inbox" ? () => setActionFilter(null) : null, aria: { current: cur === v ? "page" : null } },
          icon(ic),
          t(`nav.${v}`),
          v === "inbox" && c.you ? h("span.n.hot", { "aria-label": t("s.app.needYou", { 0: c.you }) }, String(c.you)) : null,
          v === "needs" && across ? h("span.n.hot", { "aria-label": t("s.app.needYou", { 0: across }) }, String(across)) : null,
        ),
      ),
    ),
    h("div.sec", { id: "lanes-h" }, t("ui.lanes")),
    state.lanes.length
      ? h(
          "nav",
          { "aria-labelledby": "lanes-h", style: "display:flex;flex-direction:column;gap:2px" },
          state.lanes.map((l) => {
            const list = ctx.sprintItems.filter((i) => i.lane === l.id);
            const current = cur === "inbox" && ctx.route.lane === l.id;
            return countRow(
              ctx,
              { lane: l.id, agent: null },
              list,
              { current, name: l.name },
              h("span.dot", { style: { background: safeColor(l.color) }, "aria-hidden": "true" }),
              l.name,
            );
          }),
        )
      : h("p.empty-line", null, t("s.app.noLanesOnThisBoard")),
    agentNav(ctx, cur),
    h(
      "div.sprintcard",
      null,
      h("div.row.sp-head", null, h("b", { title: ctx.sprint.name }, ctx.sprint.name), h("span.sp-nav", { role: "group", "aria-label": t("ui.sprint") }, ...sprintSteps(ctx))),
      h(
        "div.meter",
        { role: "img", "aria-label": t("side.done", { n: done }) },
        h("i", { style: { width: `${pct("done")}%`, background: "var(--green)" } }),
        h("i", { style: { width: `${pct("in_review")}%`, background: "var(--violet)" } }),
        h("i", { style: { width: `${pct("in_progress")}%`, background: "var(--blue)" } }),
      ),
      h(
        "div.row.sub",
        null,
        // A sprint with an end date and no `length` has no day count: show nothing, not "NaN".
        h("span", null, Number.isFinite(r.days) ? [h("span.mono", { title: t("side.day") }, `${dayN}/${r.days}`), " · "] : null, t("side.done", { n: done })),
        key?.date && keyIn != null && keyIn >= 0 ? h("span", { title: key.label }, t("side.keyIn", { label: shortLabel(key.label), n: keyIn })) : ctx.readOnly ? h("span", null, t(sprintRole(ctx.sprint, ctx.state) === "planned" ? "side.planned" : "side.closed")) : null,
      ),
      sidePlan(ctx),
      sprintPicker(ctx),
      h("a.nav", { href: ctx.href("settings", null, {}), style: "margin:8px -8px 0;height:28px;width:calc(100% + 16px)", aria: { current: cur === "settings" ? "page" : null } }, icon("settings"), t("nav.settings")),
      themeToggle(),
    ),
  ].filter((node) => node instanceof Node),
  );
}

/** Original plan of the sprint in view, only when cards moved out of it. */
function sidePlan(ctx) {
  const p = planProgress(ctx.state.items, ctx.sprint.id);
  if (!p) return null;
  return h("div.row.sub.plan-side", { dataset: { planSide: "" }, title: t("plan.sideHint", { moved: p.moved }) }, h("span", null, t("plan.side", { done: p.done, planned: p.planned, pct: p.pct, moved: p.moved })));
}

function shortLabel(s = "") {
  return s.split(/\s+/).slice(0, 2).join(" ") || t("s.app.keyDate");
}

function answerActions() {
  return h(
    "div.side-acts",
    null,
    h("button.nav", { type: "button", "data-tour": "send", onclick: () => sendAnswers() }, icon("copy"), t("side.send")),
    ...syncNotes(),
    sideDelivery(),
    githubInboxControl(),
    showIssueLink(state.project)
      ? h("button.nav", { type: "button", onclick: () => openGithubIssue() }, icon("issue"), t("side.github"))
      : null,
  );
}

/** Sidebar badge: how many entries only this browser holds, with the one action that sends them. */
function sideDelivery() {
  const d = deliveryState(projects.find((p) => p.store === store)?.acks || null);
  if (!d.applies || !d.pending.length) return null;
  return h(
    "button.nav.side-delivery",
    { type: "button", id: "side-delivery", onclick: () => (d.link ? openLinkPlan(d.link.plans[0]) : d.canConnect ? connectGithubFromUi() : sendPending()) },
    icon("issue"),
    `${t("delivery.notsent")} · ${d.pending.length}`,
  );
}

function syncNotes() {
  const project = projects.find((p) => p.store === store);
  const names = project?.transports || [];
  const port = project?.localPort;
  const out = [];
  const hostChannel = transport && names.includes(transport.name);
  if (hostChannel) out.push(h("p.sync-note", { id: "db-sync-note", "data-transport": transport.name }, transport.name === "github-link" ? t("delivery.link.note") : t("s.app.answersAlsoReachTheAgent", { 0: transport.note || "this host" })));
  if (names.includes("local")) {
    out.push(h("p.sync-note", { id: "local-sync-note" }, hostChannel ? t("s.app.ifThatFailsTheyGo", { 0: port }) : t("s.app.answersAlsoGoToThe", { 0: port })));
  } else if (project?.localNeedsToken) {
    out.push(h("button.nav", { type: "button", id: "local-inbox-connect", onclick: () => connectLocalInbox(project) }, icon("link"), t("s.app.connectLocalInbox")));
  }
  return out;
}

function browserStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** project.github set: connect a token once (kept in this browser only), or forget it. */
function githubInboxControl() {
  const cfg = githubConfig(state.project);
  if (!cfg || cfg.tokenless) return null;
  if (transport && transport.name !== "github" && transport.name !== "github-link") return null;
  const project = projects.find((p) => p.store === store);
  if (transport?.name === "github" && project?.transports?.includes("github")) {
    return h(
      "button.nav",
      {
        type: "button",
        id: "github-inbox-forget",
        onclick: () => {
          forgetToken(browserStorage(), cfg);
          location.reload();
        },
      },
      icon("issue"),
      t("s.app.forgetGithubToken"),
    );
  }
  if (transport?.name === "github-link") return h("button.nav", { type: "button", id: "github-inbox-connect", onclick: () => connectGithubFromUi() }, icon("issue"), t("delivery.token"));
  return h("button.nav", { type: "button", id: "github-inbox-connect", onclick: () => connectGithubFromUi() }, icon("issue"), t("s.app.connectGithubInbox"));
}

/** Ask once for the fine-grained token and connect the GitHub inbox. Resolves true when it connected. */
async function connectGithubFromUi() {
  const cfg = githubConfig(state?.project);
  if (!cfg || cfg.tokenless) return false;
  const token = window.prompt(
    t("s.app.pasteAFineGrainedPersonal", { 0: cfg.owner, 1: cfg.repo }) +
      t("s.app.itStaysInThisBrowser"),
  );
  if (token == null) return false;
  if (!saveToken(browserStorage(), cfg, token)) {
    window.alert?.(t("s.app.thatIsNotAFine"));
    return false;
  }
  await startDbSync();
  if (transport?.name !== "github") {
    window.alert?.(t("s.app.githubDidNotAcceptThe"));
    return false;
  }
  return true;
}

// ---------- delivery to the agent ----------

const deliveryUi = { sending: false, failed: false };

/**
 * What reached the agent and what is only in this browser. Applies when the board
 * names a GitHub inbox or any channel is connected; a board that is export-only by
 * design shows nothing.
 */
function deliveryState(acks) {
  const none = { applies: false, connected: false, canConnect: false, entries: [], pending: [], ui: deliveryUi };
  if (!store || !state || typeof store.deliveredMap !== "function" || typeof store.exportAnswers !== "function") return none;
  const cfg = githubConfig(state.project);
  const connected = typeof store.syncing === "function" && store.syncing();
  if (!cfg && !connected) return none;
  const entries = deliveryEntries(store.exportAnswers(), store.deliveredMap(), acks, state);
  const pending = pendingEntries(entries);
  const linkMode = Boolean(cfg) && Boolean(projects.find((p) => p.store === store)?.transports?.includes("github-link")) && !projects.find((p) => p.store === store)?.transports?.includes("github");
  if (linkMode) return { applies: true, connected: true, canConnect: false, entries, pending, ui: deliveryUi, link: linkState(cfg, entries, pending) };
  return { applies: true, connected, canConnect: Boolean(cfg) && !cfg.tokenless && !connected, entries, pending, ui: deliveryUi };
}

// ---------- issue link channel (ghlink.js) ----------

const linkUi = { key: "", plans: [], byItem: new Map(), opened: new Set() };

/**
 * The prefilled "new issue" links for what is still pending. Building them hashes
 * big fields, which is async, so the links are computed after a render and cached
 * by the pending ids; the next render draws them.
 */
function linkState(cfg, entries, pending) {
  const key = `${state.project?.id}|${pending.map((e) => `${e.id}@${e.at}`).join(",")}`;
  if (key !== linkUi.key && pending.length) {
    linkUi.key = key;
    const exp = store.exportAnswers();
    const projectId = String(state.project?.id || "default");
    const compute = async () => {
      const all = await planIssues(cfg, docsForPending(exp, pending, { projectId }));
      const byItem = new Map();
      for (const it of new Set(pending.map((e) => e.itemId).filter(Boolean))) {
        const subset = pending.filter((e) => e.itemId === it);
        byItem.set(it, await planIssues(cfg, docsForPending(exp, subset, { projectId })));
      }
      if (linkUi.key !== key) return;
      linkUi.plans = all;
      linkUi.byItem = byItem;
      render();
    };
    compute().catch(() => {});
  }
  const opened = (e) => linkUi.opened.has(e.id);
  return { plans: linkUi.key === key ? linkUi.plans : [], byItem: linkUi.key === key ? linkUi.byItem : new Map(), opened, mobile: isMobileViewport() };
}

function isMobileViewport() {
  try {
    return Boolean(window.matchMedia?.("(pointer: coarse) and (max-width: 820px)").matches);
  } catch {
    return false;
  }
}

function markLinkOpened(ids) {
  for (const id of ids || []) linkUi.opened.add(id);
  setTimeout(() => render(), 0);
}

/** Open one prepared link: a new tab, or this tab on a phone. Returns false when the browser blocked it. */
function openLinkPlan(plan) {
  if (!plan) return false;
  const href = safeUrl(plan.url);
  if (!href) return false;
  if (isMobileViewport()) {
    markLinkOpened(plan.ids);
    window.location.assign(href);
    return true;
  }
  // "noopener" in the features makes window.open return null even on success, so
  // cut the opener by hand and keep the return value to detect a blocked tab.
  const tab = window.open(href, "_blank");
  if (!tab) return false;
  try {
    tab.opener = null;
  } catch {
    /* a cross-origin tab already has no opener access */
  }
  markLinkOpened(plan.ids);
  return true;
}

/** The operator just saved an entry: open its issue link right away (best effort; the banner keeps the link if the browser blocks it). */
async function openEntryLink(cfg, doc) {
  try {
    const [plan] = await planIssues(cfg, [doc]);
    if (!openLinkPlan(plan)) showToast({ text: t("delivery.link.blocked"), isError: true });
  } catch {
    /* the banner still offers the link */
  }
}

async function sendPending() {
  if (!state || deliveryUi.sending) return;
  const info = deliveryState(projects.find((p) => p.store === store)?.acks || null);
  if (!info.connected || !info.pending.length) return;
  deliveryUi.sending = true;
  render();
  const skip = new Set(info.entries.filter((e) => e.sent).map((e) => e.id));
  const result = await store.resendPending({ skip });
  deliveryUi.sending = false;
  deliveryUi.failed = result.failed > 0;
  render();
  const text = result.failed ? t("delivery.fail", { n: result.failed }) : t("delivery.done", { n: result.sent });
  announce(text);
  showToast({ text, isError: result.failed > 0 });
}

/** The persistent notice: how many entries live only in this browser, and the one action that fixes it. */
function deliveryBanner(ctx) {
  const d = ctx.delivery;
  if (!d.applies || !d.pending.length) return null;
  const n = d.pending.length;
  if (d.link) return linkBanner(d, n);
  const message = d.connected ? (d.ui.failed ? t("delivery.banner.failed") : t("delivery.banner.ready")) : n === 1 ? t("delivery.banner.one", { n }) : t("delivery.banner.many", { n });
  const cta = d.canConnect
    ? h("button.btn.cta", { type: "button", id: "delivery-connect", onclick: () => connectGithubFromUi() }, t("delivery.connect"))
    : h(
        "button.btn.cta",
        { type: "button", id: "delivery-send", disabled: d.ui.sending, onclick: () => sendPending() },
        d.ui.sending ? t("delivery.sending") : d.ui.failed ? t("delivery.retry") : t("delivery.sendnow", { n }),
      );
  return h(
    "div.banner.warn.delivery-banner",
    { id: "delivery-banner", role: "status", dataset: { pending: String(n) } },
    h("span", null, h("b", null, `${n} · ${t("delivery.notsent")}`), " — ", message),
    cta,
    h("button.btn", { type: "button", id: "delivery-export", onclick: () => sendAnswers() }, t("delivery.export")),
  );
}

/** Link channel: one anchor (a real click, so no pop-up blocker) that opens GitHub with the entries prefilled. */
function linkBanner(d, n) {
  const first = d.link.plans[0];
  const more = d.link.plans.length - 1;
  const label = first && first.ids.length < n ? t("delivery.link.some", { k: first.ids.length, n }) : t("delivery.link.all", { n });
  const cta = first
    ? h("a.btn.cta", { id: "delivery-link-send", href: safeUrl(first.url) || "#", target: d.link.mobile ? "_self" : "_blank", rel: "noopener noreferrer", onclick: () => markLinkOpened(first.ids) }, label)
    : h("span.btn.cta", { id: "delivery-link-send", "aria-disabled": "true" }, t("delivery.sending"));
  return h(
    "div.banner.warn.delivery-banner",
    { id: "delivery-banner", role: "status", dataset: { pending: String(n), channel: "link", links: String(d.link.plans.length) } },
    h("span", null, h("b", null, `${n} · ${t("delivery.notsent")}`), " — ", t("delivery.link.banner")),
    cta,
    more > 0 ? h("span.sub", { id: "delivery-link-more" }, t("delivery.link.more", { n: more })) : null,
    githubConfig(state?.project)?.tokenless ? null : h("button.btn", { type: "button", id: "delivery-token", onclick: () => connectGithubFromUi() }, t("delivery.token")),
    h("button.btn", { type: "button", id: "delivery-export", onclick: () => sendAnswers() }, t("delivery.export")),
  );
}

function memoryBanner() {
  return h(
    "div.banner.warn",
    { id: "memory-banner", role: "status" },
    h("span", null, t("s.app.notSavedHereCopyYour")),
    h("button.btn", { type: "button", onclick: () => sendAnswers() }, t("s.app.export")),
  );
}

function renderMbar(ctx) {
  const open = els.side.classList.contains("open");
  els.mbar.replaceChildren(
    ...[
      h("button.ib", { type: "button", "aria-label": t("s.app.menu"), "aria-expanded": String(open), "aria-controls": "side", onclick: () => toggleSheet() }, icon("menu")),
      workspaceBlock(state.project.name, ctx.sprint.name, "bar"),
      h("button.ib", { type: "button", "aria-label": t("s.app.sendAnswersToAgent"), "data-tour": "send-mobile", onclick: () => sendAnswers() }, icon("copy")),
      showIssueLink(state.project)
        ? h("button.ib", { type: "button", "aria-label": t("s.app.openAsGithubIssue"), onclick: () => openGithubIssue() }, icon("issue"))
        : null,
      h("button.ib", { type: "button", "aria-label": t("s.app.focusMode"), "data-focus-open": "bar", onclick: openFocus }, icon("focus")),
      h("button.ib", { type: "button", "aria-label": t("s.app.search"), "data-tour": "search-mobile", onclick: openPalette }, icon("search")),
    ].filter(Boolean),
  );
}

/** Phone tab bar: the three daily screens, and the full menu. */
function renderTabs(ctx) {
  const you = counts(ctx).you;
  const cur = ctx.route.view;
  const tab = (view, name, label, badge = 0) =>
    h(
      "a.tab",
      { href: ctx.href(view, null, { lane: null, tab: null, agent: null, rigor: null }), dataset: { tab: view }, onclick: () => { setActionFilter(null); toggleSheet(false); }, aria: { current: cur === view ? "page" : null } },
      icon(name),
      h("span", null, label),
      badge ? h("span.n", { "aria-label": t("counts.forYou.n", { n: badge }) }, String(badge)) : null,
    );
  els.tabs.setAttribute("aria-label", t("tabs.label"));
  els.tabs.replaceChildren(
    tab("inbox", "inbox", t("tab.decide"), you),
    tab("overview", "overview", t("nav.overview")),
    tab("analytics", "analytics", t("nav.analytics")),
    h("button.tab", { type: "button", dataset: { tab: "more" }, aria: { expanded: String(els.side.classList.contains("open")), controls: "side" }, onclick: () => toggleSheet() }, icon("menu"), h("span", null, t("tab.more"))),
  );
}

function toggleSheet(force) {
  const open = force ?? !els.side.classList.contains("open");
  if (open && !els.side.classList.contains("open")) els.sheetOpener = document.activeElement?.closest?.("[aria-controls='side']") || null;
  els.side.classList.toggle("open", open);
  els.scrim.classList.toggle("open", open);
  if (open && !isTourOpen()) {
    els.side.setAttribute("role", "dialog");
    els.side.setAttribute("aria-modal", "true");
    els.side.querySelector("a,button")?.focus();
  } else {
    els.side.removeAttribute("role");
    els.side.removeAttribute("aria-modal");
  }
  for (const el of document.querySelectorAll("[aria-controls='side']")) el.setAttribute("aria-expanded", String(open));
}
els.scrim.addEventListener("click", () => toggleSheet(false));

// ---------- theme ----------

const THEME_KEY = "decision-board:theme";
function readStoredTheme() {
  try {
    return localStorage.getItem(THEME_KEY) || "auto";
  } catch {
    return "auto";
  }
}
let themeChoice = readStoredTheme();
function readTheme() {
  return themeChoice;
}
function applyTheme(choice) {
  const dark = choice === "dark" || (choice === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
function setTheme(choice) {
  themeChoice = choice;
  try {
    localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* storage blocked: the choice still applies for this page */
  }
  applyTheme(choice);
  render();
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => readTheme() === "auto" && applyTheme("auto"));
function themeToggle() {
  const cur = readTheme();
  return h(
    "div.theme",
    { role: "group", "aria-label": t("s.app.theme") },
    ["light", "dark", "auto"].map((t) => h("button", { type: "button", "aria-pressed": String(cur === t), onclick: () => setTheme(t) }, translate(getLocale(), `theme.${t}`))),
  );
}

// ---------- handoff: copy the overlay, or open a prefilled GitHub issue ----------

const GITHUB_URL_LIMIT = 7500;
let exportState = null;

function answersText() {
  if (typeof store.exportAnswers !== "function") return null;
  return formatExport(store.exportAnswers());
}

async function copyText(text) {
  try {
    const clip = navigator.clipboard;
    if (!clip || typeof clip.writeText !== "function") return false;
    await clip.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** True when the export would be an empty envelope. */
function nothingToSend() {
  const payload = typeof store.exportAnswers === "function" ? store.exportAnswers() : null;
  return !!payload && !Object.values(payload).some((v) => Array.isArray(v) && v.length);
}

async function sendAnswers() {
  if (!state) return;
  const text = answersText();
  if (text == null) {
    showToast({ text: t("s.app.thisAdapterHasNoAnswer"), isError: true });
    return;
  }
  closeExportDialog(false);
  if (nothingToSend()) {
    announce(t("export.nothing"));
    showToast({ text: t("export.nothing") });
    return;
  }
  if (await copyText(text)) {
    noteChecklist("sent");
    announce(t("s.app.answersCopied"));
    showToast({ text: t("s.app.answersCopied") });
    return;
  }
  noteChecklist("sent");
  announce(t("s.app.clipboardIsnTAvailableAnswers"));
  openExportDialog(text);
}

function openGithubIssue() {
  if (!state) return;
  const payload = typeof store.exportAnswers === "function" ? store.exportAnswers() : null;
  if (!payload) {
    showToast({ text: t("s.app.thisAdapterHasNoAnswer"), isError: true });
    return;
  }
  const text = formatExport(payload);
  const raw = githubNewIssueUrl(state.project?.repo, {
    title: t("s.app.decisionBoardAnswers", { 0: payload.project.id }),
    body: text,
  });
  const href = raw && safeUrl(raw);
  if (!href) {
    showToast({ text: t("s.app.thisBoardHasNoGithub"), isError: true });
    return;
  }
  if (href.length > GITHUB_URL_LIMIT) {
    announce(t("s.app.theExportIsTooLong"));
    showToast({ text: t("s.app.tooLongForAGithub"), isError: true });
    openExportDialog(text);
    return;
  }
  const opened = window.open(href, "_blank", "noopener,noreferrer");
  if (!opened) {
    announce(t("s.app.theBrowserBlockedTheNew"));
    openExportDialog(text);
  }
}

function openExportDialog(text) {
  if (!els.exp) return;
  const returnFocus = document.activeElement;
  const area = h("textarea", {
    readonly: true,
    spellcheck: "false",
    "aria-label": t("s.app.answersForTheAgent"),
    value: text,
  });
  const close = () => closeExportDialog(true);
  const dialog = h(
    "div.pal.export-dialog",
    { role: "dialog", "aria-modal": "true", "aria-labelledby": "export-title" },
    h(
      "div.export-h",
      null,
      h("h2", { id: "export-title" }, t("s.app.sendAnswersToAgent")),
      h("button.btn.ghost", { type: "button", "aria-label": t("s.app.close"), onclick: close }, icon("close")),
    ),
    h("p", null, t("s.app.clipboardIsnTAvailableSelect")),
    area,
    h(
      "div.pal-f",
      null,
      h("button.btn", { type: "button", onclick: () => { area.focus(); area.select(); } }, t("s.app.selectAll")),
    ),
  );
  els.exp.replaceChildren(dialog);
  els.exp.hidden = false;
  els.exp.onclick = (e) => {
    if (e.target === els.exp) close();
  };
  exportState = { returnFocus, area };
  requestAnimationFrame(() => {
    area.focus();
    area.setSelectionRange(0, area.value.length);
    requestAnimationFrame(() => {
      area.scrollTop = 0;
    });
  });
}

function closeExportDialog(restore = true) {
  if (!exportState || !els.exp) return;
  const rf = exportState.returnFocus;
  exportState = null;
  els.exp.hidden = true;
  els.exp.replaceChildren();
  if (restore && rf?.isConnected) rf.focus();
}

// ---------- command palette ----------

let palState = null;

function paletteEntries() {
  const ctx = buildCtx();
  const entries = [
    { type: "action", action: "focus", icon: "focus", id: "Focus", title: t("s.app.focusMode"), hint: "f", hay: "focus mode one item at a time" },
    ...((state?.panels || []).length && !hasModels(state) ? [{ type: "action", action: "reference", icon: "reference", id: "Reference", title: t("s.app.openTheReference"), hint: t("s.app.panels"), hay: "reference panels policy risks plan notes" }] : []),
    ...((state?.goals || []).length ? [{ type: "action", action: "goals", icon: "goals", id: "Goals", title: t("s.app.openTheGoals"), hint: t("s.app.results2"), hay: "goals results targets baseline progress" }] : []),
    ...(hasModels(state) ? [{ type: "action", action: "models", icon: "layers", id: t("nav.models"), title: t("s.app.openTheModelsView"), hint: t("s.app.providers"), hay: "models stack providers usage tokens tiers version reference notes roster routing agents effort modelos proveedores referencia" }] : []),
    ...flattenAgents(agentTree(state, ctx.now)).map((node) => ({
      type: "action",
      action: "agent",
      agentId: node.id,
      icon: "layers",
      id: node.name,
      title: t("s.app.filterByAgent"),
      hint: countLabel(node) || t("s.app.open2"),
      hay: `agent filter ${node.name} ${node.id} ${countLabel(node)}`.toLowerCase(),
    })),
    { type: "action", action: "send", icon: "copy", id: "Copy", title: t("s.app.sendAnswersToAgent"), hint: t("s.app.clipboard"), hay: "send answers to agent export copy clipboard" },
  ];
  if (showIssueLink(state.project)) {
    entries.push({ type: "action", action: "issue", icon: "issue", id: "Issue", title: t("s.app.openAsGithubIssue"), hint: t("s.app.prefilled"), hay: "open as github issue export answers" });
  }
  if (multi) {
    for (const project of projects) {
      const n = youCount(project.state);
      entries.push({
        type: "project",
        projectId: project.id,
        icon: "layers",
        id: project.name,
        title: project.id === mainId ? t("s.app.mainProject") : t("s.app.switchProject"),
        hint: n ? tc("count.needYou", n) : t("s.app.open2"),
        hay: `project switch ${project.name} ${project.id}`.toLowerCase(),
      });
    }
    entries.push({
      type: "action",
      action: "needs",
      icon: "layers",
      id: "Needs",
      title: t("s.app.needsYouAllProjects"),
      hint: t("s.app.across"),
      hay: "needs you all projects",
    });
    if (state.project.id !== mainId) {
      entries.push({
        type: "action",
        action: "main",
        icon: "layers",
        id: "Main",
        title: t("s.app.setAsMain", { 0: state.project.name }),
        hint: t("s.app.remember"),
        hay: "set as main project",
      });
    }
  }
  const sources = multi ? projects : [{ id: state.project.id, name: state.project.name, state }];
  for (const project of sources) {
    for (const it of project.state.items) {
      entries.push({
        type: "item",
        projectId: project.id,
        projectName: project.name,
        item: it,
        id: it.id,
        title: it.title,
        hay: `${it.id} ${it.title} ${it.summary || ""} ${it.lane} ${project.name}`.toLowerCase(),
        turn: turn(it, project.state),
        ctx,
      });
    }
  }
  const seen = new Set();
  for (const project of sources) {
    for (const it of project.state.items) {
      for (const l of it.links || []) {
        const label = linkLabel(l);
        const iconType = l.type === "pr" || l.type === "issue" || l.type === "linear" ? l.type : "link";
        const k = `${project.id}-${iconType}-${l.number ?? l.url ?? label}`;
        if (seen.has(k)) continue;
        seen.add(k);
        entries.push({ type: iconType, projectId: project.id, item: it, id: label, title: l.title || label, state: l.state || "", hay: `${label} ${l.number ?? ""} ${l.title || ""} ${l.url || ""} ${l.state || ""} ${project.name} ${l.type || ""}`.toLowerCase(), ctx });
      }
    }
  }
  return entries;
}

function openPalette() {
  if (!state) return;
  closeProj(false);
  closeKeys(false);
  closeExportDialog(false);
  toggleSheet(false);
  const returnFocus = document.activeElement;
  const all = paletteEntries();
  const input = h("input", {
    type: "text",
    role: "combobox",
    "aria-expanded": "true",
    "aria-controls": "pal-list",
    "aria-autocomplete": "list",
    "aria-label": t("s.app.searchItemsIssuesAndPull"),
    placeholder: t("s.app.searchItemsIssuesAndPull"),
    autocomplete: "off",
    spellcheck: "false",
  });
  const list = h("ul", { id: "pal-list", role: "listbox", "aria-label": t("s.app.results") });
  palState = { all, results: [], index: 0, input, list, returnFocus };

  const dialog = h(
    "div.pal",
    { role: "dialog", "aria-modal": "true", "aria-label": t("s.app.search") },
    h("div.pal-in", null, icon("search"), input, h("kbd", null, "Esc")),
    list,
    h("div.pal-f", { "aria-hidden": "true" }, h("span", null, h("kbd", null, "↑↓"), t("s.app.move")), h("span", null, h("kbd", null, "Enter"), t("s.app.open")), h("span", null, h("kbd", null, "Esc"), t("s.app.close2"))),
  );
  els.pal.replaceChildren(dialog);
  els.pal.hidden = false;
  els.pal.onclick = (e) => e.target === els.pal && closePalette();
  input.addEventListener("input", () => filterPalette());
  input.addEventListener("keydown", paletteKey);
  filterPalette();
  input.focus();
}

function filterPalette() {
  const q = palState.input.value.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  let results;
  if (!terms.length) {
    const rank = { you: 0, waiting: 1, resolved: 2 };
    const actions = palState.all.filter((e) => e.type === "action");
    const projectRows = palState.all.filter((e) => e.type === "project");
    const items = palState.all.filter((e) => e.type === "item" && e.item.sprint === projects.find((p) => p.id === e.projectId)?.state?.currentSprint).sort((a, b) => rank[a.turn] - rank[b.turn] || String(a.projectName || "").localeCompare(b.projectName || ""));
    results = [...actions.filter((e) => e.action !== "agent"), ...projectRows, ...items];
  } else {
    results = palState.all.filter((e) => terms.every((t) => e.hay.includes(t.replace(/^#/, "#"))));
  }
  palState.results = results.slice(0, 40);
  if (!terms.length) {
    const lead = palState.results.filter((e) => e.type === "action" || e.type === "project").length;
    palState.index = lead < palState.results.length ? lead : 0;
  } else {
    palState.index = 0;
  }
  drawPalette();
}

function drawPalette() {
  const { results, list, input } = palState;
  const rows = [];
  let lastGroup = null;
  results.forEach((e, i) => {
    const group = e.type === "action" ? t("s.app.actions") : e.type === "project" ? t("s.app.projects") : e.type === "item" ? t("s.app.items") : t("s.app.issuesAndPullRequests");
    if (group !== lastGroup) {
      rows.push(h("li.pgh", { role: "presentation" }, group));
      lastGroup = group;
    }
    rows.push(
      h(
        "li",
        { id: `pal-${i}`, role: "option", "aria-selected": String(i === palState.index), onclick: () => choose(i), onmousemove: () => i !== palState.index && ((palState.index = i), drawPalette()) },
        icon(e.type === "action" || e.type === "project" ? e.icon : e.type === "item" ? (e.item.kind === "confirm" ? "confirm" : e.item.kind === "decision" ? "decision" : "you") : e.type),
        h("span.id.mono", null, e.id),
        h("span.tt", null, e.title),
        h("span.kind", null, e.type === "action" || e.type === "project" ? e.hint : e.type === "item" ? (multi ? e.projectName : e.turn === "you" ? t("act.needsYou") : e.turn === "waiting" ? t("act.agent") : t("act.resolved")) : `${linkStateLabel(e.state)} · ${e.item.id}`),
      ),
    );
  });
  if (!results.length) rows.push(h("li.pgh", { role: "presentation" }, t("s.app.noMatchesTryAnId")));
  list.replaceChildren(...rows);
  input.setAttribute("aria-activedescendant", results.length ? `pal-${palState.index}` : "");
  document.getElementById(`pal-${palState.index}`)?.scrollIntoView({ block: "nearest" });
}

function paletteKey(e) {
  const n = palState.results.length;
  if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
    e.preventDefault();
    if (n) palState.index = (palState.index + 1) % n;
    drawPalette();
  } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
    e.preventDefault();
    if (n) palState.index = (palState.index - 1 + n) % n;
    drawPalette();
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (n) choose(palState.index);
  } else if (e.key === "Escape") {
    e.preventDefault();
    closePalette(true);
  } else if (e.key === "Tab") {
    e.preventDefault();
  }
}

function choose(i) {
  const e = palState.results[i];
  closePalette(false);
  if (!e) return;
  if (e.type === "project") {
    location.hash = projectEntryHash(projects.find((p) => p.id === e.projectId));
    return;
  }
  if (e.type === "action") {
    if (e.action === "focus") openFocus();
    else if (e.action === "reference" || e.action === "goals") location.hash = buildCtx().href(e.action, null, { lane: null, tab: null, agent: null, rigor: null });
    else if (e.action === "models") location.hash = buildCtx().href("models", null, { lane: null, tab: null, agent: null });
    else if (e.action === "agent") location.hash = buildCtx().href("inbox", null, { agent: e.agentId, lane: null, tab: null });
    else if (e.action === "issue") openGithubIssue();
    else if (e.action === "needs") location.hash = formatProjectHash({ multi, projectId: state.project.id, view: "needs" });
    else if (e.action === "main") setMain(state.project.id);
    else sendAnswers();
    return;
  }
  const ctx = buildCtx();
  const target = e.projectId && e.projectId !== ctx.route.projectId
    ? ctx.projectHref(e.projectId, "inbox", e.item.id, { sprint: sprintParamFor(projects.find((p) => p.id === e.projectId)?.state, e.item.sprint), tab: null, lane: null })
    : ctx.itemHref(e.item);
  pendingFocus = "detail";
  if (location.hash === target) {
    prevRoute = null; // force the arrival highlight
    render();
  } else location.hash = target;
}

function closePalette(restore = true) {
  if (!palState) return;
  els.pal.hidden = true;
  els.pal.replaceChildren();
  const rf = palState.returnFocus;
  palState = null;
  if (restore && rf?.isConnected) rf.focus();
}

// ---------- focus mode ----------

let focusSession = null;

function focusHost() {
  let host = document.getElementById("focus");
  if (!host) {
    host = document.createElement("div");
    host.id = "focus";
    host.hidden = true;
    document.body.append(host);
  }
  return host;
}

function irreversibleStep(text) {
  const t = String(text || "").trim();
  if (!t || t === "—" || t === "-") return false;
  return !/^(?:nothing|nada)\b/i.test(t);
}

function focusPosition() {
  const now = nowFor(state);
  const queue = pendingItems(state, now);
  if (!queue.length) return { mode: "empty", queue, index: 0, total: 0, item: null };
  if (focusSession?.passed) return { mode: "pass", queue, index: queue.length, total: queue.length, item: null };
  let index = queue.findIndex((it) => it.id === focusSession?.cursor);
  if (index < 0) index = 0;
  focusSession.cursor = queue[index].id;
  return { mode: "item", queue, index, total: queue.length, item: queue[index] };
}

function rememberNext() {
  const pos = focusPosition();
  if (pos.mode !== "item") return;
  const next = pos.queue[pos.index + 1];
  focusSession.armed = false;
  focusSession.showSame = false;
  if (next) {
    focusSession.cursor = next.id;
    focusSession.passed = false;
  } else focusSession.passed = true;
}

function focusUndo(itemId, label) {
  return () => {
    const eventId = store.lastCommitted();
    return eventId ? { eventId, itemId, label } : null;
  };
}

function openFocus() {
  if (!state || isTourOpen()) return;
  closePalette(false);
  closeKeys(false);
  closeExportDialog(false);
  closeProj(false);
  toggleSheet(false);
  focusSession = { cursor: null, passed: false, armed: false, returnFocus: document.activeElement };
  render();
  announce(t("s.app.focusMode"));
}

function closeFocus(restore = true) {
  if (!focusSession) return;
  const rf = focusSession.returnFocus;
  focusSession = null;
  render();
  if (restore && rf?.isConnected) rf.focus();
}

function moveFocus(delta) {
  const pos = focusPosition();
  if (!pos.queue.length) return;
  if (pos.mode !== "item") {
    if (delta < 0) {
      focusSession.passed = false;
      focusSession.cursor = pos.queue[pos.queue.length - 1].id;
      focusSession.armed = false;
      render();
    }
    return;
  }
  const next = pos.index + delta;
  focusSession.armed = false;
  focusSession.showSame = false;
  if (next >= pos.queue.length) {
    focusSession.passed = true;
  } else if (next >= 0) {
    focusSession.passed = false;
    focusSession.cursor = pos.queue[next].id;
  }
  render();
}

function focusChoose(n) {
  const pos = focusPosition();
  const it = pos.item;
  if (!it || it.kind !== "decision") return;
  const q = openQuestionFor(it, state);
  const opt = q?.options?.[n - 1];
  if (!opt) return;
  rememberNext();
  const ctx = buildCtx();
  armSound();
  ctx.act(async () => {
    await store.answer(q.id, opt.id, "");
  }, t("s.app.answered", { 0: it.id }), null, focusUndo(it.id, `answer ${opt.id}`));
}

function confirmInFocus() {
  const pos = focusPosition();
  const it = pos.item;
  if (!it) return;
  if (it.kind === "task") {
    if (it.confirm) return;
    rememberNext();
    const ctx = buildCtx();
    ctx.act(async () => {
      await store.setStatus(it.id, "done");
    }, t("s.app.markedDone", { 0: it.id }), null, focusUndo(it.id, "marked done"));
    return;
  }
  if (it.kind !== "confirm") return;
  const cs = confirmation(it, state);
  if (!cs.pkg || cs.state === "none" || cs.state === "valid") return;
  if (irreversibleStep(cs.pkg.irreversible) && !focusSession.armed) {
    focusSession.armed = true;
    render();
    return;
  }
  rememberNext();
  const ctx = buildCtx();
  armSound();
  ctx.act(async () => {
    await store.confirm(it.id, cs.pkg.object);
    playSound("confirm");
  }, t("s.app.confirmed", { 0: it.id }), null, focusUndo(it.id, "confirmation"));
}

function focusAccept() {
  const pos = focusPosition();
  const it = pos.item;
  const target = it && acceptTarget(it, state);
  if (!target) return;
  if (target.kind === "answer") {
    rememberNext();
    const ctx = buildCtx();
    ctx.act(async () => {
      await store.answer(target.questionId, target.choice, "");
    }, t("s.app.answered", { 0: it.id }), null, focusUndo(it.id, `answer ${target.choice}`));
    return;
  }
  confirmInFocus();
}

function renderFocus(ctx) {
  const host = focusHost();
  if (!focusSession || !state) {
    host.hidden = true;
    host.replaceChildren();
    document.body.classList.remove("focus-on");
    return;
  }
  const pos = focusPosition();
  const panel = focusPanel(ctx, pos, focusSession, {
    close: () => closeFocus(true),
    skip: () => moveFocus(1),
    restart: () => {
      focusSession.passed = false;
      focusSession.armed = false;
      focusSession.showSame = false;
      focusSession.cursor = pendingItems(state, nowFor(state))[0]?.id || null;
      render();
    },
    choose: focusChoose,
    confirm: confirmInFocus,
    accept: focusAccept,
    toggleDiff: () => {
      focusSession.showSame = !focusSession.showSame;
      render();
    },
  });
  host.hidden = false;
  document.body.classList.add("focus-on");
  host.replaceChildren(panel);
  host.onclick = (e) => {
    if (e.target === host) closeFocus(true);
  };
  panel.focus();
}

function handleFocusKey(e) {
  const key = e.key;
  if (key === "Escape") {
    e.preventDefault();
    if (focusSession.armed) {
      focusSession.armed = false;
      render();
      return;
    }
    closeFocus(true);
    return;
  }
  if (key === "f") {
    e.preventDefault();
    closeFocus(true);
    return;
  }
  if (key === "j" || key === "ArrowDown" || key === "ArrowRight") {
    e.preventDefault();
    moveFocus(1);
    return;
  }
  if (key === "k" || key === "ArrowUp" || key === "ArrowLeft") {
    e.preventDefault();
    moveFocus(-1);
    return;
  }
  if (key === "s") {
    e.preventDefault();
    moveFocus(1);
    return;
  }
  if (key === "1" || key === "2" || key === "3") {
    e.preventDefault();
    focusChoose(Number(key));
    return;
  }
  if (key === "y") {
    e.preventDefault();
    confirmInFocus();
    return;
  }
  if (key === "Enter" && e.target?.closest?.("button, a, select, textarea, input, summary")) return;
  if (key === "Enter" || key === "a") {
    e.preventDefault();
    focusAccept();
  }
}

function trapFocus(e, root = document.getElementById("focus")) {
  if (!root) return;
  const items = [...root.querySelectorAll("button, a[href], select, textarea, input")].filter((el) => !el.disabled && el.getClientRects().length);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || !root.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !root.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}

// ---------- keyboard cheat sheet ----------

function keyRows() {
  const rows = [
    [t("s.app.kOrCtrlK"), t("s.app.search")],
    ["/", t("s.app.search")],
    ["f", t("s.app.focusMode")],
    ["1  2  3", t("s.app.pickAnOptionInFocus")],
    ["y", t("s.app.confirmInFocus")],
    ["Enter", t("s.app.acceptTheRecommendation")],
    ["s", t("s.app.skipInFocus")],
  ];
  if (multi) rows.push(["p", t("s.app.projects")]);
  rows.push(["j  k", t("s.app.nextAndPreviousItem")], ["Enter", t("s.app.openTheSelectedItem")], ["c", t("s.app.focusConfirmAsIs")], ["?", t("s.app.thisSheet")], ["Esc", t("s.app.close")]);
  return rows;
}

let keysState = null;

function openKeys() {
  if (keysState || palState || exportState || projState || focusSession || isTourOpen() || !state) return;
  const returnFocus = document.activeElement;
  const scrim = h(
    "div.pal-scrim",
    { id: "keys" },
    h(
      "div.pal.keys",
      { role: "dialog", "aria-modal": "true", "aria-labelledby": "keys-title" },
      h(
        "div.export-h",
        null,
        h("h2", { id: "keys-title" }, t("s.app.keyboard")),
        h("button.btn.ghost", { type: "button", onclick: () => closeKeys(true) }, t("s.app.close")),
      ),
      h("ul.keys-list", null, keyRows().map(([key, what]) => h("li", null, h("kbd", null, key), h("span", null, what)))),
      h("p.sub", { style: "margin:0;padding:0 16px 14px" }, t("s.app.shortcutsStayQuietWhileYou")),
    ),
  );
  scrim.addEventListener("click", (e) => {
    if (e.target === scrim) closeKeys(true);
  });
  document.body.append(scrim);
  keysState = { returnFocus };
  scrim.querySelector("button")?.focus();
}

function closeKeys(restore = true) {
  if (!keysState) return;
  const rf = keysState.returnFocus;
  keysState = null;
  document.getElementById("keys")?.remove();
  if (restore && rf?.isConnected) rf.focus();
}

// ---------- keyboard ----------

function typing(el) {
  return el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Tab" && exportState) return trapFocus(e, els.exp);
  if (isTourOpen()) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    closeKeys(false);
    palState ? closePalette() : openPalette();
    return;
  }
  if (palState) return;
  if (focusSession) {
    if (e.key === "Tab") {
      trapFocus(e);
      return;
    }
    if (!typing(e.target)) handleFocusKey(e);
    return;
  }
  if (e.key === "Escape") {
    if (exportState) {
      e.preventDefault();
      closeExportDialog(true);
      return;
    }
    if (projState) {
      e.preventDefault();
      closeProj(true);
      return;
    }
    if (keysState) {
      e.preventDefault();
      closeKeys(true);
      return;
    }
    if (els.side.classList.contains("open")) {
      toggleSheet(false);
      (els.sheetOpener?.isConnected ? els.sheetOpener : els.mbar.querySelector("[aria-controls='side']"))?.focus();
    }
    return;
  }
  if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "?") {
    e.preventDefault();
    if (exportState) return;
    keysState ? closeKeys(true) : openKeys();
    return;
  }
  if (e.key === "/") {
    e.preventDefault();
    openPalette();
    return;
  }
  if (e.key === "f") {
    e.preventDefault();
    if (exportState || projState) return;
    openFocus();
    return;
  }
  if (e.key === "a") {
    const accept = document.querySelector("[data-accept]");
    if (accept) {
      e.preventDefault();
      accept.click();
      return;
    }
  }
  if (e.key === "p" && multi) {
    e.preventDefault();
    if (exportState) return;
    projState ? closeProj(true) : toggleProj(switchAnchor());
    return;
  }
  if (projState || exportState) return;
  const route = parseRoute();
  if (route.view !== "inbox" || !state) return;
  const ctx = buildCtx();
  const order = inboxGroups(ctx).flatMap((g) => g.items);
  const sel = selectedItem(ctx);
  const idx = sel ? order.findIndex((i) => i.id === sel.id) : -1;

  if (e.key === "j" || e.key === "k") {
    e.preventDefault();
    const next = order[Math.max(0, Math.min(order.length - 1, idx + (e.key === "j" ? 1 : -1)))];
    if (!next) return;
    navSource = "list";
    pendingFocus = "list";
    const target = ctx.href("inbox", next.id, {});
    if (location.hash === target) render();
    else location.hash = target;
  } else if (e.key === "Enter" && sel && (e.target === document.body || e.target.classList?.contains("item") || e.target === els.main)) {
    e.preventDefault();
    const id = e.target.classList?.contains("item") ? e.target.dataset.id : sel.id;
    const target = ctx.href("inbox", id, {});
    pendingFocus = "detail";
    navSource = "list";
    if (location.hash === target) render();
    else location.hash = target;
  } else if (e.key === "c") {
    e.preventDefault();
    focusConfirm();
  }
});

// ---------- projects ----------

let projState = null;
let colorEdit = null;

function switchAnchor() {
  const nodes = [...document.querySelectorAll("[data-proj-switch]")];
  return nodes.find((node) => node.getClientRects().length) || nodes[0] || null;
}

function setMain(id) {
  const project = projects.find((p) => p.id === id);
  if (!project) return;
  writeLastProject(id);
  mainId = id;
  closeProj(false);
  announce(t("project.isMain", { name: project.name }));
  render();
}

function toggleProj(anchor) {
  if (!multi) return;
  if (projState) closeProj(true);
  else openProj(anchor || switchAnchor());
}

function applyProjectColor(id, value) {
  const returnFocus = projState?.returnFocus;
  const anchor = projState?.anchor;
  writeProjectColor(id, value);
  render();
  colorEdit = id;
  const next = (anchor?.isConnected && anchor) || switchAnchor();
  if (next) openProj(next);
  if (projState && returnFocus) projState.returnFocus = returnFocus;
}

function repaintProj() {
  const anchor = (projState?.anchor?.isConnected && projState.anchor) || switchAnchor();
  const saved = colorEdit;
  const returnFocus = projState?.returnFocus;
  document.removeEventListener("pointerdown", projPointer, true);
  document.getElementById("proj-pop")?.remove();
  projState = null;
  colorEdit = saved;
  if (anchor) openProj(anchor);
  if (projState && returnFocus) projState.returnFocus = returnFocus;
}

function colorSwatches(project) {
  const accent = accentFor(project.id);
  return h(
    "div.swatches",
    { role: "group", "aria-label": t("s.app.colorsFor", { 0: project.name }) },
    PROJECT_PALETTE.map((hex) =>
      h("button.swatch", {
        type: "button",
        "aria-label": hex,
        "aria-pressed": accent === hex ? "true" : "false",
        style: { background: hex },
        onclick: (e) => {
          e.stopPropagation();
          applyProjectColor(project.id, hex);
        },
      }),
    ),
    h(
      "button.proj-set",
      {
        type: "button",
        onclick: (e) => {
          e.stopPropagation();
          applyProjectColor(project.id, "");
        },
      },
      t("s.app.useTheBoardColor"),
    ),
  );
}

function openProj(anchor) {
  if (!multi || !anchor || projState || !state) return;
  closeKeys(false);
  closePalette(false);
  closeExportDialog(false);
  const returnFocus = document.activeElement;
  const rows = projects.map((project) => {
    const n = youCount(project.state);
    const open = colorEdit === project.id;
    return h(
      "div.proj-item",
      null,
      h(
        "div.proj-line",
        null,
        h(
          "button.proj-row",
          {
            type: "button",
            "aria-current": project.id === state.project.id ? "true" : null,
            onclick: () => {
              closeProj(false);
              const next = projectEntryHash(project);
              if (location.hash === next) render();
              else location.hash = next;
            },
          },
          h("span.logo", { "aria-hidden": "true" }, projectMark(project.name)),
          h("span.nm", null, project.name),
          project.id === mainId ? h("span.main", null, t("proj.main")) : null,
          h("span.n" + (n ? ".hot" : ""), { "aria-label": t("s.app.needYou", { 0: n }) }, String(n)),
        ),
        h(
          "button.proj-tint",
          {
            type: "button",
            "aria-label": t("s.app.pickAColorFor", { 0: project.name }),
            "aria-expanded": open ? "true" : "false",
            onclick: (e) => {
              e.stopPropagation();
              colorEdit = open ? null : project.id;
              repaintProj();
            },
          },
          projectDot(accentFor(project.id)),
        ),
      ),
      open ? colorSwatches(project) : null,
    );
  });
  const set = state.project.id === mainId
    ? h("p.proj-note", null, t("proj.isMain"))
    : h("button.proj-set", { type: "button", onclick: () => setMain(state.project.id) }, t("proj.setMain"));
  const add = h(
    "button.proj-add",
    {
      type: "button",
      dataset: { projAdd: "" },
      onclick: () => {
        closeProj(false);
        pendingFocus = "add-project";
        location.hash = formatProjectHash({ multi, projectId: state.project.id, view: "settings" });
      },
    },
    t("proj.add"),
  );
  const pop = h("div.proj-pop", { id: "proj-pop", role: "dialog", "aria-label": t("s.app.projects") }, ...rows, set, add);
  document.body.append(pop);
  const rect = anchor.getBoundingClientRect();
  const maxWidth = Math.max(160, window.innerWidth - 16);
  let width = Math.min(rect.width, maxWidth);
  if (width < 220) width = Math.min(260, maxWidth);
  if (colorEdit) width = Math.min(Math.max(width, 260), maxWidth);
  let left = rect.left;
  if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - 8 - width);
  let top = rect.bottom + 6;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  pop.style.width = `${width}px`;
  const box = pop.getBoundingClientRect();
  if (box.bottom > window.innerHeight - 8) pop.style.top = `${Math.max(8, rect.top - box.height - 6)}px`;
  projState = { anchor, returnFocus };
  for (const el of document.querySelectorAll("[data-proj-switch]")) el.setAttribute("aria-expanded", "true");
  pop.addEventListener("keydown", projKey);
  document.addEventListener("pointerdown", projPointer, true);
  pop.querySelector("[aria-current='true']")?.focus();
}

function projKey(e) {
  const pop = document.getElementById("proj-pop");
  const buttons = [...(pop?.querySelectorAll("button") || [])];
  const i = buttons.indexOf(document.activeElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!buttons.length) return;
    const next = e.key === "ArrowDown" ? (i + 1) % buttons.length : (i - 1 + buttons.length) % buttons.length;
    buttons[next]?.focus();
  } else if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeProj(true);
  }
}

function projPointer(e) {
  if (!projState) return;
  if (e.target.closest?.("#proj-pop") || e.target.closest?.("[data-proj-switch]")) return;
  closeProj(false);
}

function closeProj(restore = false) {
  if (!projState) return;
  const rf = projState.returnFocus;
  projState = null;
  colorEdit = null;
  document.removeEventListener("pointerdown", projPointer, true);
  document.getElementById("proj-pop")?.remove();
  for (const el of document.querySelectorAll("[data-proj-switch]")) el.setAttribute("aria-expanded", "false");
  if (restore && rf?.isConnected) rf.focus();
}

// ---------- boot ----------

$("#skip").addEventListener("click", () => els.main.focus());
window.addEventListener("hashchange", () => {
  toggleSheet(false);
  render();
});
bindTour({
  ctx: () => buildCtx(),
  sheet: toggleSheet,
  announce,
  closePalette: () => closePalette(false),
  closeKeys: () => closeKeys(false),
  focusMain: () => els.main.focus(),
  onFinish: () => {
    writeRemoteOnboarded(window.claude);
  },
});
applyTheme(readTheme());

function showLoadError(err) {
  const hint = err.inline
    ? t("s.app.theBoardJsonIsIn")
    : t("s.app.serveTheFolderOverHttp");
  els.main.replaceChildren(
    h("div.set", null, h("h2", null, t("s.app.couldNotLoadTheBoard2")), h("p", null, err.message || t("s.app.couldNotLoadTheBoard")), h("p.sub", null, hint)),
  );
}

async function boot() {
  let found;
  try {
    found = await discoverBoards(document, location);
  } catch (err) {
    showLoadError(err);
    return;
  }
  const opened = [];
  try {
    const loaded = await Promise.all(
      found.boards.map(async (entry) => {
        const next = createLocalStore(entry.sources ? { sources: entry.sources } : entry.text != null ? { boardText: entry.text } : { url: entry.url });
        const boardState = await next.load();
        return { entry, next, boardState };
      }),
    );
    for (const { entry, next, boardState } of loaded) {
      const id = boardState.project?.id;
      if (!id || opened.some((p) => p.id === id)) continue;
      const rec = { id, name: boardState.project?.name || entry.name || id, indexColor: entry.color || "", store: next, state: boardState };
      next.subscribe((value) => {
        rec.state = value;
        if (!booted) return;
        if (rec.id === live?.projectId || live?.view === "needs") render();
      });
      opened.push(rec);
    }
  } catch (err) {
    showLoadError(err);
    return;
  }
  if (!opened.length) {
    showLoadError(Object.assign(new Error(t("s.app.noBoardLoaded")), { inline: false }));
    return;
  }
  projects = opened;
  multi = projects.length > 1;
  mainId = chooseMain(projects.map((p) => p.id), readLastProject());
  booted = true;
  setInterval(() => {
    if (state) refreshRelTimes(document, nowFor(state), getLocale());
  }, 60000);
  restoreSprintChoice();
  render();
  syncPings();
  maybeStartTour();
  startDbSync();
}

/**
 * Show the tour only to someone who has not finished or skipped it. The
 * browser flags answer at once; inside a claude.ai artifact, where they do not
 * survive a reload, the per-person database flag is checked first.
 */
async function maybeStartTour() {
  if (isOnboarded()) return;
  if (await readRemoteOnboarded(window.claude)) {
    setOnboarded();
    return;
  }
  if (!isOnboarded() && !isTourOpen()) startTour();
}

/** The host channel the entries take besides the export (transport.js), or null. */
let transport = null;
const localProbes = new Map();

/**
 * Answer channels, in order: the host channel from transport.js (artifact db,
 * ChatGPT, GitHub), then the local inbox (scripts/inbox-server.mjs on
 * 127.0.0.1), then the export. The local inbox also takes an entry when the
 * host channel's write fails. Never blocks first paint; a failed probe is silent.
 */
async function startDbSync() {
  transport = await connectTransport({ win: window, storage: browserStorage(), projects: projects.map((p) => ({ ...(p.state?.project || {}), id: p.id })) });
  const bridge = window.claude || window.openai;
  for (const project of projects) {
    const cfg = localInboxConfig(project.state);
    project.localPort = cfg.port;
    if (!shouldProbe(cfg, { loc: location, bridge, hasToken: Boolean(readLocalToken(cfg.port)) })) {
      project.localUp = false;
      continue;
    }
    if (!localProbes.has(cfg.port)) localProbes.set(cfg.port, probeLocalInbox({ port: cfg.port }));
    project.localUp = await localProbes.get(cfg.port);
  }
  attachTransports();
}

function attachTransports() {
  for (const project of projects) {
    const list = [];
    if (transport) {
      try {
        const primary = transport.forProject({ ...(project.state?.project || {}), id: project.id });
        if (primary) list.push(Object.assign(primary, { name: transport.name }));
      } catch {
        /* the local inbox and the export still work */
      }
    }
    const token = project.localUp ? readLocalToken(project.localPort) : null;
    project.localNeedsToken = Boolean(project.localUp && !token);
    if (token) {
      list.push(
        createLocalInboxSync({
          port: project.localPort,
          token,
          projectId: project.id,
          onUnauthorized: () => {
            writeLocalToken(project.localPort, null);
            project.localNeedsToken = true;
            project.transports = (project.transports || []).filter((name) => name !== "local");
            render();
          },
        }),
      );
    }
    if (typeof project.stopEntry === "function") project.stopEntry();
    project.stopEntry = null;
    const linkSync = list.find((s) => s.name === "github-link");
    if (linkSync) project.stopEntry = linkSync.onEntry((doc) => openEntryLink(linkSync.cfg, doc));
    if (typeof project.stopAcks === "function") project.stopAcks();
    project.stopAcks = null;
    if (typeof project.stopStatuses === "function") project.stopStatuses();
    project.stopStatuses = null;
    if (typeof project.stopRevocations === "function") project.stopRevocations();
    project.stopRevocations = null;
    project.transports = list.map((s) => s.name);
    const sync = chainSyncs(list);
    project.store.setSync(sync);
    if (!sync) continue;
    project.acks ||= new Map();
    try {
      project.stopRevocations = sync.onRevocations?.((list) => {
        project.store.mergeRemoteRevocations(list).catch(() => {});
      });
      project.stopStatuses = sync.onStatuses?.((list) => {
        project.store.mergeRemoteStatuses(list).catch(() => {});
      });
    } catch {
      /* marks stay local; writes still go out */
    }
    try {
      project.stopAcks = sync.onAcks((map) => {
        project.acks = map;
        project.store.mergeStatusAcks(map).catch(() => {});
        if (project.id === live?.projectId) render();
      });
    } catch {
      /* acks stay hidden; writes still go out */
    }
  }
  render();
}

/** Ask once for the token the inbox server printed; it stays in this browser's localStorage. */
function connectLocalInbox(project) {
  let value = null;
  try {
    value = window.prompt(t("s.app.pasteTheTokenThatNode", { 0: project.localPort }));
  } catch {
    value = null;
  }
  if (!value || !value.trim()) return;
  writeLocalToken(project.localPort, value.trim());
  attachTransports();
}

const seenBlocking = new Map();
let pingTimer = null;

function requestPingPermission() {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return;
  Notification.requestPermission().catch(() => {});
}

function syncPings() {
  if (pingTimer) clearInterval(pingTimer);
  pingTimer = null;
  const pref = readPings();
  if (!pref.on) return;
  for (const project of projects) seenBlocking.set(project.id, new Set(blockingItems(project.state).map((item) => item.id)));
  pingTimer = setInterval(tickPings, pref.seconds * 1000);
}

async function tickPings() {
  if (!readPings().on) return;
  for (const project of projects) {
    if (!project.store.canFetch?.()) continue;
    let next;
    try {
      next = await project.store.reload();
    } catch {
      continue;
    }
    const ids = new Set(blockingItems(next).map((item) => item.id));
    const prev = seenBlocking.get(project.id) || new Set();
    const fresh = [...ids].filter((id) => !prev.has(id));
    seenBlocking.set(project.id, ids);
    if (!fresh.length) continue;
    const item = next.items.find((entry) => entry.id === fresh[0]);
    const count = fresh.length;
    const title = tc("count.newBlocking", count);
    const body = item ? `${item.id} · ${item.title}` : project.name;
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(title, { body });
      } catch {
        /* the host refused the notification */
      }
    }
    if (project.id === live?.projectId || live?.view === "needs") render();
  }
}

boot();
