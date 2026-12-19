# Decision Board

One static inbox where AI agents file questions, decisions, and exact confirmations — and a human decides.

## Give this repo to your agent

**[INSTALL-FOR-AGENTS.md](INSTALL-FOR-AGENTS.md)** is the runbook. Hand over that file. The agent files the asks. You only decide.

Day to day, for the operator and the agents: **[docs/OPERATING-GUIDE.md](docs/OPERATING-GUIDE.md)**.

- The agent writes the board JSON and pushes. The page never writes it.
- You confirm, choose, or say not yet. **Send answers to agent** copies the export.
- The agent re-checks each confirmation with `jsonEqual` before it acts.

**Live demo:** https://f0x1777.github.io/decision-board/

![Collapse Confirm, Decide, and Yours to do, then open a chart, a diagram, focus mode, confirm the exact object, Stack, project colors, the roadmap, and the answers export](docs/screenshots/loop.gif)

*“Confirm as is” stores a deep copy of that object. If the agent changes a field, the confirmation expires.*

Stills: [docs/screenshots](docs/screenshots).

When several agents work on a project, the questions they need answered end up scattered across chats, issues, and terminal output. This board puts them in one place. Each confirmation carries what will happen, what cannot be undone, how to revert, and the **exact object** the agent will act on. You confirm that object, or you don’t.

It is a static page: plain ES modules, no build step, no runtime dependencies. You don’t install a package — you fork the template, or you paste one HTML file. The sample board is a fictional project called Quarry.

## Install (any agent, one command)

```bash
npx github:f0x1777/decision-board init
```

The wizard asks where the board lives, which agents read the answers (Claude Code, Codex, Cursor or another) and a few names, then writes the board JSON, the hosting scaffold and `decision-board/AGENT_INSTRUCTIONS.md` with the exact commands for post, read and ack. Node 20 or later, no dependencies. It never deploys or creates anything in the cloud unless you pass `--deploy`; otherwise it prints the next commands.

Agents can run it themselves:

```bash
npx github:f0x1777/decision-board init --yes --host vercel --agents claude,codex \
  --name "My project" --scope my-team --channel decision-board
# --host vercel|github|artifact|local   --out <dir>   --dry-run   --force   --deploy
```

| | Vercel + Vercel Board | GitHub Pages | Claude artifact | Local only |
|---|---|---|---|---|
| Setup effort | Medium: Vercel project, private channel, deployment protection (about 10 minutes) | Low: push, enable Pages, one label | Lowest: one HTML file | Lowest: one command |
| Login per device | Once, with Vercel; nothing to paste | None for the page; GitHub login to tap Submit | Claude login | None, but the inbox token is pasted once |
| Where answers live | Vercel Board threads (stored in the US) | `decision-board-entry` issues | Artifact database | Files in `.decision-board/inbox/` |
| Agents read with | `vercel board` or `scripts/vboard-inbox.mjs`, any agent | `gh` or `scripts/gh-inbox.mjs`, any agent | ArtifactData tool, Claude sessions | Files or `curl` on localhost, any agent on that machine |
| Answers reach the agent | Automatically, the page shows "Received by agent" | After the operator taps Submit on the prefilled issue | Automatically | Automatically, same machine only |
| Works on a phone | Yes | Yes | Yes (Claude app) | No |
| Needs a server | Yes (Vercel, free tier works) | No | No | Local process |

The scaffolds live in [`templates/vercel-board`](templates/vercel-board) and [`templates/github-pages`](templates/github-pages); the runbook the wizard automates is [INSTALL-FOR-AGENTS.md](INSTALL-FOR-AGENTS.md).

**Vercel Board.** Enable Vercel Authentication for **all** deployments (Project, Settings, Deployment Protection): the default leaves the production `.vercel.app` domain public, and the app writes to your board for anyone who can reach it. Use a private channel and grant only this project (`vercel board channels create <channel> --private`, then `vercel board grants create -p <project> -e production --can '<channel>=read,post,react,label'`). Needs Vercel CLI 69.4 or later; Vercel Board is experimental.

### Troubleshooting

