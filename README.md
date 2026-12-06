# decision-board

One board where AI agents file questions, approvals and exact confirmations, and a human decides.

**Live demo:** https://f0x1777.github.io/decision-board/

![Inbox in the light theme: a list of asks on the left, an exact-confirmation card in the middle, properties on the right](docs/screenshots/light.png)

![Overview in the dark theme: what needs you, sprint progress, pull requests, calendar and the latest activity](docs/screenshots/dark.png)

When several agents work on a project, the questions they need answered end up
scattered across chats, issues and terminal output. This board puts them in one
inbox. Each ask carries what will happen, what can't be undone, how to revert,
and the exact object the agent will act on. You confirm that object, or you
don't.

It is a static page: plain ES modules, no build step, no runtime dependencies.
The sample data describes a fictional open-source project called Quarry.

## Run it anywhere

`decision-board.html` is one file: the CSS, the modules, and the sample board.
It makes no network requests. Open it from disk, or paste it into Claude
Artifacts, a ChatGPT canvas, Codex, or Grok Bot.

```sh
npm run bundle
```

That rebuilds `decision-board.html` from `index.html`, `src/`, and
`data/sample.json`. The modular page is still `index.html` plus the modules,
with no build step and no runtime dependencies. `npm run bundle` is only the
convenience artifact.

The page loads the board in this order: the inline `#board-data` block, then
`?data=<same-origin url>`, then `data/sample.json`. On an artifact host, copy
`decision-board.html` and replace only the `board-data` block. Leave the rest
of the file as it is. [docs/HOSTS.md](docs/HOSTS.md) has the short prompt to
give an agent.

Geist is optional. The modular page requests it only over `http` or `https`,
and skips it when the document sets `data-fonts="off"`. The system font stack
is the fallback, including in the single file, which never requests a font.

The one-page agent contract is [AGENTS-lite.md](AGENTS-lite.md). The full
habits and guardrails stay in [AGENTS.md](AGENTS.md).

## Run it

```sh
git clone https://github.com/f0x1777/decision-board
cd decision-board
python3 -m http.server 8000
# open http://localhost:8000
```

Any static server works. Opening `index.html` from disk does not, because the
browser blocks `fetch` on `file://`. Open `decision-board.html` from disk
instead. To load your own board on the modular page:
`http://localhost:8000/?data=data/my-board.json`.

## Features

- **Inbox** with three panes: list, reading pane, properties. Tabs for *Open*,
  *Waiting on agent* and *Resolved*. Filter by lane from the sidebar.
- **Exact confirmation.** *Confirm as is* stores a deep copy of the object. The
  confirmation stays valid only while that copy JSON-equals the current object.
  If an agent changes anything, the card says *Confirmation expired — object
  changed* and highlights what moved.
- **Decisions** with options, a recommended choice and an optional note.
- **Linked work.** Every issue and pull request tied to an item, with state
  (open, draft, in review, queued, merged, closed), lane, last update and a link
  out. Counts in the list row, a state summary in the properties.
- **Overview.** What needs you, sprint progress by lane, pull requests by state,
  the sprint calendar with milestones, and the latest activity. Every row opens
  the item in the inbox, highlighted.
- **Who's doing what.** One column per agent, plus yours.
- **Roadmap.** Dated items as bars across the sprint, with a today line.
- **Log.** Every agent update and every human decision, newest first.
- **Sprint settings.** Name, length (1–8 weeks or a whole month), start date,
  key date, history. Past sprints open read-only.
- **Command palette** for items, issues, pull requests, and sending answers.
- **Send answers to agent.** Copies a compact export — confirmations (with the deep-copied object), answers, decisions, notes, revocations — so an agent on any host can read what you decided. If the clipboard is blocked, the same JSON is shown in the page. When `project.repo` is a GitHub repository, the same export can open a prefilled issue. No request is made.
- Light, dark and auto themes. Works down to 375px. Keyboard first.
- Deep links: `#inbox/DAT-7`, `#overview?sprint=s-2026-11`, `#inbox?lane=data`.

## Keyboard

| Key | Does |
|---|---|
| `⌘K` / `Ctrl K` / `/` | Open the command palette, including Send answers to agent |
| `↑` `↓`, `Enter`, `Esc` | Move, open, close in the palette |
| `j` / `k` | Next / previous item in the inbox |
| `Enter` | Open the selected item |
| `c` | Focus the Confirm (or Send answer, Mark done) button |
| `⌘ Enter` | Add the note you are typing |

## Data model

One JSON document, validated by [`schema/board.schema.json`](schema/board.schema.json).
Full description in [docs/data-model.md](docs/data-model.md).

