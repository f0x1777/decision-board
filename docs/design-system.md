# Design system

The visual language of the board: flat surfaces, one accent, status colours only for status, and one
idea per block. PC first; the phone view is its own layout, not a squeezed one.

## Where things live

| File | What |
|---|---|
| `src/styles/tokens.css` | Colours (light and dark), type scale, spacing, radii, shell sizes |
| `src/styles/shell.css` | Sidebar, phone top bar, tab bar, full menu |
| `src/styles/components.css` | The shared components below |
| `src/styles/<screen>.css` | One screen's own rules. Only that screen's author edits it |
| `src/styles.css` | Legacy rules. Move a screen's rules to its file when you rebuild it; add nothing here |
| `src/ui.js` | Markup helpers for the components |

Stylesheets load in the order listed in `index.html`; `npm run bundle` joins them in that order.
A new stylesheet only needs its `<link>` there.

## Tokens

Use tokens, never literal colours or new font sizes.

- Surfaces: `--ground` (page), `--side` (sidebar, tab bar), `--panel` (cards, inputs), `--line` (rules),
  `--sel` (hover and selected).
- Text: `--ink`, `--mute` (secondary), `--faint` (least; still 4.5:1).
- Accent `--signal` with `--signal-ink` on it: links, the primary button, the chosen option.
- Status only: `--green` done, `--violet` in review, `--blue` in progress, `--red` blocked, `--todo` not started.
- Type: `--fs-xs` 12, `--fs-s` 13, `--fs-m` 14 (body), `--fs-l` 15, `--fs-xl` 16, `--fs-title` 20, `--fs-display` 22.
- Space: `--sp-1` to `--sp-8` (4 to 32). `--gutter` is the page's side padding (28, 16 on phone).
- Radii: `--r-s` 8, `--r` 10, `--r-l` 12.

## Breakpoints

| Width | Layout |
|---|---|
| over 1280px | Sidebar; the inbox adds a properties column |
| 901 to 1280px | Sidebar; properties fold under the card |
| 900px and under | Phone: slim top bar, tab bar, full menu under "More", full-screen detail |

Inside a component prefer a container query (the table switches at 560px of its own width), so it works
in a column on PC too. Touch targets are at least `--tap` (44px) on phone.

## Components

All text is passed in already translated (`t()` from `src/i18n.js`, keys in both languages).

```js
pageHead({ id: "h-goals", title, sub, actions: [button] })   // the header of a view
section({ id, title, lead, actions }, ...children)           // titled block, no box
card({ id, title }, ...children)                             // boxed block
badge("Blocked", "red")                                      // sig amb grn red vio mut
stat({ value, text, graphic })                               // put several in h("section.stats")
statusMix(counts, labels)                                    // stacked status bar
emptyState({ title, text, actions })
sortableTable({ label, sortLabel, columns, rows, sort, locale, onSort })
openDialog({ title, closeLabel, body, actions })             // returns { el, close }
```

- `sortableTable` columns are `{ id, label, num, value(row), render?(row) }`. Under 560px the header row is
  replaced by a "Sort by" select and each row becomes a block. The lane table (`views/lanetable.js`) is the
  Overview and Analytics table; reuse it for lanes.
- `openDialog` uses a native `<dialog>`: focus stays inside, Esc closes, focus returns.
- Buttons: `.btn`, `.btn.sig` (one primary per block), `.btn.ghost`, `.btn.danger`.

## Rules

- Every shown count opens the list it counts, on PC and on phone (`href` with `?tab=<set>`, `src/counts.js`).
- Every visible string is in the board's language. `npm test` checks it.
- A card must be understood on first read: give it one sentence of context or a small graphic.
- Charts start at zero, label their values, and have a text equivalent.
- Look at 390, 768, 1280 and 2460, light and dark, with short and long text.
