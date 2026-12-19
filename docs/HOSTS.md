# Run Decision Board on any host

Decision Board is a static page: vanilla ES modules, no build, no dependencies.
Agents own the board JSON. The UI never writes it. What the human does
(confirm, answer, note, status, sprint edit) stays in a separate overlay.

Checked against the host docs linked at the bottom on 6 December 2026.

## What works today

Two ways to open it.

| Way | Files | When |
|---|---|---|
| Modular | `index.html`, `src/`, `data/sample.json` | A static server on one origin: a laptop, GitHub Pages, a container. |
| Single file | `decision-board.html` | Disk (`file://`), or a host that can hold only one HTML file. |

`npm run bundle` rebuilds `decision-board.html` from the modular sources. The modular page has no build step and no runtime dependencies. The bundle is a convenience artifact. It inlines the CSS and the modules, and it does not request Google Fonts. Geist is optional on the modular page too: the request runs only for `http` and `https`, and only when the document does not set `data-fonts="off"`. The system font stack is the fallback.

The modular page, served over `http` or `https`, loads `src/*.js` and fetches `boards.json` (or one board with `?data=`, or `data/sample.json` when there is no index). Opening `index.html` from disk does not work: the browser blocks `fetch` on `file://`. Open `decision-board.html` instead.

The page picks its boards in this order. A hit does not fall through to a later fetch. Inline JSON never fetches, so a single file and an artifact host stay offline.

1. **`#board-index`** — `<script type="application/json" id="board-index">` with `{ "boards": [{ "id", "name", "src" }] }`. `src` is one source or a list. Each entry is another block’s `data-project` id, or a same-origin URL. A list is merged into one project. A parse error stays on the page.
2. **Several `[data-project]` blocks** — each `<script type="application/json" data-project="…">` is one board, when there is no index and there are at least two.
3. **`#board-data`** — one board, the previous single-file path. A parse error does not fall through to `fetch`.
4. **`?data=<url>`** — one same-origin board. A cross-origin value is refused.
5. **`?boards=<url>`** — a same-origin index, then each `src`.
6. **`boards.json`** — the same index, next to the page. A missing file falls through.
7. **`data/sample.json`** — one board, when none of the above is present.

One board keeps today’s links (`#inbox`, `#analytics`). Two or more use `#/p/<id>/<view>`. An old `#inbox` opens the main project (`decision-board:last-project`), or the first board in the index. **Set as main** changes that key. The overlay key is still `decision-board:overlay:<project.id>`, one per project.

The bundled `decision-board.html` has the index and both sample boards inline, so it does not fetch. The modular page uses steps 4–7.

Rewriting the board JSON does not erase the overlay. The agent cannot read
the overlay by itself. The human sends it with **Send answers to agent**.

## Storage and export

`createLocalStore` in [`src/store.js`](../src/store.js) tries hosts in this order:

1. **`window.storage`** — the Claude artifacts async key-value API. Used only when `get` and `set` are both functions and the key is legal for that API (no spaces, slashes, or quotes, at most 200 characters). Calls pass `shared: false`, so the value stays with this visitor. A missing key throws; that means the overlay is empty, not that the host failed. A hard failure (quota, an internal error) skips this host.
2. **`localStorage`** — browsers and GitHub Pages, and any webview that actually persists it. A host that allows reads and throws on writes is skipped.
3. **Memory** — this page only. Reloading clears it.

The key is always `decision-board:overlay:<project.id>`. The value is version 1: `v`, `confirmations`, `decisions`, `answers`, `notes`, `attachments`, `statuses`, `sprints`, `revocations`. Human attachments live only in this overlay. The overlay also keeps `delivered` (`{ entryId: iso }`): when a host channel took an entry. The page uses it to mark every other entry **Not sent to the agent**, and it is never part of the export.

When the page is on memory, a banner stays up: **Not saved here — copy your answers before closing**, with an Export button. It does not block the board.

**Send answers to agent** is in the sidebar, the mobile header, and the command palette:

- The page builds one JSON export and copies it to the clipboard. A toast says “Answers copied”.
- If the clipboard is blocked, the same JSON opens in a dialog, in a read-only text box the human can select.
- If `project.repo` is an `http` or `https` URL on `github.com` (`owner/name`, optional `.git`), **Open as GitHub issue** opens a prefilled new-issue page. The page does not call the network. The link is passed through `safeUrl`. A body that would make the URL longer than 7,500 characters stays in the dialog instead.

