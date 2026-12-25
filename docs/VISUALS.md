# Visuals

A visual belongs on the board when a picture answers the ask faster than the
lede. The page draws it. You write a small JSON spec. There is no chart
library, no CDN, and no HTML in the data.

`visuals` is an array of at most four specs. It can sit on an item, on one
question option, or on a recorded decision. Put it on the smallest thing it
describes.

## When to add one

- An infrastructure or architecture change.
- A cost, latency, or size comparison.
- A migration, including what is deleted and what is kept.
- A flow of three or more steps.
- A decision between two or more options that have numbers.

## When not to

- The fact is one number. Put it in the lede.
- The choice is yes or no, with no quantities to compare.
- The picture repeats the title.

One question still means one item. A visual is evidence, not a second question.

## Which type

| Type | Use it for | Shape |
|---|---|---|
| `bar` | Comparing a few labeled numbers. Options, cost, latency. | Horizontal bars. |
| `line` | A number over time. At most four series. | One chart. |
| `diagram` | Services, data stores, queues, and the edges between them. | Boxes and arrows. At most 20 nodes. |
| `compare` | A tradeoff that is words, not a number. | A text table. |

`direction` on a diagram is `LR` (left to right) or `TB` (top to bottom).
`kind` on a node is `service`, `db`, `queue`, `external`, or `user`. Omit it
for a plain step. Groups are subtle containers around node ids.

## Examples

Bar, on the decision item:

```json
{
  "type": "bar",
  "title": "Median time to the right document",
  "unit": "s",
  "series": [
    { "label": "A · Compact list", "value": 18.4 },
    { "label": "B · Group by source", "value": 9.1 },
    { "label": "C · Preview pane", "value": 11.6 }
  ]
}
```

Line:

```json
{
  "type": "line",
  "title": "CI time on main",
  "unit": "min",
  "x": ["Nov 10", "Nov 17", "Nov 24", "Dec 1", "Dec 8"],
  "series": [
    { "name": "p50", "values": [14.2, 13.1, 11.4, 9.8, 9.0] },
    { "name": "p95", "values": [18.6, 17.2, 15.0, 13.4, 12.1] }
  ]
}
```

Diagram:

```json
{
  "type": "diagram",
  "title": "Language tag on import",
  "direction": "LR",
  "nodes": [
    { "id": "web", "label": "Web", "kind": "service" },
    { "id": "api", "label": "API", "kind": "service" },
    { "id": "queue", "label": "Import queue", "kind": "queue" },
    { "id": "worker", "label": "Worker", "kind": "service" },
    { "id": "db", "label": "Documents DB", "kind": "db" },
    { "id": "lang", "label": "Language API", "kind": "external" }
  ],
  "edges": [
    { "from": "web", "to": "api", "label": "upload" },
    { "from": "api", "to": "queue", "label": "job" },
    { "from": "queue", "to": "worker" },
    { "from": "worker", "to": "db", "label": "tag" },
    { "from": "worker", "to": "lang", "label": "detect" }
  ],
  "groups": [
    { "id": "quarry", "label": "Quarry", "nodes": ["web", "api", "queue", "worker", "db"] }
  ]
}
```

Compare:

```json
{
  "type": "compare",
  "title": "What each choice costs",
  "columns": ["Keep one release", "Drop in v1.0", "Optional plugin"],
  "rows": [
    { "label": "Schema cleanup", "values": ["Blocked until 1.1", "Unblocked now", "Unblocked now"] },
    { "label": "Self-hosted path", "values": ["Warning on import", "Convert files first", "Install the plugin"] }
  ]
}
```

On an option, the array is the same shape, inside that option. On a recorded
decision, it sits next to `decision` and `note`.

## Limits

The page refuses a spec it cannot draw and shows the reason. It does not
throw.

- Four visuals on one item, option, or decision.
- Bar: 12 rows. Line: 24 points, 4 series, and each series the same length as `x`.
- Diagram: 20 nodes, 40 edges, 8 groups. Node and group ids are
  `[A-Za-z0-9._-]`, up to 40 characters. No edge from a node to itself.
- Compare: 6 columns, 12 rows. Every row has one cell per column. An empty
  cell is shown as an em dash.
- Titles up to 140 characters. Bar labels up to 80. Units up to 24.

## How it is drawn

Labels and titles become text. Bars, lines, and diagrams are SVG elements
the page creates. A compare visual is an HTML table whose cells are text.
Each visual has an `aria-label` and a collapsed **Show as text** with the
same content. A diagram wider than the pane scrolls sideways. The page stays
within 375px. Focus mode draws the item visual under the lede, and an
option visual under that option. The hover card draws the item's first
visual. Mermaid stays in the reading pane and in focus mode.

