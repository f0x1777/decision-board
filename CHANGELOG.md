# Changelog

## Unreleased

### 0.2.1

- Analytics no longer shows "No events in this sprint yet" when the board links pull requests without an `updated` time. Those pull requests count in the totals and by group, and a note says how many lack a time. Before, a large board with only undated links looked empty. The selected day defaults to today when nothing is dated.
- Transport seam (`src/transport.js`): host channels are adapters tried in a fixed order: artifact-db, chatgpt, github, export-only.
- ChatGPT app channel. With `window.openai`, each entry goes to `callTool("decision_board_submit", {entry})`, acks come from `decision_board_acks`, pending entries sit in widget state `modelContent`, and without the tools the page posts a `decision-board-inbox v1:` follow-up message. Ack shape in `schema/inbox-acks.schema.json`.
- GitHub inbox channel for GitHub Pages and other static hosts. With `project.github: {owner, repo}` and a fine-grained token the viewer pastes once (localStorage only, sent only to api.github.com), each entry becomes a comment on the `decision-board-inbox` issue; the agent acks with `decision-board-ack <entryId>`. CSP `connect-src` now allows `https://api.github.com`.
- Optional artifact database sync. On a Claude Artifact with `db` and `user` declared, each answer, confirmation, decision, note, attachment (metadata), revocation and routing override is also written to `inbox/<projectId>/<kind>/<entryId>`, once per action. The agent acks with `ackAt`/`ackBy` and the item shows "Received by agent". Shape in `schema/inbox-entry.schema.json`. Without `db` nothing changes.
- Inbox section headers collapse and expand every item in that section. Confirm, Decide, Yours to do, and the same headers on the other inbox tabs. The state is `decision-board:collapsed-sections`, scoped per project. The board JSON is not written. Alt-click toggles every section in the list. Opening an item inside a collapsed section expands it.
- The README shows the loop animation only. Stills stay in [docs/screenshots](docs/screenshots).
- The demo loop is a new take. It folds Confirm, Decide, and Yours to do, then keeps the previous path: a chart, a diagram, focus mode, the exact confirmation, Stack, a project color, the grouped roadmap, and the answers export. `docs/screenshots/loop.gif` stays under 3 MB. `loop.webm` matches that take.

## 0.2.0 — 2026-12-06

- Several projects on one link (#11). `boards.json` or an inline index. The route is `#/p/<id>/<view>`. One project keeps `#inbox` and hides the switcher. **Set as main** stores `decision-board:last-project`. Each overlay stays `decision-board:overlay:<id>`. **Needs you** lists open items across the current sprints. The second sample is Lumen.
- A board opens from a project name and item titles (#13). The page fills a sprint, lanes, the operator, and item defaults. Problems in the JSON show in a dismissible banner and the valid items still render. Optional `project.updatedAt` shows a stale hint after `staleAfterHours` (default 24 hours). `--faint` meets 4.5:1, mobile targets are at least 44px, and `index.html` carries a Content-Security-Policy.
- Focus mode (#14). `f` shows one pending item, highest blocking impact first. `1` `2` `3` pick an option, `y` confirms the exact object, Enter accepts a recommendation, `j` `k` move, `s` skips, Esc exits. Optional `blocks` show `Blocking 3 · 2h`. Optional `recommendation` tags the option. Optional `diff` or package `before` renders as text. Work links accept `linear` and `url`. No network fetch.
- Several writers on one project (#15). Sources in `src` merge by id, and a duplicate id is named in the banner. Optional `agent`, `group`, and `parentAgent` draw the agent tree. The answers export includes `agent` when the item has one. Settings can poll for a new blocking item when the host allows fetch. [INSTALL-FOR-AGENTS.md](INSTALL-FOR-AGENTS.md) is the install runbook.
- Stack (#16). Optional `roster` and `routing`: task class to primary, fallback, and reviewer, plus one card per model, agent, or tool. `model` and `effort` are each `auto` or fixed. When `project.routingEditable` is true, a change is a `routingOverride` in the answers export, pending until the board matches it. Optional `by` counts items and pull requests on the card and in Analytics.
- Visuals inside cards (#12). Items, question options, and recorded decisions can carry a `visuals` array: `bar`, `line`, `diagram` (at most 20 nodes), or `compare`. The page draws them with its own SVG. A bad spec shows the reason. `mermaid` stays a copyable code block. Sprint settings can draw it with Mermaid 12.4.1 from a pinned CDN: off in the single-file board, on for GitHub Pages, and skipped when the host cannot load it. Focus shows the chart under the lede. See [docs/VISUALS.md](docs/VISUALS.md).
- Focus, Stack, color, and the roadmap (#18). Focus mode is a centered card on a dimmed backdrop, with progress, a close control, and one primary action on a confirmation. Unchanged before/after rows stay collapsed. Stack stays visible on a multi-source project. The status mix no longer uses the class that clipped Stack to 8px. A board with no `roster` or `routing` explains those fields. Lumen has a small roster. Optional `project.color`, or a stable palette pick from the project id, marks the switcher, the header, and Needs you. A switcher override stays in `decision-board:project-colors` and is not in the answers export. The roadmap groups by lane or agent, or not at all (`decision-board:roadmap-group`). Chips hide a group for this visit. A bar reads Merged, `2/3 merged`, or In review from its pull-request links, and does not set the order of work. A compare table keeps each word whole and scrolls sideways on a narrow card.
- Also since 0.1.0: attachments on an item, Analytics from `repoActivity` and linked pull requests, a first-run tour, a tab title with the count that needs you, and a dismissible getting-started list. The page does not call GitHub.

## 0.1.0 — 2026-12-06

First public release. A static inbox for questions, decisions, and exact confirmations.

- **Confirm as is** stores a deep copy of the package object. The confirmation stays valid only while that copy JSON-equals the current object. A changed field expires it.
- Answers stay in an overlay: `window.storage`, then `localStorage`, then memory. When only memory works, the page says “Not saved here — copy your answers before closing.”
- **Send answers to agent** copies the export. When `project.repo` is a `github.com` repository, the same JSON can open a prefilled issue. The page does not call the network.
- `decision-board.html` is one file for disk and for artifact hosts. The modular page is still `index.html` plus ES modules, with no build step and no runtime dependencies.
- Light, dark, and auto. The sample board is the fictional project Quarry.
