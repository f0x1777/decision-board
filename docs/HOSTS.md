# Running Decision Board in Different Hosts

This guide explains how to get Decision Board running in various artifact-style
hosts where agents generate and render interactive UI. Each section covers:

1. How to get the board running in that host
2. How the agent writes and updates the board
3. How answers get back to the agent

Decision Board is zero-build vanilla ES modules with no dependencies. The agent
owns the board JSON; human actions live in a localStorage overlay and the UI
never writes the board JSON.

---

## Claude Artifacts

**Constraints** (verified against [Claude Artifacts documentation][claude-artifacts-docs] and
[ADR-005: Storage in Claude Artifact Context][claude-storage-adr], December 2026):

- CSP allows only scripts from five CDN hosts (cdnjs, unpkg, Tailwind CDN,
  jQuery CDN, selected jsDelivr paths) and fonts from Google Fonts
- `fetch` and XHR are same-origin only; external API calls are blocked
- `localStorage` and `sessionStorage` are blocked by the sandbox attribute
- `window.storage` is Claude's persistent key-value store (async, 5 MB per key,
  200-char key limit, strings only)
- No file downloads unless the `downloads` capability is declared

**How to run it:**

1. Ask Claude to create an artifact containing the full board HTML, CSS, and JS
   inlined as a single file
2. Embed the board JSON directly in the artifact as
   `<script type="application/json" id="board-data">...</script>` (planned)
3. The UI reads from `window.storage` for overlay persistence when
   `localStorage` is unavailable

**How the agent writes the board:**

The agent regenerates the artifact with the updated board JSON. Each update
replaces the entire `<script id="board-data">` block.

**How answers get back to the agent:**

| Method | Status |
|--------|--------|
| Agent reads `window.storage` via artifact capability | Planned |
| "Send answers to agent" button exports JSON to clipboard | Planned |
| User pastes the JSON into the conversation | Available now |

**Copy-paste prompt:**

```
Create a Claude Artifact containing Decision Board. Inline all CSS and JS.
Embed this board JSON in a <script type="application/json" id="board-data">
tag. Use window.storage for the human overlay since localStorage is blocked.
Here is the board JSON:

[paste your board JSON here]
```

---

## ChatGPT Canvas / Code Preview

**Constraints** (verified against [ChatGPT code preview documentation][chatgpt-preview-docs]
and [Check Point security research][chatgpt-security], December 2026):

- `alert()` and other modal dialogs are blocked; the script continues silently
- `target="_blank"` links do not open new tabs
- External resource loads require user approval
- `localStorage` throws `SecurityError` or is in-memory only (data lost on
  reload, depending on the preview mode)
- Cookies fail silently
- Published links show the conversation or response; the preview itself has no
  permanent URL

**How to run it:**

1. Ask ChatGPT to generate the board as a single HTML file in a code block
2. Use the Preview button to render it inside ChatGPT
3. For persistent storage, publish the page as a share link and open it in a
   full browser

**How the agent writes the board:**

The agent regenerates the code block with the updated board JSON embedded
inline. The user clicks Preview again to see changes.

**How answers get back to the agent:**

| Method | Status |
|--------|--------|
| "Send answers to agent" button copies JSON to clipboard | Planned |
| User pastes exported JSON into the conversation | Available now |
| Agent reads from published page storage | Not available (no API) |

**Copy-paste prompt:**

```
Create a single HTML file containing Decision Board. Inline all CSS and JS.
The board JSON is embedded in a <script type="application/json" id="board-data">
tag. Use in-memory storage for the overlay since localStorage may not persist.
Show a banner when storage is not persistent. Here is the board JSON:

[paste your board JSON here]
```

---

## OpenAI Codex CLI

**Constraints** (verified against [Codex sandbox documentation][codex-sandbox-docs]
and [Codex permissions documentation][codex-permissions-docs], December 2026):

- Full filesystem access within the workspace (`.git`, `.codex`, `.agents`,
  `.aws` are read-only by default)
- Network is disabled unless explicitly allowed in the permission profile
- Commands run under a configurable sandbox policy
- The agent can read and write files directly

**How to run it:**

1. Clone the Decision Board repository or copy the files into the workspace
2. Serve the board with any static server (e.g., `python3 -m http.server 8000`)
3. The agent reads and writes the board JSON file directly

**How the agent writes the board:**

The agent edits `data/board.json` (or your custom path) directly. The UI
fetches the JSON on load.

**How answers get back to the agent:**

| Method | Status |
|--------|--------|
| Overlay file adapter: agent reads `data/overlay.json` | Planned |
| Agent reads localStorage export from a known path | Planned |
| Prefilled GitHub issue with overlay JSON | Planned |
| User copies overlay JSON from browser DevTools | Available now |