Nothing in a visual is inserted as HTML. A label that contains `<script>` is
shown as those characters.

## Mermaid, only when the spec cannot say it

Prefer `visuals`. Use `mermaid` only for a diagram the four types cannot
express (a sequence, a state machine, a class diagram). Put the source on
the item as a string, at most 8000 characters:

```json
"mermaid": "flowchart LR\n  v09[0.9 install] --> cfg[Config]\n  cfg --> mig[Migrations]\n  mig --> v10[1.0]"
```

The reading pane always keeps that string in a code block with a Copy
button. Drawing it is optional. Sprint settings has **Render Mermaid
diagrams (loads from CDN)**. It is off in `decision-board.html` and on for
the GitHub Pages site (`index.html`) until the operator changes it. The
choice is stored in this browser. The board JSON is not written.

When the toggle is on, the page loads Mermaid `12.4.1` from jsDelivr
(`https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.min.js`) only
after the block is on screen, and only from an `http` or `https` page that
is online. The content security policy allows that host on `script-src` and
nothing else outside the page. The library runs with `securityLevel: "strict"`.
If the script fails, a content-security policy blocks it, the request takes
longer than about 4 seconds, or the browser is offline, the code block stays
and the page shows no error.

The UI never writes `visuals` or `mermaid` back into the board JSON.

## Comparisons (current vs proposed)

Use `comparisons` when the operator has to judge a change by looking at it: new
copy, a redesigned screen, a page preview. It is separate from the `compare`
visual above, which is a table of short values.

```json
{
  "id": "WEB-90",
  "kind": "decision",
  "question": "q-hero",
  "comparisons": [
    {
      "id": "hero-copy",
      "title": "Hero",
      "kind": "text",
      "current": { "source": "https://example.com/", "capturedAt": "2026-12-01T10:00:00Z", "text": "Loose leaf tea for your home." },
      "proposed": { "source": "Draft 3", "text": "Fresh tea, picked this season." },
      "question": "q-hero"
    },
    {
      "id": "home-shot",
      "title": "Home page",
      "kind": "image",
      "current": { "images": [{ "viewport": "desktop", "src": "compare/home/current.png", "width": 1280, "height": 900 }] },
      "proposed": { "images": [{ "viewport": "desktop", "src": "compare/home/proposed.png", "width": 1280, "height": 1400 }] },
      "question": "q-hero"
    },
    {
      "id": "home-live",
      "title": "Home page, live",
      "kind": "html",
      "current": null,
      "proposed": { "src": "compare/home/proposed.html" },
      "question": "q-hero"
    }
  ]
}
```

| Field | Rule |
|---|---|
| `id` | Unique inside the item, at most 80 characters. |
| `title` | In the board's language, at most 140 characters. |
| `kind` | `text`, `image` or `html`. |
| `current`, `proposed` | `null` means the thing is new or removed. Never both. |
| side `label`, `source`, `capturedAt` | Optional. `source` is plain text or an http(s) URL. `capturedAt` is an ISO date-time. |
| `text` side | `text`, at most 4,000 characters. |
| `image` side | `images`: one `desktop` and/or one `mobile` entry with `src`, and optional `width` and `height`. |
| `html` side | `src`. |
| `question` | Optional question id. Several pairs may share one. |

**Questions.** A linked question must have the same `item` as the pair;
otherwise the pair is shown as invalid. "n of m decided" counts only the pairs
that link a question. A
`decision` item still sets its own `question`, normally one that a pair links;
it stays with the operator until that one and every linked one are answered.

**Sources.** An html `src` is a relative path under `compare/`. An image `src` is
that or an `https` URL. Relative paths take ASCII letters, digits and
`. _ ~ @ + - /` only, with no `..`, query or fragment. A pair that breaks a rule
shows the reason on the card; `npm run check-refs` reports it before you publish.

**Publishing.** The files are not embedded in the board or in
`decision-board.html`. Put the `compare/` folder next to the page you serve, and
keep it in place while the item is on the board.

- Previews run in `sandbox=""` frames: no scripts, forms or same-origin access.
  Export static HTML with its CSS, and load nothing that needs a script.
- The host must allow the page to frame its own files
  (no `X-Frame-Options: DENY`).
- Serve `compare/*.html` with `Content-Security-Policy: sandbox`. The board only
  opens previews inside a sandbox, but a direct visit to the file would otherwise
  run its scripts on the board's origin.