```text
project      name, operator, timezone
sprints      start, length, key date, week labels; currentSprint picks one
lanes        workstreams with a colour
people       the operator and the agents
items        kind: confirm | decision | task, status, lane, owner, model,
             week and dates, links to issues and PRs
packages     what / changes / irreversible / undo / exact object  (confirm)
questions    prompt, options, recommended                          (decision)
milestones   dated markers
activity     the log
```

## How agents write to it

The behaviour agents should follow (roles, the coordinator loop, how to write questions, exact-confirmation rules, good habits) is in [AGENTS.md](AGENTS.md), including the guardrails that make it safe: least privilege, dry-runs, kill switch, prompt-injection rules, budgets and escalation. Copy it into your project. How the agent team does the work (task classification, model routing, reviews, CI and test requirements, specs, migrations, releases) is in [docs/PLAYBOOK.md](docs/PLAYBOOK.md).

Agents own the board JSON. The UI never writes to it. A typical agent loop:

1. **File an ask.** Append an item. For a protected operation, add a package
   and set `kind: "confirm"`:

   ```json
   {
     "id": "pkg-dat-7", "item": "DAT-7", "requestedBy": "data-agent",
     "what": "Migration 0042 runs on the production primary in 37 batches.",
     "changes": "documents.language is filled for every existing row.",
     "irreversible": "The batch writes. Old values are kept until Dec 31.",
     "undo": "Run 0042_down.",
     "object": { "database": "prod-primary", "migration": "0042_backfill_document_language",
                 "batch_size": 5000, "pause": ["indexer"] }
   }
   ```

   For a question, add a `question` with `options` and `recommended`, and set
   `kind: "decision"`.
2. **Link the work.** Keep `links` current with every issue and PR, and its state.
3. **Log progress.** Append to `activity` with plain text. It is rendered as
   text, never HTML.
4. **Read the human's answer** from the adapter's overlay. Before executing a
   confirmed operation, compare the stored copy with the object you are about
   to act on (`jsonEqual` in `src/model.js`). If they differ, re-ask.

Changing a package's `object` after a confirmation is allowed and expected. It
expires the confirmation and puts the item back in the inbox.

## Adapters

The UI talks to a small storage interface in [`src/store.js`](src/store.js):
`load`, `subscribe`, `confirm`, `decide`, `answer`, `addNote`, `setStatus`,
`saveSprint`.

- **Local** (default): board JSON over HTTP. Human actions go to `window.storage` when a Claude artifact provides it, otherwise `localStorage`, otherwise memory for the page. See [docs/HOSTS.md](docs/HOSTS.md).
- **Answer export**: how an agent reads what the human sent, including the `jsonEqual` re-check, in [docs/AGENTS-lite.md](docs/AGENTS-lite.md).
- **Claude Artifacts database**: a documented, untested sketch in
  [docs/adapters.md](docs/adapters.md). It is separate from the `window.storage` fallback above.

Writing your own takes one file. Human actions stay in an overlay that is
merged with the board on load, so agents can rewrite the board without losing
decisions.

## Development

Install dev dependencies (only needed for running tests):

```sh
npm install
```

Run unit tests for the model and store modules:

```sh
npm test
```

Validate the sample data against the JSON Schema:

```sh
npm run validate-schema
```

Rebuild the single-file board (also checked in CI):

```sh
npm run bundle
```

Run Playwright smoke tests (loads each view at multiple widths in light/dark, and opens `decision-board.html` from disk):

```sh
npm run test:smoke
```

The runtime has zero dependencies: `npm install` is only needed for the test
tooling, and all tests run in CI on every pull request.

## Project layout

```text
index.html            modular app shell (HTTP)
decision-board.html   single file for disk and artifact hosts
scripts/bundle.mjs    rebuilds decision-board.html (Node built-ins only)
src/app.js            routing, sidebar, palette, keyboard
src/store.js          adapter interface and the local adapter
src/model.js          pure derivations: whose turn, confirmation validity, dates
src/h.js              DOM helper and icons
src/views/*.js        one file per screen
src/styles.css        the design system
data/sample.json      fictional sample project
schema/               JSON Schema for the board
docs/                 data model, hosts, answer export, adapters, screenshots
test/                 node --test for the storage chain and the export
tests/                model, schema, and Playwright smoke
```

## Roadmap

- A file-backed adapter that agents can commit to
- A GitHub adapter that reads linked PR and issue state live
- Per-item history of package changes, with a full diff
- A CLI to append items and activity from agent scripts
- Notifications when something new needs you

Ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