**Copy-paste prompt:**

```
Clone the Decision Board repository and serve it locally. Update the board
JSON at data/sample.json with this content. After I make decisions in the
browser, I will export the overlay JSON for you to read.

[paste your board JSON here]
```

---

## Grok Bot

**Constraints** (verified against [Grok Bot documentation][grok-bot-docs] and
[Grok Bot computer and apps documentation][grok-bot-computer], December 2026):

- Persistent cloud computer with filesystem at `/workspace`
- Browser, terminal, and file access available
- GitHub connector can list repositories, compare commits, read comments
- Files and sessions persist across tasks
- One computer shared by all Bots on the account

**How to run it:**

1. Clone the Decision Board repository into `/workspace`
2. Serve with a static server or open `index.html` in the Bot's browser
3. The agent reads and writes the board JSON file directly

**How the agent writes the board:**

The agent edits the board JSON file in `/workspace`. It can commit and push
changes if the GitHub connector is enabled.

**How answers get back to the agent:**

| Method | Status |
|--------|--------|
| File-based overlay adapter | Planned |
| Agent reads overlay from `/workspace/data/overlay.json` | Planned |
| Agent commits overlay to the repository | Planned |
| User exports overlay JSON from browser | Available now |

**Copy-paste prompt:**

```
Clone the Decision Board repository into /workspace. Serve it with
python3 -m http.server 8000. Update the board JSON as needed. After I make
decisions in the browser, read the overlay from the exported JSON.

[paste your board JSON here]
```

---

## GitHub Pages

**Constraints** (verified against [GitHub Pages documentation][github-pages-docs]
and [custom headers discussion][github-pages-headers], December 2026):

- Static hosting only; no server-side processing
- No custom HTTP response headers (CSP must use `<meta>` tag)
- `localStorage` and `sessionStorage` work normally
- Site size limit: 1 GB; soft bandwidth limit: 100 GB/month
- One user/org site per account; one project site per repository

**How to run it:**

1. Fork or clone the Decision Board repository
2. Enable GitHub Pages in repository settings (source: main branch, root or
   `/docs` folder)
3. Access at `https://username.github.io/decision-board/`

**How the agent writes the board:**

The agent commits updates to the board JSON file. GitHub Pages rebuilds and
serves the new version automatically.

**How answers get back to the agent:**

| Method | Status |
|--------|--------|
| Prefilled GitHub issue with overlay JSON | Planned |
| GitHub Actions workflow reads overlay from issue | Planned |
| User creates issue with exported JSON | Available now |
| Agent reads localStorage via browser automation | Not recommended |

**Copy-paste prompt:**

```
Fork the Decision Board repository to your GitHub account. Enable GitHub Pages.
Commit updates to data/sample.json. After I make decisions, I will create a
GitHub issue with the exported overlay JSON for you to process.

[paste your board JSON here]
```

---

## Planned Features

The following features are planned but not yet implemented:

### Single-file bundle with inline board data

```html
<script type="application/json" id="board-data">
  { "version": 1, "project": { ... }, ... }
</script>
```

The UI will read from `#board-data` when present, falling back to `fetch()` for
external JSON files.

### Storage fallback chain

The overlay will try storage backends in order:

1. `window.storage` (Claude Artifacts)
2. `localStorage` (standard browsers)
3. In-memory (ephemeral, with "not saved" banner)

### "Send answers to agent" export

A button in the UI that:

1. Serializes the current overlay as JSON
2. Copies it to the clipboard
3. Optionally opens a prefilled GitHub issue

### Prefilled GitHub issue

For GitHub-hosted boards, a link that opens:

```
https://github.com/owner/repo/issues/new?title=Decision+Board+Answers&body=...
```

The body contains the overlay JSON, formatted for the agent to parse.

---

## References

[claude-artifacts-docs]: https://code.claude.com/docs/en/artifacts
[claude-storage-adr]: https://www.alistigo.com/adrs/0005-claude-artifact-storage/
[chatgpt-preview-docs]: https://convika.com/guides/run-html-code-from-chatgpt-claude-gemini/
[chatgpt-security]: https://research.checkpoint.com/2026/chatgpt-lockdown-mode-bypass-phishing-malware-delivery-and-silent-data-exfiltration/
[codex-sandbox-docs]: https://openai.com/index/inside-the-codex-sandbox/
[codex-permissions-docs]: https://learn.chatgpt.com/docs/permissions
[grok-bot-docs]: https://grok.com/product/bot/changelog
[grok-bot-computer]: https://docs.grok.com/grok-bot/computer-and-apps
[github-pages-docs]: https://docs.github.com/en/pages
[github-pages-headers]: https://github.com/github/pages-gem/issues/415
