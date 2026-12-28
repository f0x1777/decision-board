// Small presentational pieces for blockers, recommendations, diffs, and work chips.
// Every string from the board becomes a text node.

import { t } from "../i18n.js";
import { h, icon } from "../h.js";
import { LINK_STATES, safeUrl } from "../model.js";
import { linkPill, relTimeEl } from "./common.js";
import { blockLabel, diffRows, linkKind, linkLabel, recommendationName, recommendationOf, reversibleLabel, riskLabel } from "../decide.js";

export function blockingMark(item, state, now) {
  const info = blockLabel(item, state, now);
  if (!info) return null;
  return h(
    info.stuck ? "span.blockmark.stuck" : "span.blockmark",
    null,
    info.text,
    info.names.length ? h("span.who", null, ` · ${info.names.join(", ")}`) : null,
  );
}

const RISK_PILL = { low: "grn", medium: "amb", high: "red" };

function recommendedLine(item, state) {
  const rec = recommendationOf(item);
  if (!rec) return "";
  const name = recommendationName(item, state);
  if (name && rec.reason) return t("s.signals.recommended2", { 0: name, 1: rec.reason });
  if (name) return t("s.signals.recommended", { 0: name });
  if (rec.reason) return t("s.signals.recommended", { 0: rec.reason });
  return "";
}

export function adviceNote(item, state) {
  const rec = recommendationOf(item);
  if (!rec) return null;
  const line = recommendedLine(item, state);
  const risk = riskLabel(rec.risk);
  const reversible = reversibleLabel(rec.reversible);
  if (!line && !risk && !reversible) return null;
  return h(
    "div.advice",
    null,
    line ? h("p", null, line) : null,
    risk || reversible
      ? h(
          "div.chips",
          null,
          risk ? h(`span.pill.${RISK_PILL[rec.risk] || "mut"}`, null, risk) : null,
          reversible ? h(`span.pill.${rec.reversible ? "mut" : "amb"}`, null, reversible) : null,
        )
      : null,
  );
}

function diffRow(row) {
  return h(
    `div.diff-row.${row.kind}`,
    null,
    h("span.k", null, row.key),
    h("span.v", null, h("span.dlbl", null, t("s.signals.before2")), row.before),
    h("span.v", null, h("span.dlbl", null, t("s.signals.after2")), row.after),
  );
}

export function diffBlock(before, after, opts = {}) {
  const rows = diffRows(before, after);
  if (!rows.length) return null;
  const same = rows.filter((row) => row.kind === "same");
  const changed = rows.filter((row) => row.kind !== "same");
  const collapse = Boolean(opts.collapseSame) && same.length > 0 && !opts.showSame;
  const visible = collapse ? changed : rows;
  const toggle = opts.collapseSame && same.length
    ? h(
        "button.diff-more",
        { type: "button", "aria-expanded": opts.showSame ? "true" : "false", onclick: opts.onToggle },
        opts.showSame ? t("s.signals.hideUnchanged", { 0: same.length }) : t("s.signals.unchangedShow", { 0: same.length }),
      )
    : null;
  return h(
    "section.diff",
    { "aria-label": t("s.signals.beforeAndAfter") },
    h("h3", null, t("s.signals.beforeAndAfter")),
    visible.length
      ? h(
          "div.diff-row.diff-head",
          { "aria-hidden": "true" },
          h("span", null, t("s.signals.key")),
          h("span", null, t("s.signals.before")),
          h("span", null, t("s.signals.after")),
        )
      : null,
    visible.map(diffRow),
    toggle,
  );
}

function chipIcon(kind) {
  if (kind === "pr") return "pr";
  if (kind === "issue") return "issue";
  if (kind === "linear") return "linear";
  return "link";
}

/** An issue's pull requests, "PR #131 #133", each with its state as a tooltip. Null when it lists none. Wraps on narrow screens. */
function issuePrs(link) {
  const prs = (Array.isArray(link?.prs) ? link.prs : []).filter((pr) => Number.isInteger(pr?.number));
  if (!prs.length) return null;
  return h(
    "span.iss-prs",
    { dataset: { issuePrs: "" } },
    t("s.signals.pr"),
    prs.map((pr) => {
      const known = typeof pr.state === "string" && Object.hasOwn(LINK_STATES, pr.state);
      return h("span", { title: known ? LINK_STATES[pr.state] : "", dataset: { state: known ? pr.state : "" } }, `#${pr.number}`);
    }),
  );
}

/** Optional plain-language summary of a linked work item (link.summary, at most 280 characters), as small muted text. A native details element expands it. */
export function linkSummary(link) {
  const text = typeof link?.summary === "string" ? link.summary.trim().slice(0, 280) : "";
  if (!text) return null;
  return h("details.wsum", { dataset: { linkSummary: "" } }, h("summary", { title: text }, text));
}

