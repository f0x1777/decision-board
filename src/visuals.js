// Charts and diagrams for board data.
// Strings become text nodes. Marks are SVG elements created with
// createElementNS. Nothing from the board is parsed as HTML or as raw SVG.

import { t } from "./i18n.js";
import { h } from "./h.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const MAX_BAR = 12;
const MAX_LINE_X = 24;
const MAX_LINE_SERIES = 4;
const MAX_NODES = 20;
const MAX_EDGES = 40;
const MAX_GROUPS = 8;
const MAX_COLUMNS = 6;
const MAX_ROWS = 12;
const MAX_VISUALS = 4;

const NODE_W = 124;
const NODE_H = 48;
const GAP_X = 36;
const GAP_Y = 16;
const PAD = 16;

const KINDS = new Set(["service", "db", "queue", "external", "user"]);

let markerSeq = 0;

function fail(reason) {
  return { ok: false, reason };
}

function clean(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function shortText(value, max) {
  if (typeof value !== "string") return "";
  const text = clean(value);
  if (!text || text.length > max) return "";
  return text;
}

export function formatNumber(n) {
  if (!Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  if (abs !== 0 && abs < 0.01) return n.toPrecision(2);
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

function formatValue(n, unit) {
  const num = formatNumber(n);
  if (!unit) return num;
  if (unit === "%") return `${num}%`;
  return `${num} ${unit}`;
}

function fit(text, max) {
  const s = String(text);
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(1, max - 1))}…`;
}

function num(n) {
  return Math.round(n * 10) / 10;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && v !== false) el.setAttribute(k, String(v));
    }
  }
  return el;
}

function svgText(text, x, y, attrs) {
  const el = svgEl("text", { x: num(x), y: num(y), ...attrs });
  el.textContent = text;
  return el;
}

/**
 * @returns {{ ok: true, value: object } | { ok: false, reason: string }}
 */
export function validateVisual(spec) {
  try {
    return validateInner(spec);
  } catch {
    return fail(t("s.visuals.theSpecCouldNotBe"));
  }
}

function validateInner(spec) {
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) return fail(t("s.visuals.expectedAnObject"));
  const type = spec.type;
  if (typeof type !== "string" || !type) return fail(t("s.visuals.missingType"));
  if (!["bar", "line", "diagram", "compare"].includes(type)) return fail(t("s.visuals.unknownType", { 0: fit(type, 24) }));
  const title = shortText(spec.title, 140);
  if (!title) return fail(t("s.visuals.titleIsRequired"));
  if (type === "bar") return validateBar(spec, title);
  if (type === "line") return validateLine(spec, title);
  if (type === "diagram") return validateDiagram(spec, title);
  return validateCompare(spec, title);
}

function optionalUnit(spec) {
  if (spec.unit == null || spec.unit === "") return "";
  const unit = shortText(spec.unit, 24);
  if (!unit) return null;
  return unit;
}

function validateBar(spec, title) {
  const unit = optionalUnit(spec);
  if (unit == null) return fail(t("s.visuals.unitMustBeShortText"));
  if (!Array.isArray(spec.series) || !spec.series.length) return fail(t("s.visuals.barSeriesMustBeA"));
  if (spec.series.length > MAX_BAR) return fail(t("s.visuals.barSeriesIsLimitedTo", { 0: MAX_BAR }));
  const series = [];
  for (const row of spec.series) {
    if (!row || typeof row !== "object") return fail(t("s.visuals.eachBarNeedsALabel2"));
    const label = shortText(row.label, 80);
    if (!label) return fail(t("s.visuals.eachBarNeedsALabel"));
    if (!isFiniteNumber(row.value)) return fail(t("s.visuals.barValueForMustBe", { 0: fit(label, 40) }));
    series.push({ label, value: row.value });
  }
  return { ok: true, value: { type: "bar", title, unit, series } };
}

function validateLine(spec, title) {
  const unit = optionalUnit(spec);
  if (unit == null) return fail(t("s.visuals.unitMustBeShortText"));
  if (!Array.isArray(spec.x) || !spec.x.length) return fail(t("s.visuals.lineNeedsAnXAxis"));
  if (spec.x.length > MAX_LINE_X) return fail(t("s.visuals.lineXAxisIsLimited", { 0: MAX_LINE_X }));
  const x = [];
  for (const point of spec.x) {
    if (typeof point === "number") {
      if (!isFiniteNumber(point)) return fail(t("s.visuals.lineXValuesMustBe"));
      x.push(formatNumber(point));
    } else {
      const label = shortText(point, 24);
      if (!label) return fail(t("s.visuals.eachXLabelMustBe"));
      x.push(label);
    }
  }
  if (!Array.isArray(spec.series) || !spec.series.length) return fail(t("s.visuals.lineNeedsAtLeastOne"));
  if (spec.series.length > MAX_LINE_SERIES) return fail(t("s.visuals.lineSeriesIsLimitedTo", { 0: MAX_LINE_SERIES }));
  const series = [];
  for (const row of spec.series) {
    if (!row || typeof row !== "object") return fail(t("s.visuals.eachLineSeriesNeedsA2"));
    const name = shortText(row.name, 40);
    if (!name) return fail(t("s.visuals.eachLineSeriesNeedsA"));
    if (!Array.isArray(row.values)) return fail(t("s.visuals.seriesNeedsValues", { 0: fit(name, 40) }));
    if (row.values.length !== x.length) {
      return fail(t("s.visuals.seriesHasValuesButX", { 0: fit(name, 40), 1: row.values.length, 2: x.length }));
    }
    const values = [];
    for (const v of row.values) {
      if (!isFiniteNumber(v)) return fail(t("s.visuals.seriesHasAValueThat", { 0: fit(name, 40) }));
      values.push(v);
    }
    series.push({ name, values });
  }
  return { ok: true, value: { type: "line", title, unit, x, series } };
}

function validateDiagram(spec, title) {
  if (spec.direction !== "LR" && spec.direction !== "TB") return fail(t("s.visuals.diagramDirectionMustBeLr"));
  if (!Array.isArray(spec.nodes) || !spec.nodes.length) return fail(t("s.visuals.diagramNeedsAtLeastOne"));
  if (spec.nodes.length > MAX_NODES) return fail(t("s.visuals.diagramIsLimitedToNodes", { 0: MAX_NODES }));
  const nodes = [];
  const ids = new Set();
  for (const node of spec.nodes) {
    if (!node || typeof node !== "object") return fail(t("s.visuals.eachNodeNeedsAnId"));
    const id = typeof node.id === "string" ? node.id.trim() : "";
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(id)) return fail(t("s.visuals.eachNodeIdMustBe"));
    if (ids.has(id)) return fail(t("s.visuals.duplicateNodeId", { 0: id }));
    ids.add(id);
    const label = shortText(node.label, 80);
    if (!label) return fail(t("s.visuals.nodeNeedsALabel", { 0: id }));
    let kind = "";
    if (node.kind != null && node.kind !== "") {
      if (typeof node.kind !== "string" || !KINDS.has(node.kind)) {
        return fail(t("s.visuals.nodeKindMustBeService"));
      }
      kind = node.kind;
    }
    nodes.push({ id, label, kind });
  }
  if (!Array.isArray(spec.edges)) return fail(t("s.visuals.diagramEdgesMustBeA"));
  if (spec.edges.length > MAX_EDGES) return fail(t("s.visuals.diagramIsLimitedToEdges", { 0: MAX_EDGES }));
  const edges = [];
  for (const edge of spec.edges) {
    if (!edge || typeof edge !== "object") return fail(t("s.visuals.eachEdgeNeedsFromAnd"));
    const from = typeof edge.from === "string" ? edge.from.trim() : "";
    const to = typeof edge.to === "string" ? edge.to.trim() : "";
    if (!ids.has(from) || !ids.has(to)) return fail(t("s.visuals.edgeFromToNamesAn", { 0: fit(from || "?", 20), 1: fit(to || "?", 20) }));
    if (from === to) return fail(t("s.visuals.anEdgeMustJoinTwo"));
    let label = "";
    if (edge.label != null && edge.label !== "") {
      label = shortText(edge.label, 40);
      if (!label) return fail(t("s.visuals.edgeLabelsMustBeShort"));
    }
    edges.push({ from, to, label });
  }
  const groups = [];
  if (spec.groups != null) {
    if (!Array.isArray(spec.groups)) return fail(t("s.visuals.diagramGroupsMustBeA"));
    if (spec.groups.length > MAX_GROUPS) return fail(t("s.visuals.diagramIsLimitedToGroups", { 0: MAX_GROUPS }));
    for (const group of spec.groups) {
      if (!group || typeof group !== "object") return fail(t("s.visuals.eachGroupNeedsAnId"));
      const id = typeof group.id === "string" ? group.id.trim() : "";
      if (!/^[A-Za-z0-9._-]{1,40}$/.test(id)) return fail(t("s.visuals.eachGroupIdMustBe"));
      const label = shortText(group.label, 40);
      if (!label) return fail(t("s.visuals.groupNeedsALabel", { 0: id || "?" }));
      if (!Array.isArray(group.nodes) || !group.nodes.length) return fail(t("s.visuals.groupNeedsNodes", { 0: id }));
      const members = [];
      for (const member of group.nodes) {
        const mid = typeof member === "string" ? member.trim() : "";
        if (!ids.has(mid)) return fail(t("s.visuals.groupListsUnknownNode", { 0: id, 1: fit(mid || "?", 20) }));
        members.push(mid);
      }
      groups.push({ id, label, nodes: members });
    }
  }
  return { ok: true, value: { type: "diagram", title, direction: spec.direction, nodes, edges, groups } };
}

function validateCompare(spec, title) {
  if (!Array.isArray(spec.columns) || !spec.columns.length) return fail(t("s.visuals.compareNeedsColumns"));
  if (spec.columns.length > MAX_COLUMNS) return fail(t("s.visuals.compareIsLimitedToColumns", { 0: MAX_COLUMNS }));
  const columns = [];
  for (const column of spec.columns) {
    const label = shortText(column, 40);
    if (!label) return fail(t("s.visuals.eachColumnNeedsAShort"));
    columns.push(label);
  }
  if (!Array.isArray(spec.rows) || !spec.rows.length) return fail(t("s.visuals.compareNeedsRows"));
  if (spec.rows.length > MAX_ROWS) return fail(t("s.visuals.compareIsLimitedToRows", { 0: MAX_ROWS }));
  const rows = [];
  for (const row of spec.rows) {
    if (!row || typeof row !== "object") return fail(t("s.visuals.eachRowNeedsALabel2"));
    const label = shortText(row.label, 40);
    if (!label) return fail(t("s.visuals.eachRowNeedsALabel"));
    if (!Array.isArray(row.values) || row.values.length !== columns.length) {
      return fail(t("s.visuals.rowHasValuesButThere", { 0: fit(label, 40), 1: Array.isArray(row.values) ? row.values.length : 0, 2: columns.length }));
    }
    const values = [];
    for (const cell of row.values) {
      if (typeof cell !== "string") return fail(t("s.visuals.rowHasACellThat", { 0: fit(label, 40) }));
      const text = clean(cell);
      if (text.length > 80) return fail(t("s.visuals.aCellInIsToo", { 0: fit(label, 40) }));
      values.push(text);
    }
    rows.push({ label, values });
  }
  return { ok: true, value: { type: "compare", title, columns, rows } };
}

/** Plain-text equivalent of a valid spec. */
export function visualText(spec) {
  if (spec.type === "bar") {
    const bits = spec.series.map((s) => `${s.label}: ${formatValue(s.value, spec.unit)}`);
    return `${spec.title}. ${bits.join("; ")}.`;
  }
  if (spec.type === "line") {
    const bits = spec.series.map((s) => {
      const pairs = spec.x.map((x, i) => `${x} ${formatValue(s.values[i], spec.unit)}`);
      return `${s.name}: ${pairs.join(", ")}`;
    });
    return `${spec.title}. ${bits.join("; ")}.`;
  }
  if (spec.type === "diagram") {
    const byId = new Map(spec.nodes.map((n) => [n.id, n.label]));
    const nodes = spec.nodes.map((n) => n.label).join(", ");
    const edges = spec.edges.map((e) => {
      const base = `${byId.get(e.from)} → ${byId.get(e.to)}`;
      return e.label ? `${base} (${e.label})` : base;
    });
    const groups = (spec.groups || []).map((g) => `${g.label}: ${g.nodes.map((id) => byId.get(id)).join(", ")}`);
    return [spec.title, nodes, edges.join("; "), groups.join("; ")].filter(Boolean).join(". ") + ".";
  }
  const rows = spec.rows.map((r) => `${r.label}: ${r.values.map((v) => v || "—").join(", ")}`);
  return `${spec.title}. Columns: ${spec.columns.join(", ")}. ${rows.join(". ")}.`;
}

/**
 * Longest-path ranks, then a simple layered placement.
 * Groups stay in one band. Nodes outside every group sit beside that band.
 */
export function layoutDiagram(spec) {
  const direction = spec.direction;
  const nodes = spec.nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind || "", rank: 0 }));
  const incoming = new Map(nodes.map((n) => [n.id, []]));
  for (const edge of spec.edges) incoming.get(edge.to).push(edge.from);
  const rank = new Map();
  const state = new Map();
  const limit = nodes.length;
  function visit(id) {
    if (state.get(id) === 1) return 0;
    if (state.get(id) === 2) return rank.get(id);
    state.set(id, 1);
    let r = 0;
    for (const pred of incoming.get(id)) r = Math.max(r, visit(pred) + 1);
    if (r > limit) r = limit;
    state.set(id, 2);
    rank.set(id, r);
    return r;
  }
  for (const node of nodes) visit(node.id);
  for (const node of nodes) node.rank = rank.get(node.id);

  const grouped = new Set((spec.groups || []).flatMap((g) => g.nodes));
  const hasGroups = grouped.size > 0;
  const inBand = (node) => !hasGroups || grouped.has(node.id);
  const byRank = new Map();
  for (const node of nodes) {
    if (!byRank.has(node.rank)) byRank.set(node.rank, []);
    byRank.get(node.rank).push(node);
  }

  const alongSize = direction === "TB" ? NODE_H : NODE_W;
  const alongGap = direction === "TB" ? GAP_Y : GAP_X;
  const crossSize = direction === "TB" ? NODE_W : NODE_H;
  const crossGap = direction === "TB" ? GAP_X : GAP_Y;
  const ranks = [...byRank.keys()];
  const bandCount = Math.max(1, ...ranks.map((r) => byRank.get(r).filter(inBand).length));
  const bandCross = bandCount * crossSize + (bandCount - 1) * crossGap;
  const padX = PAD;
  const padY = PAD + (hasGroups ? 4 : 0);

  function place(node, along, cross) {
    if (direction === "TB") {
      node.x = cross;
      node.y = along;
    } else {
      node.x = along;
      node.y = cross;
    }
    node.w = NODE_W;
    node.h = NODE_H;
  }

  for (const r of ranks) {
    const col = byRank.get(r);
    const band = col.filter(inBand);
    const outside = col.filter((node) => !inBand(node));
    const used = band.length ? band.length * crossSize + Math.max(0, band.length - 1) * crossGap : 0;
    const offset = band.length ? (bandCross - used) / 2 : 0;
    const along = (direction === "TB" ? padY : padX) + r * (alongSize + alongGap);
    const crossOrigin = direction === "TB" ? padX : padY;
    band.forEach((node, i) => place(node, along, crossOrigin + offset + i * (crossSize + crossGap)));
    outside.forEach((node, i) => place(node, along, crossOrigin + bandCross + 28 + i * (crossSize + crossGap)));
  }

  const groups = (spec.groups || []).map((group) => {
    const members = group.nodes.map((id) => nodes.find((node) => node.id === id)).filter(Boolean);
    const minX = Math.min(...members.map((node) => node.x)) - 10;
    const minY = Math.min(...members.map((node) => node.y)) - 22;
    const maxX = Math.max(...members.map((node) => node.x + node.w)) + 10;
    const maxY = Math.max(...members.map((node) => node.y + node.h)) + 10;
    return { id: group.id, label: group.label, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  });

  const boxes = [...nodes.map((node) => ({ x: node.x, y: node.y, w: node.w, h: node.h })), ...groups];
  const shiftX = Math.max(0, PAD - Math.min(...boxes.map((box) => box.x)));
  const shiftY = Math.max(0, PAD - Math.min(...boxes.map((box) => box.y)));
  if (shiftX || shiftY) {
    for (const node of nodes) {
      node.x += shiftX;
      node.y += shiftY;
    }
    for (const group of groups) {
      group.x += shiftX;
      group.y += shiftY;
    }
    for (const box of boxes) {
      box.x += shiftX;
      box.y += shiftY;
    }
  }
  const width = Math.ceil(Math.max(...boxes.map((box) => box.x + box.w)) + PAD);
  const height = Math.ceil(Math.max(...boxes.map((box) => box.y + box.h)) + PAD);
  return { direction, nodes, groups, edges: spec.edges.map((e) => ({ ...e })), width, height };
}

function visualError(reason) {
  return h(
    "p.visual-error",
    { role: "note", dataset: { visual: "error" } },
    h("b", null, t("s.visuals.couldnTDrawThisVisual")),
    `. ${reason}`,
  );
}

function caption(spec) {
  const showUnit = (spec.type === "bar" || spec.type === "line") && spec.unit;
  return h("figcaption.visual-title", null, spec.title, showUnit ? h("span.visual-unit", null, spec.unit) : null);
}

function textDetails(text) {
  return h("details.visual-as-text", null, h("summary", null, t("s.visuals.showAsText")), h("p", null, text));
}

export function renderVisual(spec) {
  const check = validateVisual(spec);
  if (!check.ok) return visualError(check.reason);
  try {
    const value = check.value;
    const text = visualText(value);
    const label = text.length > 800 ? `${text.slice(0, 799)}…` : text;
    return h(
      "figure.visual",
      { dataset: { visual: value.type }, "aria-label": label },
      caption(value),
      value.type === "bar"
        ? barPlot(value)
        : value.type === "line"
          ? linePlot(value)
          : value.type === "diagram"
            ? diagramPlot(value)
            : comparePlot(value),
      textDetails(text),
    );
  } catch {
    return visualError(t("s.visuals.somethingWentWrongWhileDrawing"));
  }
}

export function renderVisuals(list, slot = "item") {
  if (list == null) return null;
  if (!Array.isArray(list)) return visualError(t("s.visuals.visualsMustBeAList"));
  if (!list.length) return null;
  const shown = list.slice(0, MAX_VISUALS);
  const extra = list.length > MAX_VISUALS ? visualError(t("s.visuals.onlyTheFirstVisualsAre", { 0: MAX_VISUALS })) : null;
  return h("div.visuals", { dataset: { visualSlot: slot } }, shown.map((spec) => renderVisual(spec)), extra);
}

function barPlot(spec) {
  const values = spec.series.map((s) => s.value);
  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  if (min === max) max = min + 1;
  const span = max - min || 1;
  return h(
    "div.bars",
    null,
    spec.series.map((row) => {
      const start = ((0 - min) / span) * 100;
      const end = ((row.value - min) / span) * 100;
      const left = Math.min(start, end);
      const width = Math.abs(end - start);
      const svg = svgEl("svg", {
        class: "bar-svg",
        width: "100%",
        height: "8",
        "aria-hidden": "true",
        focusable: "false",
      });
      svg.append(svgEl("rect", { class: "bar-track", x: "0", y: "0", width: "100%", height: "8", rx: "4" }));
      if (width > 0.3) {
        svg.append(svgEl("rect", {
          class: "bar-fill",
          x: `${num(left)}%`,
          y: "0",
          width: `${num(Math.max(width, 0.8))}%`,
          height: "8",
          rx: "4",
        }));
      }
      return h("div.bar-row", null, h("span.bar-name", null, row.label), h("span.bar-val", null, formatNumber(row.value)), svg);
    }),
  );
}

function linePlot(spec) {
  const host = h("div.visual-plot");
  let last = -1;
  const paint = () => {
    const w = host.clientWidth;
    if (!w || Math.abs(w - last) < 0.5) return;
    last = w;
    try {
      host.replaceChildren(drawLine(Math.floor(w), spec));
    } catch {
      host.replaceChildren();
    }
  };
  queueMicrotask(() => {
    paint();
    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => paint());
      observer.observe(host);
    }
  });
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(paint);
  return h(
    "div",
    null,
    host,
    h(
      "ul.legend",
      null,
      spec.series.map((series, i) => h("li", null, h("span", { class: `swatch swatch-${i}`, "aria-hidden": "true" }), series.name)),
    ),
  );
}

function niceTicks(min, max) {
  const span = max - min || 1;
  const step0 = span / 3;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const residual = step0 / mag;
  const nice = [1, 2, 2.5, 5, 10].find((n) => residual <= n) || 10;
  const step = nice * mag;
  const start = Math.ceil((min - step * 1e-6) / step) * step;
  const ticks = [];
  for (let v = start, guard = 0; v <= max + step * 0.01 && guard < 6; v += step, guard += 1) {
    ticks.push(Math.round(v * 1e6) / 1e6);
  }
  const axisMin = ticks.length ? Math.min(min, ticks[0]) : min;
  const axisMax = ticks.length ? Math.max(max, ticks[ticks.length - 1]) : max;
  return { min: axisMin, max: axisMax === axisMin ? axisMin + step : axisMax, ticks: ticks.length ? ticks : [min, max] };
}

function drawLine(w, spec) {
  const height = 176;
  const pad = { l: 36, r: 10, t: 12, b: 24 };
  const innerW = Math.max(10, w - pad.l - pad.r);
  const innerH = height - pad.t - pad.b;
  const values = spec.series.flatMap((s) => s.values);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  } else {
    const slack = (max - min) * 0.12;
    min -= slack;
    max += slack;
  }
  const axis = niceTicks(min, max);
  const yOf = (v) => pad.t + (1 - (v - axis.min) / (axis.max - axis.min || 1)) * innerH;
  const xOf = (i) => pad.l + (spec.x.length === 1 ? innerW / 2 : (i / (spec.x.length - 1)) * innerW);
  const svg = svgEl("svg", {
    class: "plot",
    viewBox: `0 0 ${w} ${height}`,
    width: String(w),
    height: String(height),
    "aria-hidden": "true",
    focusable: "false",
  });
  for (const tick of axis.ticks) {
    const y = yOf(tick);
    svg.append(svgEl("line", { class: "grid", x1: pad.l, x2: w - pad.r, y1: num(y), y2: num(y) }));
    svg.append(svgText(formatNumber(tick), pad.l - 6, y, { class: "muted", "text-anchor": "end", "dominant-baseline": "middle" }));
  }
  spec.series.forEach((series, si) => {
    const d = series.values.map((v, i) => `${i === 0 ? "M" : "L"} ${num(xOf(i))} ${num(yOf(v))}`).join(" ");
    svg.append(svgEl("path", { class: `line line-${si}`, d }));
    series.values.forEach((v, i) => {
      svg.append(svgEl("circle", { class: `dot dot-${si}`, cx: num(xOf(i)), cy: num(yOf(v)), r: "2.6" }));
    });
  });
  const step = Math.ceil(spec.x.length / 6);
  spec.x.forEach((label, i) => {
    if (i % step !== 0 && i !== spec.x.length - 1) return;
    svg.append(svgText(fit(String(label), 12), xOf(i), height - 6, { class: "muted", "text-anchor": "middle" }));
  });
  return svg;
}

function diagramPlot(spec) {
  const layout = layoutDiagram(spec);
  return h("div.visual-scroll", null, drawDiagram(layout));
}

function labelLines(label) {
  const words = clean(label).split(" ");
  const max = 16;
  const lines = [];
  let cur = "";
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && next.length > max) {
      lines.push(cur);
      cur = word;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) {
    const extra = lines.slice(1).join(" ");
    lines.length = 2;
    lines[1] = fit(extra, max);
  }
  return lines.map((line) => (line.length > max ? fit(line, max) : line));
}

function kindGlyph(kind) {
  const g = svgEl("g", { class: "node-icon" });
  if (kind === "db") {
    g.append(svgEl("path", { class: "glyph", d: "M2 4.4C2 3 4.7 2 8 2s6 1 6 2.4v7.2c0 1.4-2.7 2.4-6 2.4s-6-1-6-2.4Z" }));
    g.append(svgEl("path", { class: "glyph", d: "M2 4.4c0 1.4 2.7 2.4 6 2.4s6-1 6-2.4" }));
  } else if (kind === "queue") {
    g.append(svgEl("rect", { class: "glyph", x: "1.6", y: "3", width: "12.8", height: "10", rx: "2" }));
    g.append(svgEl("path", { class: "glyph", d: "M4 7.2h8M4 10.2h5.5" }));
  } else if (kind === "external") {
    g.append(svgEl("rect", { class: "glyph", x: "1.6", y: "1.6", width: "12.8", height: "12.8", rx: "3" }));
    g.append(svgEl("path", { class: "glyph", d: "M6.2 10.2 10.4 6M7.4 6H10.4V9" }));
  } else if (kind === "user") {
    g.append(svgEl("circle", { class: "glyph", cx: "8", cy: "5.2", r: "2.3" }));
    g.append(svgEl("path", { class: "glyph", d: "M3.2 14a4.8 4.8 0 0 1 9.6 0" }));
  } else if (kind === "service") {
    g.append(svgEl("rect", { class: "glyph", x: "1.6", y: "1.6", width: "12.8", height: "12.8", rx: "3" }));
    g.append(svgEl("circle", { class: "glyph-fill", cx: "8", cy: "8", r: "1.7" }));
  } else {
    g.append(svgEl("circle", { class: "glyph-fill", cx: "8", cy: "8", r: "2.4" }));
  }
  return g;
}

function drawDiagram(layout) {
  const markerId = `vis-arrow-${++markerSeq}`;
  const svg = svgEl("svg", {
    class: "diagram",
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    width: String(layout.width),
    height: String(layout.height),
    "aria-hidden": "true",
    focusable: "false",
  });
  const defs = svgEl("defs");
  const marker = svgEl("marker", {
    id: markerId,
    viewBox: "0 0 10 10",
    refX: "8",
    refY: "5",
    markerWidth: "7",
    markerHeight: "7",
    orient: "auto",
  });
  marker.append(svgEl("path", { class: "arrow", d: "M0 0 L10 5 L0 10 Z" }));
  defs.append(marker);
  svg.append(defs);

  for (const group of layout.groups) {
    svg.append(svgEl("rect", {
      class: "group",
      x: num(group.x),
      y: num(group.y),
      width: num(group.w),
      height: num(group.h),
      rx: "12",
    }));
    svg.append(svgText(group.label, group.x + 10, group.y + 14, { class: "muted group-label" }));
  }

  const byId = new Map(layout.nodes.map((node) => [node.id, node]));
  const portsByEdge = edgePorts(layout, byId);
  const labelLayer = svgEl("g");
  for (const edge of layout.edges) {
    const [x1, y1, x2, y2] = portsByEdge.get(edge);
    svg.append(svgEl("path", {
      class: "edge",
      d: curve(x1, y1, x2, y2, layout.direction),
      "marker-end": `url(#${markerId})`,
    }));
    if (edge.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const text = fit(edge.label, 16);
      const tw = Math.max(28, text.length * 5.8 + 10);
      const lx = mx - tw / 2;
      const ly = my - 16;
      labelLayer.append(svgEl("rect", { class: "edge-label-bg", x: num(lx), y: num(ly), width: num(tw), height: "14", rx: "4" }));
      labelLayer.append(svgText(text, mx, ly + 7, { class: "edge-label", "text-anchor": "middle", "dominant-baseline": "central" }));
    }
  }

  for (const node of layout.nodes) {
    const g = svgEl("g", { class: node.kind === "external" ? "node is-external" : "node" });
    g.setAttribute("data-id", node.id);
    if (node.kind) g.setAttribute("data-kind", node.kind);
    g.append(svgEl("rect", {
      class: "node-shape",
      x: num(node.x),
      y: num(node.y),
      width: NODE_W,
      height: NODE_H,
      rx: "10",
    }));
    const icon = kindGlyph(node.kind);
    icon.setAttribute("transform", `translate(${num(node.x + 10)} ${num(node.y + (NODE_H - 16) / 2)})`);
    g.append(icon);
    const lines = labelLines(node.label);
    const textX = node.x + 32;
    const mid = node.y + NODE_H / 2;
    lines.forEach((line, i) => {
      const y = lines.length === 1 ? mid : mid + (i === 0 ? -8 : 8);
      g.append(svgText(line, textX, y, { class: "node-label", "dominant-baseline": "central" }));
    });
    svg.append(g);
  }
  svg.append(labelLayer);
  return svg;
}

