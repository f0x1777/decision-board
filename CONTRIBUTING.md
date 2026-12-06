# Contributing

Thanks for helping. A few things keep this project small and easy to fork.

## Ground rules

- **No build step, no runtime dependencies.** Plain ES modules that run in a
  current browser as served.
- **Never put data into markup.** Board data can come from agents. Use the
  `h()` helper or `textContent`; never `innerHTML` with data. Charts are SVG
  built with `createElementNS`. Never insert a raw SVG string from data.
  Only `http(s)` URLs become links.
- **Keep the design system.** Hairlines, one signal colour, tabular numbers.
  New colours go in the tokens at the top of `src/styles.css`, with a dark
  value. Check contrast in both themes.
- **Keep confirmations strict.** A confirmation is a deep copy of the exact
  object and stays valid only while it JSON-equals the current one.
- **Sample data stays fictional.** No real companies, people, URLs or emails.

## Working locally

```sh
python3 -m http.server 8000
```

Before opening a pull request:

- check light, dark and a 375px wide window;
- walk the keyboard paths (`⌘K`, `j`/`k`, `Enter`, `c`, `Esc`);
- if you changed the data model, update `schema/board.schema.json`,
  `docs/data-model.md` and `data/sample.json` together, and validate the
  sample against the schema.

## Pull requests

One change per pull request. Describe what changed and why, and attach a
screenshot for visual changes.
