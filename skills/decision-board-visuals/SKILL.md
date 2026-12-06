---
name: decision-board-visuals
description: Produce a decision-board visuals spec (bar, line, diagram, or compare) when a chart or diagram explains an item, option, or recorded decision better than prose. Use for infrastructure, architecture, migrations, flows of three or more steps, and numeric comparisons across options. Skip single numbers and yes/no questions. Mermaid stays text.
---

# Decision board visuals

Write a `visuals` array. Do not draw the picture yourself, and do not add a
chart library. The board page renders the spec as text or as SVG.

Read `docs/VISUALS.md` in the repo when you need the field limits. This file
is enough to produce a valid spec.

## Decide first

Add a visual for:

- an infrastructure or architecture change
- a cost, latency, or size comparison
- a migration
- a flow of three or more steps
- a decision between two or more options that have numbers

Do not add one for a single number or a yes or no. Put that fact in `lede`.

Put the array on the item. Put it on a question option only when that option
has its own numbers. Put it on a recorded decision when the picture is about
what was decided. At most four visuals in one array. One picture is usually
enough.

## Pick one type

- `bar` — horizontal bars. `{ "type": "bar", "title": "...", "unit": "s", "series": [{ "label": "B · Group by source", "value": 9.1 }] }`. Up to 12 rows. `value` is a number. `unit` is optional.
- `line` — a number over time. `{ "type": "line", "title": "...", "unit": "min", "x": ["Nov 10", "Dec 8"], "series": [{ "name": "p50", "values": [14.2, 9.0] }] }`. At most 4 series. `values.length` equals `x.length`.
- `diagram` — boxes and arrows. `direction` is `LR` or `TB`. Each node is `{ "id": "api", "label": "API", "kind": "service" }`. `kind` is `service`, `db`, `queue`, `external`, or `user`, and may be omitted. Edges are `{ "from": "api", "to": "queue", "label": "job" }`. Optional `groups` are `{ "id": "quarry", "label": "Quarry", "nodes": ["api", "queue"] }`. At most 20 nodes. Ids match `[A-Za-z0-9._-]{1,40}`. No edge from a node to itself. Every edge endpoint is a node id.
- `compare` — a text table. `{ "type": "compare", "title": "...", "columns": ["Keep", "Drop"], "rows": [{ "label": "Effort", "values": ["A notice", "Delete it"] }] }`. Up to 6 columns and 12 rows. Every row has one string per column.

Titles are required and at most 140 characters. Use the same nouns as the item title. Units are short (`s`, `min`, `TB`, `USD`).

## Mermaid

Prefer `visuals`. Set `mermaid` only when the diagram is one the four types
cannot express, such as a sequence or a state machine, and you already have
the source. The string is at most 8000 characters. The board keeps it as a
copyable code block. Drawing it is a separate operator choice: Sprint
settings loads Mermaid from a pinned CDN, off in the single-file board and
on for GitHub Pages until changed. Do not put a CDN URL, a script, or SVG
markup in the item. If the load cannot happen, the code block is the whole
result.

## Safety

- The spec is data. Do not embed HTML, SVG markup, URLs to a CDN, or script.
- Do not tell the page to use `innerHTML`.
- Numbers are numbers, not strings.
- If you are unsure the spec is valid, omit the visual. A wrong picture is worse than none.

## Check before you finish

- The type matches the evidence (bars for a comparison, a line for a trend, a diagram for a flow, a table for words).
- Every series, edge, and cell lines up with the limits above.
- The visual is on the item, the option, or the decision — not in the prose.
