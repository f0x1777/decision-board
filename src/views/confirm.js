import { h } from "../h.js";
import { t } from "../i18n.js";
import { apiConfig, canonicalLink } from "../sameorigin.js";
import { ARM_MS, artClock, confirmDocument, confirmOf, sendConfirmation } from "../confirmbtn.js";

// Sent confirmations survive a redraw and a reload: the button stays disabled for the same card and object.
const sent = new Map();
const hash = (text) => [...text].reduce((h32, ch) => (Math.imul(h32, 31) + ch.charCodeAt(0)) | 0, 7).toString(36);
const objKey = (it) => `${it.id}\0${confirmOf(it)?.pkg}\0${confirmOf(it)?.object}`;
const storeKey = (projectId, it) => `db-confirm-sent:${projectId}:${it.id}:${confirmOf(it)?.pkg}:${hash(confirmOf(it)?.object || "")}`;

function readSent(projectId, it) {
  if (sent.has(objKey(it))) return sent.get(objKey(it));
  try {
    const raw = globalThis.localStorage?.getItem(storeKey(projectId, it));
    if (raw) return { at: raw };
  } catch {
    /* storage blocked */
  }
  return null;
}

/** "Confirmá en <host>": opens the same card on the host that accepts writes. */
function canonicalAnchor(link, it) {
  return h("a.btn.sig", { href: link.url, rel: "noopener", dataset: { confirmCanonical: it.id } }, t("confirm.canonical", { host: link.host }));
}

/**
 * The "Confirmar" control. Press once: it arms and reads "Reconfirmar" for four seconds. Press again: it sends.
 * Keyboard: Enter or Space twice. States: idle | armed | sending | sent | error. Returns null without a valid
 * `confirm` or without a same-origin API to send to.
 */
export function confirmButton(it, ctx, { alternatives = false, fetchImpl, now = () => new Date() } = {}) {
  const c = confirmOf(it);
  if (!c) return null;
  const project = ctx?.state?.project;
  const api = apiConfig(project);
  if (!api) return h("span.sub", { dataset: { confirmNoApi: "" } }, t("confirm.noApi"));
  const away = canonicalLink(api, ctx?.location || globalThis.location, ctx?.itemHref ? ctx.itemHref(it) : globalThis.location?.hash || "");
  if (away) return canonicalAnchor(away, it);
  let state = "idle";
  let timer = null;
  let detail = "";
  let wrongHost = false;
  const canonicalHost = api.canonical ? new URL(api.canonical).host : "";
  const canonicalHref = api.canonical ? new URL(api.canonical).href + (ctx?.itemHref ? ctx.itemHref(it) : "") : "";
  const prior = readSent(project?.id, it);
  if (prior) {
    state = "sent";
    detail = prior.at;
  }
  const status = h("span.sub.confirm-status", { role: "status", "aria-live": "polite", dataset: { confirmStatus: "" } });
  const btn = h("button.btn.sig", { type: "button", dataset: { confirmBtn: it.id, confirmPkg: c.pkg } });
  const canReply = alternatives && it.kind === "task" && !ctx.readOnly && ctx.store?.decide;
  const alternativesBox = canReply ? h("div.confirm-alternatives") : null;
  const controls = h("div.confirm-actions", null, btn, alternativesBox);
  const scope = alternatives ? h("details.confirm-scope", null,
    h("summary", null, t("confirm.scope")), h("p", null, c.object)) : null;
  const root = h("div.confirm-ctl", { dataset: { confirmState: state } }, controls, status, scope);
  // These are ordinary decisions. Never create a confirmation, mark the task
  // complete or keep the two-press button armed while editing a response.
  function compose(choice) {
    if (state === "sending" || state === "sent") return;
    clearTimeout(timer);
    state = "idle";
    paint();
    btn.disabled = true;
    const changes = choice === "request_changes";
    const label = changes ? t("confirm.reason") : t("confirm.optional");
    const reason = h("textarea", { required: changes, maxLength: 2000, rows: 3, "aria-label": label });
    const submit = h("button.btn", { type: "submit", dataset: { holdSend: "" } }, t("confirm.reply"));
    const cancel = h("button.btn", { type: "button", onclick: () => {
      form.remove();
      paint();
      alternativesBox.querySelector("[data-hold-choice=" + choice + "]").focus();
    } }, t("confirm.cancel"));
    const form = h("form.confirm-response", { onsubmit: async (event) => {
      event.preventDefault();
      if (submit.disabled || (changes && !reason.value.trim())) return reason.focus();
      submit.disabled = cancel.disabled = true;
      await ctx.act(() => ctx.store.decide(it.id, choice, reason.value.trim()), t("confirm.saved"));
      submit.disabled = cancel.disabled = false;
    } }, h("label", null, label, reason), h("div.confirm-actions", null, submit, cancel));
    alternativesBox.hidden = true;
    root.append(form);
    reason.focus();
  }
  if (canReply) {
    for (const [choice, label] of [["not_yet", t("confirm.defer")], ["request_changes", t("confirm.changes")]]) {
      alternativesBox.append(h("button.btn", { type: "button", dataset: { holdChoice: choice }, onclick: () => compose(choice) }, label));
    }
  }

  function paint() {
    root.dataset.confirmState = state;
    btn.disabled = ctx.readOnly || state === "sending" || state === "sent";
    if (alternativesBox) alternativesBox.hidden = btn.disabled;
    btn.classList.toggle("confirming", state === "armed");
    btn.textContent = state === "armed" ? `${t("confirm.rearm")} · ${c.pkg}` : state === "sending" ? t("confirm.sending") : t("confirm.btn");
    btn.setAttribute("aria-label", state === "armed" ? t("confirm.ariaArmed", { pkg: c.pkg }) : t("confirm.aria", { pkg: c.pkg }));
    status.textContent = state === "sent" ? t("confirm.sent", { time: detail }) : state === "error" && !wrongHost ? t("confirm.error", { error: detail }) : state === "error" ? `${t("confirm.wrongHost", { host: canonicalHost })} ` : "";
    status.classList.toggle("err", state === "error");
    if (state === "error" && wrongHost) status.append(canonicalAnchor({ url: canonicalHref, host: canonicalHost }, it));
  }

  async function send() {
    state = "sending";
    wrongHost = false;
    paint();
    const at = now().toISOString();
    let result;
    try {
      const doc = await confirmDocument(it, { id: `cf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at, projectId: project?.id });
      result = await sendConfirmation(api.base, doc, fetchImpl);
    } catch (e) {
      result = { ok: false, error: e && e.message ? String(e.message).slice(0, 120) : "error" };
    }
    if (result.ok) {
      state = "sent";
      detail = artClock(at);
      sent.set(objKey(it), { at: detail });
      try {
        globalThis.localStorage?.setItem(storeKey(project?.id, it), detail);
      } catch {
        /* storage blocked */
      }
    } else {
      state = "error";
      detail = result.error;
      wrongHost = Boolean(result.wrongHost) && Boolean(api.canonical);
    }
    paint();
  }

  btn.addEventListener("click", () => {
    if (state === "idle" || state === "error") {
      state = "armed";
      if (scope) scope.open = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (state === "armed") {
          state = "idle";
          paint();
        }
      }, ARM_MS);
      paint();
    } else if (state === "armed") {
      clearTimeout(timer);
      send();
    }
  });
  paint();
  return root;
}
