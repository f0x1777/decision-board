# Changelog

## Unreleased

- A compare table keeps each word whole. On a narrow card it scrolls sideways inside the chart.
- Roadmap groups by lane or agent, or not at all. The choice stays in `decision-board:roadmap-group`. Chips show or hide a group for this visit. A bar reads Merged, `2/3 merged`, or In review from its pull-request links, and the hover card repeats that. The roadmap is a visual aid and does not set the order of work.
- Stack on a multi-source project stays visible. The status mix on Overview and Analytics no longer uses the class that clipped the Stack page to 8px. A board with no `roster` or `routing` explains those fields instead of a blank page. Lumen has a small roster.
- Optional `project.color`, and the same field on a `boards.json` row or a `data-color` attribute. A missing color is a stable palette pick from the project id. The switcher can override it locally (`decision-board:project-colors`); that override is not in the answers export.
- Focus mode is a centered card on a dimmed backdrop, with progress, a close control, and key hints. One primary action on a confirmation. Unchanged before/after rows stay collapsed. Related chips show the full title on hover and focus.
- Optional `roster` and `routing` draw a Stack view: task class to primary, fallback, and reviewer, plus one card per model, agent, or tool. `model` and `effort` are each `auto` or fixed. When `project.routingEditable` is true, a change is a `routingOverride` in the answers export, shown as pending until the board matches it. Optional `by` counts items and pull requests on the card and in Analytics. A board without the fields shows none of this.
- A project may list several sources in `src`. They merge by id. A duplicate id is named in the data banner and the first copy is kept. Optional `agent`, `group`, and `parentAgent` draw an Agents tree and an inbox filter. The answers export includes `agent` when the item has one. Settings can poll for a new blocking item when the host allows fetch. `.github/workflows/notify.yml.example` posts that diff to a webhook and stays silent when the secret is empty. [INSTALL-FOR-AGENTS.md](INSTALL-FOR-AGENTS.md) is the install runbook.
- Focus mode (`f`, or Focus in the header and in search) shows one pending item at a time, highest blocking impact first. `1` `2` `3` pick an option, `y` confirms the exact object, Enter accepts a recommendation, `j` `k` move, `s` skips, Esc exits. Optional `blocks` and `blockedSince` show `Blocking 3 · 2h`. Optional `recommendation` tags the option. Optional `diff` or package `before` renders as text. Work links accept `linear` and `url`; GitHub and Linear labels come from the URL, with no network fetch.
- A lite board needs only `project.id`, `project.name`, and items with `id` and `title`. The page fills a sprint, lanes, the operator, and item defaults. Problems in the JSON show in a dismissible banner and the valid items still render. Optional `project.updatedAt` shows a stale hint after `staleAfterHours` (default 24 hours). `--faint` meets 4.5:1, mobile targets are at least 44px, the roadmap scroll fades at the edges, and `index.html` carries a Content-Security-Policy.
- Several projects from one link. `boards.json`, an inline `board-index`, or `data-project` blocks. The route is `#/p/<id>/<view>`. One project keeps `#inbox` and hides the switcher. **Set as main** stores `decision-board:last-project`. Each overlay stays `decision-board:overlay:<id>`. **Needs you** lists open items across the current sprints. The second sample is Lumen.
- Items, question options, and recorded decisions can carry a `visuals` array: `bar`, `line`, `diagram` (at most 20 nodes), or `compare`. The page draws them with its own SVG. A bad spec shows the reason. `mermaid` stays a copyable code block. Sprint settings can draw it with Mermaid 12.4.1 from a pinned CDN: off in the single-file board, on for GitHub Pages, and skipped when the host cannot load it. See docs/VISUALS.md.
- First-run tour. It spotlights the views, search, inbox, exact confirmation, attachments, send, Analytics and Settings. Skip or finish stores `decision-board:onboarded`. Replay it from Sprint settings.
- The tab title shows `(n)` when the current sprint has items that need you. `?` opens the keyboard sheet. Overview keeps a dismissible getting-started list. Feedback sounds are off until Sprint settings turns them on.
- Items can list `attachments` (`name`, `url`, optional `type` and `size`). Human files stay in the overlay, with a 400 KB file cap, 5 files per item, and 2 MB of data URLs. **Send answers to agent** includes them.
- **Analytics** reads optional `repoActivity` (pull requests and commits by lane) and linked pull requests that have an `updated` time. Decisions you make in this browser are counted there too. The page does not call GitHub.

## 0.1.0 — 2026-12-06

First public release. A static inbox for questions, decisions, and exact confirmations.

- **Confirm as is** stores a deep copy of the package object. The confirmation stays valid only while that copy JSON-equals the current object. A changed field expires it.
- Answers stay in an overlay: `window.storage`, then `localStorage`, then memory. When only memory works, the page says “Not saved here — copy your answers before closing.”
- **Send answers to agent** copies the export. When `project.repo` is a `github.com` repository, the same JSON can open a prefilled issue. The page does not call the network.
- `decision-board.html` is one file for disk and for artifact hosts. The modular page is still `index.html` plus ES modules, with no build step and no runtime dependencies.
- Light, dark, and auto. The sample board is the fictional project Quarry.
