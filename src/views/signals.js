// Small presentational pieces for blockers, recommendations, diffs, and work chips.
// Every string from the board becomes a text node.

import { h, icon } from "../h.js";
import { safeUrl } from "../model.js";
import { linkPill } from "./common.js";
import { blockLabel, diffRows, linkKind, linkLabel, recommendationOf, reversibleLabel, riskLabel } from "../decide.js";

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

export function adviceNote(item) {
  const rec = recommendationOf(item);
  if (!rec) return null;
  const risk = riskLabel(rec.risk);
  const reversible = reversibleLabel(rec.reversible);
  if (!rec.reason && !risk && !reversible) return null;
  return h(
    "div.advice",
    null,
    rec.reason ? h("p", null, rec.reason) : null,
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

export function diffBlock(before, after) {
  const rows = diffRows(before, after);
  if (!rows.length) return null;
  return h(
    "section.diff",
    { "aria-label": "Before and after" },
    h("h3", null, "Before and after"),
    h(
      "div.diff-row.diff-head",
      { "aria-hidden": "true" },
      h("span", null, "Key"),
      h("span", null, "Before"),
      h("span", null, "After"),
    ),
    rows.map((row) =>
      h(
        `div.diff-row.${row.kind}`,
        null,
        h("span.k", null, row.key),
        h("span.v", null, h("span.dlbl", null, "Before "), row.before),
        h("span.v", null, h("span.dlbl", null, "After "), row.after),
      ),
    ),
  );
}

function chipIcon(kind) {
  if (kind === "pr") return "pr";
  if (kind === "issue") return "issue";
  if (kind === "linear") return "linear";
  return "link";
}

export function workChips(links) {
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
      const body = [
        icon(chipIcon(kind)),
        h("span.lab", null, label),
        title && title !== label ? h("span.ttl", null, title) : null,
        link?.state ? linkPill(link.state) : null,
      ];
      if (!href) return h("span.wchip", null, ...body);
      return h("a.wchip", { href, target: "_blank", rel: "noopener noreferrer" }, ...body);
    }),
  );
}