function edgePorts(layout, byId) {
  const meta = layout.edges.map((edge) => {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    const out = layout.direction === "TB" ? (b.y >= a.y ? "s" : "n") : (b.x >= a.x ? "e" : "w");
    const inn = layout.direction === "TB" ? (b.y >= a.y ? "n" : "s") : (b.x >= a.x ? "w" : "e");
    return { edge, a, b, out, inn };
  });
  const buckets = new Map();
  for (const row of meta) {
    for (const key of [`${row.edge.from}:${row.out}`, `${row.edge.to}:${row.inn}`]) {
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(row);
    }
  }
  const slot = (key, row) => {
    const list = buckets.get(key);
    if (list.length === 1) return 0.5;
    return (list.indexOf(row) + 1) / (list.length + 1);
  };
  const point = (node, side, t) => {
    const along = node.x + 10 + (node.w - 20) * t;
    const cross = node.y + 10 + (node.h - 20) * t;
    if (side === "e") return [node.x + node.w, cross];
    if (side === "w") return [node.x, cross];
    if (side === "s") return [along, node.y + node.h];
    return [along, node.y];
  };
  const placed = new Map();
  for (const row of meta) {
    const [x1, y1] = point(row.a, row.out, slot(`${row.edge.from}:${row.out}`, row));
    const [x2, y2] = point(row.b, row.inn, slot(`${row.edge.to}:${row.inn}`, row));
    placed.set(row.edge, [x1, y1, x2, y2]);
  }
  return placed;
}