The export is only these fields:

```json
{
  "project": { "id": "quarry" },
  "exportedAt": "2026-12-06T12:00:00.000Z",
  "confirmations": [{ "id": "c-…", "item": "DAT-7", "at": "…", "object": {} }],
  "answers": [],
  "decisions": [],
  "notes": [],
  "attachments": [{ "id": "f-…", "item": "DAT-7", "at": "…", "name": "screenshot.png", "type": "image/png", "size": 184320, "url": "data:image/png;base64,…" }],
  "revocations": []
}
```

`confirmations[].object` is a deep copy of the package object at the moment of confirmation. `attachments` are the human’s files, including data URLs. Statuses and sprint edits stay on the host; they are not part of the handoff. The procedure for reading this JSON is [AGENTS-lite.md](AGENTS-lite.md). The sample board’s `project.repo` is `https://git.example.org/quarry/quarry`, so **Open as GitHub issue** stays hidden there.

## Artifact hosts: one file, one block

Claude Artifacts, ChatGPT canvas, and any other host that accepts a single HTML blob use `decision-board.html`.

Copy that file. For one project, replace **only** the contents of `<script type="application/json" id="board-data">`. For several, edit `#board-index` and each `data-project` block. `src` in the index is the block id (`quarry`, `lumen`), not a URL. Do not edit the CSS, the module script, or the shell. The JSON must stay valid. `<` in the JSON is written as `\u003c` so the block cannot close the script tag or start an HTML comment. After `JSON.parse`, those characters are `<` again. Do not add a `fetch`: the host may not allow it, and the page will not use it while the index is inline.

The page is under 16 MiB with the sample board. Keep the replacement JSON inside that budget. With the defaults, the file makes no network request: no fonts, no `fetch` of the board, no CDN script. Sprint settings can turn on Mermaid rendering. That loads one pinned script, and only on an `http` or `https` page. `file://` and an offline browser keep the diagram as text.

### Prompt for an agent

```
Use decision-board.html as the board. Replace only the contents of
<script type="application/json" id="board-data"> with the board JSON.
Do not edit any other part of the file. Do not add network calls, fonts,
or a fetch of the board. The page never writes the board JSON. When I
send the answers export, re-check each confirmation with jsonEqual
against the current package object before you act.
```

## Planned, not in this repository yet

| Feature | What it will do |
|---|---|
| File-backed overlay | A file the agent can read on each loop, instead of a paste. |

---

## Claude Artifacts

### Constraints