export function workChips(links, ctx = null) {
  const list = links || [];
  if (!list.length) return null;
  return h(
    "div.wchips",
    null,
    list.map((link) => {
      const kind = linkKind(link);
      const label = linkLabel(link);
      const title = typeof link?.title === "string" ? link.title.trim() : "";
      const href = safeUrl(link?.url);
      const tip = title || label;
      const body = [
        icon(chipIcon(kind)),
        h("span.lab", null, label),
        title && title !== label ? h("span.ttl", null, title) : null,
        link?.state ? linkPill(link.state) : null,
        kind === "issue" ? issuePrs(link) : null,
        ctx && link?.updated ? relTimeEl(link.updated, ctx) : null,
      ];
      const chip = !href
        ? h("span.wchip", { title: tip }, ...body)
        : h("a.wchip", { href, title: tip, target: "_blank", rel: "noopener noreferrer" }, ...body);
      const sum = linkSummary(link);
      return sum ? h("div.wchip-wrap", null, chip, sum) : chip;
    }),
  );
}

/**
 * Shown in place of an empty card when an item's question or package cannot be
 * resolved (missing, dangling, or ambiguous). The operator has nothing to do;
 * the agent has to attach it.
 */
export function missingRefNotice(it) {
  const what = t(it.kind === "confirm" ? "missing.package" : "missing.question");
  return h(
    "section.slab",
    { "aria-label": it.kind === "confirm" ? t("s.focus.confirmation") : t("s.focus.decision"), dataset: { missingRef: it.kind } },
    h(
      "div.slab-note.quiet",
      { role: "status" },
      h("b", null, t("s.signals.noAttached", { 0: what })),
      t("s.signals.theAgentHasToAttach", { 0: what, 1: t(it.kind === "confirm" ? "missing.confirmed" : "missing.answered") }),
    ),
  );
}

// ---------- operator action and time ----------

import { confirmOf } from "../confirmbtn.js";
import { confirmButton } from "./confirm.js";
import { actionOf, askedAtOf, askedText, needsOperator, replyOnly } from "../action.js";

/** A Copy button for text the operator pastes elsewhere. The text is only copied, never run. */
export function copyButton(text, { primary = false, label = t("s.mermaid.copy") } = {}) {
  let btn;
  btn = h(primary ? "button.btn.sig" : "button.btn", {
    type: "button",
    dataset: { copyAction: "" },
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = t("s.mermaid.copied");
      } catch {
        btn.textContent = t("s.mermaid.copyFailed");
      }
      setTimeout(() => (btn.textContent = label), 1600);
    },
  }, label);
  return btn;
}

/** "Asked today 16:32, 2 h ago" for an open operator item, or null. */
export function askedLine(it, ctx) {
  return needsOperator(it, ctx.state) ? askedText(askedAtOf(it, ctx.state), ctx.now, ctx.tz) : null;
}

/** The detail of what to do: where, the exact text to paste, a link, the estimate. Null when the item has no action. */
export function actionBody(it, ctx) {
  const a = actionOf(it);
  if (!a) return null;
  // A card with `confirm` is answered by its button, never by pasting a phrase.
  const confirm = ctx && confirmOf(it) ? confirmButton(it, ctx, { alternatives: true }) : null;
  const url = a.url;
  return h(
    "div.act-body",
    { dataset: { actionHow: a.how } },
    a.where || a.minutes ? h("p.act-where", null, [a.where, a.minutes ? t("act.about", { n: a.minutes }) : null].filter(Boolean).join(" · ")) : null,
    confirm,
    a.copy && !confirm ? h("div.copyblock", null, h("pre.mono", { dataset: { copyText: "" } }, a.copy)) : null,
    (a.copy && !confirm) || url
      ? h(
          "div.act-btns",
          null,
          a.copy && !confirm ? copyButton(a.copy, { primary: replyOnly(a) }) : null,
          url ? h("a.btn", { href: url, target: "_blank", rel: "noopener noreferrer" }, t("s.app.open2")) : null,
        )
      : null,
  );
}



/** Visible notice for an open operator task that has no usable action. */
const noActionText = () => t("s.signals.theAgentDidNotSay");

export function noActionNotice(it, ctx) {
  if (it.kind !== "task" || it.status === "done" || !needsOperator(it, ctx.state) || actionOf(it)) return null;
  return h("div.slab-note.quiet", { role: "status", dataset: { noAction: "" } }, h("b", null, `${noActionText()}. `), t("s.signals.askItInANote"));
}