- **`No terminal to ask questions on`**: pass `--yes` and the flags (`--host` is required).
- **`Kept N existing files`**: the wizard never overwrites. Move the old folder or pass `--force`.
- **Vercel: answers stay "Not sent"**: open `/api/acks` in the browser; a 401 means Deployment Protection is blocking your session (log in again), a 502 `board_unavailable` is usually a missing grant for the project on the channel (`vercel board grants explain -p <project> <channel>`).
- **Vercel: `vercel board` is unknown**: update the CLI (`npm i -g vercel@latest`, 69.4 or later).
- **Vercel: an answer is posted but the agent sees nothing**: `scripts/vboard-inbox.mjs` keeps a cursor in `.vboard-cursor.json`; run it with `--all`.
- **GitHub: entries show "Pending: tap Submit on GitHub" forever**: the page cannot read the repository. Run `scripts/gh-ack.mjs <entryId>` and push the board file.
- **GitHub: the new issue has no label**: run `gh label create decision-board-entry --repo <owner>/<repo>` once.
- **Local: the page does not find the inbox**: start `scripts/inbox-server.mjs`, paste the printed token in **Connect local inbox**; Safari and Claude artifacts cannot reach localhost (see [Local inbox](#local-inbox)).

## 60-second quickstart

### Option A — GitHub Pages (fork or template)

1. Click **Use this template** (or fork) on [f0x1777/decision-board](https://github.com/f0x1777/decision-board).
2. Settings → Pages → Deploy from the root of `main`.
3. Open `https://<you>.github.io/<repo>/`.
4. Point your agent at `data/sample.json` (or another JSON file served from the same origin, loaded with `?data=data/my-board.json`).

The agent writes the board JSON and pushes. You decide in the browser. Then click **Send answers to agent** and paste the export into the chat (or open the prefilled GitHub issue if `project.repo` is a `github.com` URL).

### Option B — One file, from disk or an artifact host

`decision-board.html` is the CSS, the code, and the sample board in a single file. With the defaults it makes no network requests. Open it from disk, or paste it into Claude Artifacts, a ChatGPT canvas, Codex, or Grok Bot. Mermaid rendering stays off in this file until Sprint settings turns it on, and a page opened from disk never loads that script.

To use your own board, **replace only** the JSON inside `<script type="application/json" id="board-data">`. Leave the rest of the file alone.

Prompt you can give the agent:

```
Use decision-board.html as the board. Replace only the contents of
<script type="application/json" id="board-data"> with the board JSON.
Do not edit any other part of the file. Do not add network calls, fonts,
or a fetch of the board. The page never writes the board JSON. When I
send the answers export, re-check each confirmation with jsonEqual
against the current package object before you act.
```

On a Claude Artifact that declares the `db` and `user` capabilities, answers also go to the artifact database and the agent reads them there, with no paste. The export button stays. Setup: [INSTALL-FOR-AGENTS.md § 5a](INSTALL-FOR-AGENTS.md#5a-optional-answers-reach-you-through-the-artifact-database). Served as a ChatGPT app (Apps SDK), answers reach your MCP server through `callTool`: [§ 5b](INSTALL-FOR-AGENTS.md#5b-optional-answers-reach-you-inside-chatgpt-apps-sdk). On GitHub Pages, set `project.github` and paste a single-repo, Issues-only token once in the browser; answers become comments on an inbox issue: [§ 5d](INSTALL-FOR-AGENTS.md#5d-optional-answers-reach-you-through-a-github-issue-github-pages-or-any-static-host).

On your own machine, answers can go to a local inbox instead: see [Local inbox](#local-inbox) below.

ChatGPT canvas storage may last only until reload — export before you close it. Host-by-host notes: [docs/HOSTS.md](docs/HOSTS.md).

### Option C — On your laptop

```sh
git clone https://github.com/f0x1777/decision-board
cd decision-board
python3 -m http.server 8000
# open http://localhost:8000
```

Any static server works. **Do not open `index.html` from disk** — the browser blocks `fetch` on `file://`. Open `decision-board.html` instead, or use the server above.

`npm install` is only for running tests, not for using the board.


## Local inbox

`scripts/inbox-server.mjs` is a small Node server with no dependencies. The board posts each answer to it, so the agent reads files instead of waiting for a pasted export.

```sh
node scripts/inbox-server.mjs --port 4777 --dir .decision-board/inbox
# Decision Board inbox on http://127.0.0.1:4777 (127.0.0.1 only)
# Token (paste it into the board once): <random>
```

Then add `"localInbox": { "port": 4777 }` to the board JSON. The page probes `GET http://127.0.0.1:4777/health` after first paint, with an 800 ms timeout. If the probe answers, the side panel shows **Connect local inbox**. Paste the token once and the page keeps it in this browser's `localStorage`. From then on, every entry that goes into the answers export is also posted to `<dir>/<projectId>/<kind>/<entryId>.json`. The export button stays.

**Order of channels.** The page tries the first available host channel (artifact database, ChatGPT, or GitHub), then the local inbox, then leaves the export. If a host write fails, the same entry goes to the local inbox. If every channel fails, the export still holds the entry.

**When the page probes.** Only when it is opted in: the board declares `localInbox`, or this browser already holds a token for that port. `"localInbox": { "enabled": false }` turns it off. Two reasons it is opt-in:

- Chromium prints `net::ERR_CONNECTION_REFUSED` in the console for every failed fetch, and a page cannot hide it. An unconditional probe would add an error for every viewer who never started the server.
- On a page served from another host, Chrome and Firefox ask the viewer first (below).

**What the viewer sees, by host:**

| Where the board runs | Works? | What happens |
| --- | --- | --- |
| `file://` or `http://localhost` | Yes | No prompt is expected: the page and the server are both on this machine. A `file://` page sends `Origin: null`, and the server echoes it. |
| https page, Chrome 142 or later (GitHub Pages, for example) | Yes, after a prompt | Chrome asks once to let the site reach devices on this machine (Local Network Access). Since Chrome 145, loopback has its own `loopback-network` permission. If the viewer blocks it, the probe fails silently and the export stays. The page's fetches set `targetAddressSpace: "loopback"`. |
| https page, older Chromium | Yes | The server answers the Private Network Access preflight with `Access-Control-Allow-Private-Network: true`. Chrome now calls those preflights deprecated; the header is harmless. |
| https page, Firefox | Yes, after a prompt | `http://127.0.0.1` is a secure origin, so it is not mixed content. Recent Firefox also asks for local network access. |
| https page, Safari | **No** | WebKit still blocks fetch from https to `http://127.0.0.1` ([bug 171934](https://bugs.webkit.org/show_bug.cgi?id=171934)). Use `http://localhost` or the export. |
| Claude Artifact (claude.ai) | **No** | The artifact CSP allows fetch only to the page's own origin. The page does not probe there. Answers go through the artifact database or the export. |
| ChatGPT canvas or an Apps SDK widget | **Unverified; assume no** | Canvas previews run in a sandbox, and network access can be turned off. Apps SDK widgets run in a sandboxed iframe on `oaiusercontent.com` with a declared `connectDomains` list. Nothing documents loopback there. Use the export. |

The page's own CSP allows `connect-src 'self' https://api.github.com http://127.0.0.1:*` and no other origin.

**Security.**

- The server binds `127.0.0.1` only.
- Every `/inbox` call needs `Authorization: Bearer <token>`. The token is random per start; pass `--token` or `DECISION_BOARD_INBOX_TOKEN` to keep one. Another site can reach the port but cannot know the token.
- `/health` needs no token and returns only `{ ok, service, version }`.
- Requests whose `Host` is not `127.0.0.1`, `localhost` or `[::1]` on the server's port are refused (DNS rebinding).
- `--origin https://you.github.io` (repeatable) limits which pages may call. Without it, any origin is answered and the token is the gate.
- Ids must match `[A-Za-z0-9_.~:@+-]`, at most 120 characters, and cannot be `.` or `..`. Anything else is rejected, never rewritten. Entries are append-only: a retry of the same entry is accepted, while a different body for an existing id gets `409`. `PATCH` accepts only `ackAt`, `ackBy` and `removedAt`. Bodies are limited to 256 KiB.

**API.** `POST /inbox/<projectId>/<kind>` stores one entry. `GET /inbox/<projectId>` lists every kind, and `GET /inbox/<projectId>/<kind>[/<entryId>]` lists one kind or reads one entry. `PATCH /inbox/<projectId>/<kind>/<entryId>` acks or marks removed. `<kind>` is an export key, as in the artifact database. How the agent reads and acks: [INSTALL-FOR-AGENTS.md § 5c](INSTALL-FOR-AGENTS.md#5c-optional-answers-reach-you-through-a-local-inbox).

Sources: [Local Network Access in Chrome](https://developer.chrome.com/blog/local-network-access) · [LNA guide (PNA headers deprecated)](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) · [loopback-network split](https://groups.google.com/a/chromium.org/g/blink-dev/c/Zl3P6NHhMBw) · [WICG LNA draft](https://wicg.github.io/local-network-access/) · [MDN: Local network access](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access) · [MDN: Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content) · [Secure Contexts](https://w3c.github.io/webappsec-secure-contexts/) · [Fetch CORS check](https://fetch.spec.whatwg.org/#cors-check) · [Firefox LNA policy](https://firefox-admin-docs.mozilla.org/reference/policies/localnetworkaccess/) · [WebKit bug 171934](https://bugs.webkit.org/show_bug.cgi?id=171934) · [Claude Code artifacts: page constraints](https://code.claude.com/docs/en/artifacts) · [Apps SDK reference](https://developers.openai.com/apps-sdk/reference) · [Apps SDK ChatGPT UI](https://developers.openai.com/apps-sdk/build/chatgpt-ui).

## How the loop works

Agents own the board JSON. The UI never writes it. Your clicks live in a separate overlay (`decision-board:overlay:<project.id>`), then leave the page as an export.

1. **The agent files an ask** in the JSON. For a protected operation, add a package and set `kind: "confirm"`:

   ```json
   {
     "id": "pkg-dat-7", "item": "DAT-7", "requestedBy": "data-agent",
     "what": "Migration 0042 runs on the production primary in 37 batches.",
     "changes": "documents.language is filled for every existing row.",
     "irreversible": "The batch writes. Old values are kept until Dec 31.",
     "undo": "Run 0042_down.",
     "object": {
       "database": "prod-primary",
       "migration": "0042_backfill_document_language",
       "batch_size": 5000,
       "pause": ["indexer"]
     }
   }
   ```

   For a question, add a `question` with `options` and one `recommended`, and set `kind: "decision"`.

2. **You decide in the inbox.** Confirm the object, pick an option, or say not yet. Add a note if needed.

3. **You send answers back.** **Send answers to agent** copies a compact JSON export (confirmations with the deep-copied object, answers, decisions, notes, attachments, status marks, revocations). If the clipboard is blocked, the same JSON appears in the page.

4. **The agent re-checks, then acts.** A confirmation is valid only while it still matches. If the object changed, the agent re-asks.

The one-page contract is [AGENTS-lite.md](AGENTS-lite.md). Longer habits and guardrails: [AGENTS.md](AGENTS.md).

## Exact confirmation, in three lines

- **Confirm as is** stores a **deep copy** of the package’s `object`.
- That confirmation is valid **only while the copy JSON-equals** the current object (see `jsonEqual` in `src/model.js`).
- If the agent changes any field, the card reads **Confirmation expired — object changed** and lists the keys that moved. Changing `object` after a confirm is allowed and expected — it puts the item back in the inbox.

## What’s in the board

- **Inbox.** Open, waiting, and resolved. Three panes: the list, the ask, the properties. A section header collapses that group. Alt-click collapses or expands every section. The choice stays in this browser, per project.
- **Exact confirmation.** Confirm as is copies the object. A later edit expires it.
- **Focus mode.** `f` opens one pending item on a centered card. `1` `2` `3` choose, `y` confirms, Esc closes.
- **Decisions.** Options, one recommendation, an optional note.
- **Blockers and diffs.** Optional. A before/after diff appears only when the fields are there. Unchanged rows stay collapsed. Issue, pull request, and Linear links are chips. The page does not fetch them.
- **Charts and diagrams.** Bars, a line, a small diagram, or a tradeoff table on an item, an option, or a recorded decision. See [docs/VISUALS.md](docs/VISUALS.md).
- **Agent tree.** Optional `agent`, `group`, and `parentAgent`. Several JSON files can merge into one project.
- **Models** (was Stack; `#stack` still works). Which AI providers are connected (`providers`: connected, limited, disabled, not configured, with a note and a reset date), which models are really used (`usage`: runs per day, 7-day and sprint totals, share, last used, idle flags), and when and why each is used (`routing` as a table; per item `model`, `reviewer`, `modelWhy`). Model and effort stay `auto` or fixed. A change leaves as a `routingOverride` in the answers export. The Overview has a Models card. `project.locale: "es"` translates the navigation, titles and this view.
- **Home, Reference and Goals.** Optional `project.home` picks the opening view; the Overview is a real home (needs you first, in progress, latest, calendar, progress by lane and group, goals). `panels` publish tables, lists, text and cards as a Reference view or on the home. `goals` show baseline, target and current with progress bars. Items can carry `rigor` (with a filter), `deps` and `doneWhen`. See [docs/data-model.md](docs/data-model.md).
- **Decisions.** Optional `register`: numbered decisions with search, who/kind/item/date filters, grouped by day and linked to items. Your own confirmations and answers are listed too.
- **Roadmap.** Timeline or Pipeline. The pipeline shows group, item, and pull requests with stage chips (`project.stages`), a funnel, and stage filters. Group by lane, by agent, or not at all, each group with a progress bar by status and an overall progress line. **Everything** shows every sprint, undated items and hidden groups at once. A bar shows Merged, `2/3 merged`, or In review. It does not set the order of work.
- **Project color.** Optional `project.color`, or a stable color from the id. It marks the switcher, the header, and Needs you. A local override stays in this browser.
- **Analytics.** Counts from the board and optional `repoActivity`, plus merged per day with a 7-day average, cycle, queue and CI time, throughput per lane, the stage funnel, and a burn-up from `snapshots`. Empty sections name the field they need. No calls to GitHub. A linked pull request without an `updated` time counts in the totals and by group; with `updated` it also lands on the day and hour charts.
- **Projects.** Several boards on one link. One project hides the switcher. `p` opens the list. Each project remembers its own sprint in view and filters in this browser. **Add project…** (and Sprint settings → Projects) sends a request to the coordinator; the page does not create boards.
- **Sprints.** The header switcher shows the previous, current and next sprint; the sidebar card steps through all of them; **All** opens the full history. Every view follows the sprint in view, and a past or planned sprint shows a read-only banner. Sprint settings → Next sprint requests next month's sprint through the answers export. See [Sprints and months](#sprints-and-months).
- **Attachments.** Links in the JSON, or files you add in this browser. They leave with the answers export.
- **Search and a short tour.** `⌘K` finds a view or an item. The tour runs once. Light, dark, and 375px.

## Several projects

`boards.json` lists them:

```json
{ "boards": [
  { "id": "quarry", "name": "Quarry", "src": ["data/sample.json", "data/quarry-group.json"] },
  { "id": "lumen", "name": "Lumen", "src": "data/lumen.json" }
]}
```

`id` matches `project.id`. `src` is one same-origin JSON file, or a list of them. A list is one project: the files merge by id, and each coordinator writes only its own file. The modular page loads `boards.json` when nothing else is inline. `?data=` still opens one file. `?boards=` opens a different index.

The address is `#/p/<id>/<view>`. An old `#inbox` link opens the main project, or the first one in the index. **Set as main** stores that choice in `decision-board:last-project`. Each project keeps its own overlay, `decision-board:overlay:<id>`. **Needs you** lists open items from every current sprint, tagged with the project.

The single file does not fetch. It carries `<script type="application/json" id="board-index">` and one block per source (`data-project`). There each `src` entry is the block id, not a URL. One `#board-data` block and no index is still one project. Host notes: [docs/HOSTS.md](docs/HOSTS.md). Pings and the example webhook are in [docs/NOTIFICATIONS.md](docs/NOTIFICATIONS.md).

A single file with two projects (what a coordinator script emits):

```html
<script type="application/json" id="board-index">
{ "boards": [
  { "id": "atlas", "name": "Atlas", "src": ["coordinator"], "color": "#0b7a55" },
  { "id": "beacon", "name": "Beacon", "src": ["beacon"] }
]}
</script>
<script type="application/json" id="board-data" data-project="coordinator">{ …board whose project.id is "atlas"… }</script>
<script type="application/json" data-project="beacon">{ …board whose project.id is "beacon"… }</script>
```

**Adding a project.** The page has no backend, so it never creates one. **Add project…** in the switcher (or Sprint settings → Projects) records a `requests` entry `{ "type": "project", "project": { "id", "name" }, "text" }` in the answers export and the inbox. The coordinator then provides the board JSON for that project and adds it: a row in `boards.json` plus the data file (modular page), or an index row plus a `data-project` block (single file), and republishes. Until then the request shows **Waiting for the coordinator** in Sprint settings.

## Sprints and months

`sprints[]` holds every sprint the board knows; `currentSprint` is the one agents write to. Relative to it, an earlier start is **past** and a later one is **planned**. Both open read-only. The sprint in view lives in the address (`?sprint=<id>`), so every view follows it: the Overview, Inbox, Analytics, Roadmap, Who's doing what, Models, and Sprint settings scope to it, and views that are not per sprint (Log, Goals, Reference, Decisions) keep showing the banner so you know which sprint the rest of the board is on.

- **Header switcher**: the previous, current and next sprint plus the one in view, in date order; a planned sprint carries a *planned* tag; **All (n more)** opens Sprint settings, which lists the full history.
- **Sidebar card**: ‹ and › step to the previous and next sprint in date order.
- **Banner**: *Viewing a past sprint · read-only* or *Viewing a planned sprint · agents still write to …*, with a link back to the current one.
- **Next sprint**: Sprint settings suggests the next one (the day after the last sprint ends, same length; a month is named after its month) and **Request this sprint** records `{ "type": "sprint", "sprint": { "id", "name", "start", "length" }, "text" }` under `requests`. The coordinator adds that sprint to `sprints[]` and republishes. When a planned sprint already exists, Settings links to it instead.
- **Starting a new month** stays an agent action: the coordinator sets `currentSprint` to the new id (and moves or creates items with `sprint` set to it). Past sprints stay in `sprints[]` with their items, so history keeps working.

The data model is one JSON document, validated by [`schema/board.schema.json`](schema/board.schema.json). Details: [docs/data-model.md](docs/data-model.md). A file with only `project.id`, `project.name`, and items of `id` plus `title` also opens. The page fills a sprint and the other defaults. See [AGENTS-lite.md](AGENTS-lite.md) and [data/lite-example.json](data/lite-example.json).

## FAQ

**Why not a GitHub issue or Linear?**  
Those track work. They do not bind an approval to one exact payload, or expire it when a field changes. Keep your tracker; use this as the inbox for agent asks.

**Where are my answers stored?**  
In this browser (or `window.storage` on a Claude artifact), not in the git repo. The UI never writes the board JSON. Export before you switch machines or clear site data. If storage is unavailable, a banner tells you to copy answers before closing.

**How does the agent read answers?**  
It cannot see `localStorage`. You paste the export (or open a prefilled issue when `project.repo` is a `github.com` URL). Before acting, it must compare `confirmation.object` with the current package using `jsonEqual`.

**Is agent-written data safe to render?**  
Everything from the board is rendered as text, or as SVG the page draws from a visual spec. The page never inserts board data as HTML. Only `http` and `https` URLs become links. Colors must be `#rgb`, `#rrggbb`, `#rrggbbaa`, or a known token such as `ink`. Anything else falls back to a neutral color. Do not treat a confirmation as proof that a payload is wise — only that it still matches what you saw.

**Is there an npm package?**  
No. This is a template you host, not a library you install. Dev dependencies are for CI and tests only.

**Can I open the files from disk?**  
Open `decision-board.html`. The modular `index.html` needs a static server.

**The live demo requests a font?**  
Geist is optional. The single-file board never requests it. The modular page requests it only over `http`/`https`, and skips it when the document has `data-fonts="off"`. The system font stack is the fallback.

## Roadmap

Still open:

- A file-backed adapter so an agent can read answers without a paste
- Live issue and pull request state
- A CLI to append items

Ideas and pull requests are welcome.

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
scripts/inbox-server.mjs  optional local inbox on 127.0.0.1 (Node built-ins only)
src/app.js            routing, sidebar, palette, keyboard
src/catalog.js        project index and #/p/<id>/<view> routes
src/boards.js         where the page finds its boards
src/tour.js           first-run coach marks
src/prefs.js          onboarded flag, checklist, sound, tab title, main project
src/sound.js          optional Web Audio tones
src/store.js          adapter interface and the local adapter
src/dbsync.js         optional writes to a Claude Artifact database
src/localinbox.js     optional local inbox transport and the fallback order
src/model.js          pure derivations: whose turn, confirmation validity, dates
src/visuals.js        bars, lines, diagrams, and tradeoff tables
src/h.js              DOM helper and icons
src/views/*.js        one file per screen
src/styles.css        the design system
data/sample.json      fictional sample project (Quarry), the top coordinator's file
data/quarry-group.json  group coordinator file merged into Quarry
data/lumen.json       second fictional sample (Lumen)
boards.json           the two-project index
INSTALL-FOR-AGENTS.md give this file to an agent to install the board
schema/               JSON Schema for the board
docs/                 data model, visuals, hosts, answer export, adapters, screenshots
skills/               agent skill for writing a visual spec
test/                 node --test for the storage chain and the export
tests/                model, schema, and Playwright smoke
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Ground rules: no runtime dependencies, no build step for the app, board data is always text, confirmations stay strict, sample data stays fictional.

## License

[MIT](LICENSE)