[Claude's artifact page constraints](https://code.claude.com/docs/en/artifacts)
(read 6 December 2026):

- One self-contained page, no backend, so it cannot serve the repository's
  module files as separate routes.
- `fetch`, XHR, and WebSocket reach only the page's own origin and the
  Google Fonts hosts. External images are blocked. Scripts may load from
  cdnjs, unpkg, the Tailwind CDN, the jQuery CDN, and selected jsDelivr
  paths such as `/npm/`. Everything else is inlined; images are data URIs.
- The page cannot start its own download. A generated file needs the
  downloads capability, which Claude declares at publish time.
- The rendered page must be 16 MiB or smaller.
- Published source is one `.html`, `.htm`, or `.md` file.

That page does not mention browser storage. The artifact runtime does expose
`window.storage` (`get`, `set`, `delete`, `list`) for values that should
outlive a reload. `localStorage` behavior varies by sandbox and should not
be the plan: some builds accept a write that does not persist. Prefer
`window.storage` when it exists. The public constraints table does not
document quotas; treat size limits you have not measured as unknown.

### (a) Get the board running

Paste `decision-board.html` as the artifact. The board is already in
`#board-data`. To publish a different board, replace only that block, then
paste the file. Use the [prompt above](#prompt-for-an-agent).

The source already stores the overlay with `window.storage`, then
`localStorage`, then memory, and shows the banner when only memory works.

### (b) How the agent updates the board

Claude rewrites the artifact. The board JSON lives inside
`<script type="application/json" id="board-data">`. An update replaces that
JSON and republishes. The overlay stays in `window.storage`, keyed by
`project.id`, so a republish does not wipe answers — once the adaptation
actually stores them there.

### (c) How answers get back

| Path | Status |
|---|---|
| Operator copies the overlay JSON out of the page and pastes it into the chat | Available. **Send answers to agent** copies it. If the clipboard is blocked, the same JSON is in the dialog. |
| Agent reads `window.storage` from outside the page | Not documented on the public constraints page. Do not depend on it. The key, if an adaptation can call the API, is `decision-board:overlay:<project.id>` with `shared: false`. |

### Copy-paste prompt

```
Use decision-board.html as the board. Replace only the contents of
<script type="application/json" id="board-data"> with the board JSON.
Do not edit any other part of the file. Do not add network calls, fonts,
or a fetch of the board. The page never writes the board JSON. When I
send the answers export, re-check each confirmation with jsonEqual
against the current package object before you act.
```

---

## ChatGPT canvas and code preview

Two surfaces, both sandboxed.

**Code preview** ([OpenAI Help Center, code blocks](https://help.openai.com/en/articles/20001246-working-with-writing-blocks-and-code-blocks-in-chatgpt),
updated in the first week of December 2026): HTML pages preview inside
ChatGPT. "Code previews and code execution use a sandboxed environment."
If a preview needs outside resources, ChatGPT may ask before connecting.
Workspace admins can turn execution and network access off.

**Canvas** (OpenAI Help Center article 9930697, still published and updated
in late November 2026; the English URL returned 404 on 6 December 2026, the
same article is live in other locales): React and HTML render in a sandbox.
External packages depend on the workspace's canvas network setting, which
is off by default for enterprise workspaces. ChatGPT asks before the preview
talks to a third party it does not already know. Lockdown Mode blocks
approving canvas network access
([Lockdown Mode](https://help.openai.com/en/articles/20001061-lockdown-mode)).

The help pages do not mention `alert()`, `target="_blank"`, or
`localStorage`. Independent checks of the preview
([convika, 30 November 2026](https://convika.com/guides/run-html-code-from-chatgpt-claude-gemini/))
saw `alert()` do nothing, `target="_blank"` open nothing, and `localStorage`
either throw `SecurityError` or keep values in memory until reload. Plan for
that: no modal dialogs, no new tabs, and do not treat storage as durable.

### (a) Get the board running

Paste `decision-board.html` into a code block or a canvas and open the
preview. Do not point it at `data/sample.json`. A multi-file `fetch` will
not resolve inside the sandbox.

A share link shows the conversation, not a hosted app. For a durable board,
publish the same files on a static host and use the preview only to look.

### (b) How the agent updates the board

The agent edits the HTML block. The operator switches to Preview again.
There is no board file on disk for the model to patch unless the operator
pastes one back.

### (c) How answers get back

| Path | Status |
|---|---|
| Operator pastes the overlay JSON into the chat | Available. **Send answers to agent** copies it. On memory, the banner stays up; a reload can drop the overlay. |
| Agent reads the preview's storage | Not available. The preview is a sandbox with no API back to the chat. The help articles above describe no way for preview code to send a message, call a tool, or set state the model reads; "When you ask a follow-up question in that chat, ChatGPT can use your latest edits" covers edits to the block's text, not what the running preview does. For automatic delivery, serve the board as a ChatGPT app (next section). |

### Copy-paste prompt

```
Use decision-board.html as the board. Replace only the contents of
<script type="application/json" id="board-data"> with the board JSON.
Do not edit any other part of the file. Do not call alert(), do not use
target="_blank", and do not fetch other origins. When I send the answers
export, re-check each confirmation with jsonEqual against the current
package object before you act.
```

---

## ChatGPT app (Apps SDK component)

When an MCP server you control serves `decision-board.html` as an Apps SDK
component, ChatGPT gives the page a `window.openai` bridge and the entries
reach the agent with no paste. Sources, read on 6 December 2026:

- [Apps SDK reference](https://developers.openai.com/apps-sdk/reference):
  `callTool(name, args)` "Invoke another MCP tool from the widget (mirrors
  model-initiated calls)"; `sendFollowUpMessage({ prompt, scrollToBottom })`
  "Ask ChatGPT to post a message authored by the component";
  `setWidgetState(state)`, `widgetState`, `toolOutput`. The page notes that
  `window.openai` is the legacy API and that new UI should prefer the MCP
  Apps bridge where it has an equivalent.
- [Build your ChatGPT UI](https://developers.openai.com/apps-sdk/build/chatgpt-ui):
  widget state `modelContent` is "Text or JSON the model should see";
  `privateContent` is "UI-only state the model should not see".
- [MCP Apps](https://modelcontextprotocol.io/docs/extensions/apps): the host
  "MUST reject `tools/call` requests from apps for tools that don't include
  `"app"` in visibility." Give the submit and ack tools
  `_meta.ui.visibility: ["app"]` (or `["model", "app"]`); older ChatGPT
  integrations read `_meta["openai/widgetAccessible"]: true`.

What the page does (detected when `window.openai` is present and there is
no `window.claude.use`):

| Channel | When | What the agent gets |
|---|---|---|
| `callTool(submitTool, { entry })` | Default. `submitTool` is `project.chatgpt.submitTool`, default `decision_board_submit`. | One call per entry. The tool stores it in your server's inbox. |
| `callTool(ackTool, { projectId })` | After each submit and on `openai:set_globals`. Default `decision_board_acks`. | Returns `{ acks: [{ id, ackAt, ackBy }] }` ([schema](../schema/inbox-acks.schema.json)). The page shows "Received by agent". |
| `sendFollowUpMessage({ prompt })` | `callTool` is missing, or the submit tool fails or returns `isError`. Batched (600 ms). | A message whose first line starts `decision-board-inbox v1:` and ends with one fenced JSON block `{ "decisionBoardInbox": [entry, ...] }`. |
| `setWidgetState({ ..., modelContent: { decisionBoardInbox: { <projectId>: [entry, ...] } } })` | Always, for un-acked entries, capped at 12,000 characters (oldest dropped first). | The pending entries, as model-visible widget state. |

Every entry is the same document as the artifact database:
[`schema/inbox-entry.schema.json`](../schema/inbox-entry.schema.json). In
follow-up mode the page has no ack channel unless the agent re-renders the
board with `decisionBoardAcks` in the tool output; the agent replies in
chat instead. A plain canvas or code preview has none of this.

---

## Codex

### Constraints

[Inside the Codex sandbox](https://openai.com/index/inside-the-codex-sandbox/)
(18 November 2026) and the [sandbox guide](https://learn.chatgpt.com/docs/sandboxing):
with a repository as the workspace, the default profile may write inside that
workspace and keeps `.git` and `.codex` read-only. Network is off unless the
operator allows it. The agent can read and edit the board file directly.

### (a) Get the board running

Clone the repository into the workspace. Serve it with a local static server
(`python3 -m http.server 8000`). That server needs network or a local listen,
which may ask for approval because the default sandbox disables network.
Open `http://localhost:8000`. If the sandbox cannot listen, open
`decision-board.html` from disk and replace only the `board-data` block.
`index.html` from `file://` still will not fetch the board.

### (b) How the agent updates the board

The agent edits `data/sample.json`, or a copy such as `data/board.json`
opened with `?data=data/board.json`. It commits that file if the operator
wants the change kept. It does not write the overlay.

### (c) How answers get back

| Path | Status |
|---|---|
| Operator uses **Send answers to agent** and pastes the export, or saves that JSON as a file in the workspace | Available |
| A file the agent commits and reads on each loop | Planned (file-backed adapter) |
| Prefilled GitHub issue | Available when `project.repo` is an http(s) `github.com` repository. The page does not call the network. |

`localStorage` belongs to the browser, not to the workspace. Codex will not
see a click until the operator puts the overlay somewhere it can read.

### Copy-paste prompt

```
Clone https://github.com/f0x1777/decision-board and serve it with
python3 -m http.server 8000. Own data/sample.json: add items, packages,
and questions there. Do not write the overlay. When I paste the
decision-board:overlay JSON, apply those answers and re-check any
confirmation with jsonEqual before you act.
```

---

## Grok Bot

### Constraints

[Use the computer and apps](https://docs.grok.com/grok-bot/computer-and-apps)
(updated 1 December 2026): a Bot has a persistent cloud computer with a
browser, a shell, and a filesystem. Durable files go in `/workspace`. Files
and signed-in browser sessions survive across tasks and are shared by every
Bot on the account. A GitHub connector can be granted per repository; it
does not replace the filesystem.

The changelog is a product log, not a storage spec. Do not assume a Bot can
read a browser's `localStorage` unless it is driving that page.

### (a) Get the board running

Clone the repository under `/workspace` and serve it with a static server.
Open the served URL in the Bot's browser, or on your own machine if the port
is reachable. If it is not, open `decision-board.html` and replace only
the `board-data` block. `index.html` from `file://` will not fetch the board JSON.

### (b) How the agent updates the board

The Bot edits the JSON file in `/workspace` and can commit it when GitHub
access is granted. The UI keeps reading that file on load. Human actions
stay in the overlay.

### (c) How answers get back

| Path | Status |
|---|---|
| Operator uses **Send answers to agent** and pastes the export into the Bot chat | Available |
| Bot reads a file the operator saved into `/workspace` | Available, if you save it there yourself |
| File-backed overlay the UI writes and the Bot reads | Planned |
| Prefilled GitHub issue | Available when `project.repo` is an http(s) `github.com` repository. The page does not call the network. |

### Copy-paste prompt

```
Clone https://github.com/f0x1777/decision-board into /workspace and serve
it with python3 -m http.server 8000. Update the board JSON in the repo when
the board changes. Leave the overlay alone. I will paste
decision-board:overlay JSON back into this chat; read answers from that
paste, and treat a confirmation as valid only while its object JSON-equals
the package object.
```

---

## GitHub Pages

### Constraints

[GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
and [Creating a GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site):

- Static files only. No PHP, Ruby, or Python on the server.
- One user or organization site per account. One project site per repository,
  at `https://<owner>.github.io/<repo>/`.
- Published site at most 1 GB. Soft bandwidth limit 100 GB per month.
  Deploys time out after 10 minutes.
- The entry file is `index.html` at the top of the publishing source.
- A branch source runs Jekyll unless the source contains an empty
  `.nojekyll`. This repository has `.nojekyll` at the root, so publish from
  the repository root on `main`, not from `/docs` (that folder is these
  documents, and it has no `index.html` for the app).
- The site is a normal `github.io` origin. `localStorage` works. The pages
  docs do not offer custom response headers; this app does not need them.
- Changes can take up to 10 minutes to appear. A push made with
  `GITHUB_TOKEN` does not start a Pages build.

### (a) Get the board running

Push the repository and set Pages to deploy from the root of `main`.
Open `https://<owner>.github.io/<repo>/`. Forks on GitHub Free must be
public. The live demo of this repository is
`https://f0x1777.github.io/decision-board/`. `decision-board.html` is also
in the published tree. It is the file to copy into an artifact host. The
site itself keeps using `index.html`.

### (b) How the agent updates the board

The agent commits the board JSON and pushes. Pages serves the new file
after the deploy. The overlay in the operator's browser is untouched.

### (c) How answers get back

| Path | Status |
|---|---|
| Operator uses **Send answers to agent** and pastes the export, or files it as an issue | Available |
| Prefilled "new issue" link whose body is the export | Available when `project.repo` is an http(s) `github.com` repository. The page does not call the network. |
| Agent reads `localStorage` from the published site | Not available. The agent sees the repository, not the browser. |
| **GitHub inbox**: each entry becomes a comment on an inbox issue, written from the browser with a token the operator pastes once | Available when the board JSON has `project.github: { owner, repo }`. See below. |

#### GitHub issue link (default with `project.github`, no token)

Nothing is stored on the device. Each saved entry opens `https://github.com/<owner>/<repo>/issues/new` prefilled (title, label `decision-board-entry`, body) in a new tab, or the same tab on a phone; GitHub's own session authenticates and the operator taps Submit new issue. The page makes no API call. Links stay under 7,000 characters (GitHub's limit is about 8 KB); bigger entries are sent compact with a sha256 of the cut fields. Delivery cannot be observed from a static page, so entries stay pending until the agent lists them in `project.github.acks`. Agent side: [INSTALL-FOR-AGENTS.md § 5d](../INSTALL-FOR-AGENTS.md).

#### GitHub inbox (automatic, no paste)

Pages has no backend, so the browser calls the GitHub REST API itself.
Sources, read on 6 December 2026:

- [CORS](https://docs.github.com/en/rest/using-the-rest-api/using-cors-and-jsonp-to-make-cross-origin-requests):
  "The REST API supports cross-origin resource sharing (CORS) for AJAX
  requests from any origin", and `Authorization` is an allowed header.
- [Fine-grained tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens):
  "Each token can be further limited to only access specific repositories",
  with the `Issues` permission at `read` or `write`.
- [Permissions per endpoint](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens):
  creating an issue (`POST /repos/{owner}/{repo}/issues`) needs Issues:
  write. Creating an issue comment
  (`POST /repos/{owner}/{repo}/issues/{issue_number}/comments`) is listed
  under both Issues and Pull requests with the "any one of a set" mark, so
  Issues: write is enough. If GitHub answers 403, the
  `X-Accepted-GitHub-Permissions` response header names what it wants.
- [Issue comments](https://docs.github.com/en/rest/issues/comments): list
  comments with `since`.

Why a pasted token and not something else:

- **OAuth web flow:** "CORS pre-flight requests (OPTIONS) are not supported
  at this time" ([authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)),
  and the code exchange needs a client secret, which a static page cannot keep.
- **OAuth device flow:** it needs no client secret. The same page is silent
  on CORS for `github.com/login/device/code` and
  `github.com/login/oauth/access_token`, and it describes the flow for
  "headless apps, such as CLI tools". A page cannot depend on undocumented
  CORS, so the board does not use it.
- **`repository_dispatch`:** needs Contents: write
  ([docs](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event)),
  which is a much wider scope than Issues, and the agent would still need a
  workflow to store the payload.
- **Discussions:** GraphQL only, with no gain over an issue.

How it works:

1. The board JSON names the repository: `"project": { ..., "github": { "owner": "...", "repo": "...", "issue": 12, "agents": ["your-agent-login"] } }`. `issue` and `agents` are optional. **No token goes in the JSON**; the schema rejects one.
2. The operator clicks **Connect GitHub inbox** once and pastes a fine-grained token: **only that repository**, **only Issues: Read and write**, with a short expiry. The prompt says so. The page keeps it in that browser's `localStorage` under `decision-board:github-token:<owner>/<repo>` and refuses anything that is not a `github_pat_` token. **Forget GitHub token** removes it.
3. The page checks the token once with `GET /repos/{owner}/{repo}`. If that fails, nothing is sent and the export stays the only channel.
4. On each action the page posts one comment to the inbox issue. If `issue` is not set, the page uses the open issue labelled `decision-board-inbox` whose body has `<!-- decision-board-inbox project=<projectId> -->`, or creates one. The comment is a marker line `<!-- decision-board-entry v1 -->` and one fenced `json` block. The fence is longer than any backtick run inside the block. The block holds the same document as the artifact database ([schema](../schema/inbox-entry.schema.json)).
5. The agent acks by commenting a line `decision-board-ack <entryId>` (optionally `by <run id>`). The page reads comments on load and every 60 s while visible, and shows "Received by agent". With `agents` set, it only counts ack lines from those logins.

The token is only ever sent to `https://api.github.com`, in the
`Authorization` header, with `credentials: "omit"` and no referrer. The
content security policy allows `connect-src 'self' https://api.github.com http://127.0.0.1:*`
and nothing else. Anyone with the browser profile can read the token, so
use a short expiry and the single-repo, Issues-only scope. **On a public
repository anyone can comment**: the agent must only act on entry comments
whose author is the operator's login.

### Copy-paste prompt

```
This board is the static site at the GitHub Pages URL I give you. Edit the
board JSON in the repo and push to the Pages source branch. Do not expect
to see my clicks in the repo. I will paste the decision-board:overlay JSON
or file it as an issue; apply that, and do not act on a confirmation whose
object differs from the current package.
```

---

## Any other static host

If the host can serve the files at one origin (a laptop, a container, Pages
on another vendor), use the same loop as GitHub Pages: the agent writes the
JSON, the human decides in the browser, and **Send answers to agent**
brings the export back as pasted JSON.

If the host only accepts one HTML blob (another artifact or canvas product),
copy `decision-board.html`, replace only the `board-data` block, and use the
[prompt above](#prompt-for-an-agent).