function curve(x1, y1, x2, y2, direction) {
  if (direction === "TB") {
    const c = Math.max(16, Math.abs(y2 - y1) / 2);
    const dir = y2 >= y1 ? 1 : -1;
    return `M ${num(x1)} ${num(y1)} C ${num(x1)} ${num(y1 + dir * c)}, ${num(x2)} ${num(y2 - dir * c)}, ${num(x2)} ${num(y2)}`;
  }
  const c = Math.max(14, Math.abs(x2 - x1) / 2);
  const dir = x2 >= x1 ? 1 : -1;
  return `M ${num(x1)} ${num(y1)} C ${num(x1 + dir * c)} ${num(y1)}, ${num(x2 - dir * c)} ${num(y2)}, ${num(x2)} ${num(y2)}`;
}

function comparePlot(spec) {
  return h(
    "div.visual-scroll",
    null,
    h(
      "table.visual-table",
      null,
      h(
        "thead",
        null,
        h(
          "tr",
          null,
          h("th", { scope: "col" }, ""),
          spec.columns.map((column) => h("th", { scope: "col" }, column)),
        ),
      ),
      h(
        "tbody",
        null,
        spec.rows.map((row) =>
          h(
            "tr",
            null,
            h("th", { scope: "row" }, row.label),
            row.values.map((cell) => h("td", null, cell || "—")),
          ),
        ),
      ),
    ),
  );
}
