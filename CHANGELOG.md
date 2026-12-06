# Changelog

## Unreleased

- A lite board needs only `project.id`, `project.name`, and items with `id` and `title`. The page fills a sprint, lanes, the operator, and item defaults. Problems in the JSON show in a dismissible banner and the valid items still render. Optional `project.updatedAt` shows a stale hint after `staleAfterHours` (default 24 hours). `--faint` meets 4.5:1, mobile targets are at least 44px, the roadmap scroll fades at the edges, and `index.html` carries a Content-Security-Policy.
- Several projects from one link. `boards.json`, an inline `board-index`, or `data-project` blocks. The route is `#/p/<id>/<view>`. One project keeps `#inbox` and hides the switcher. **Set as main** stores `decision-board:last-project`. Each overlay stays `decision-board:overlay:<id>`. **Needs you** lists open items across the current sprints. The second sample is Lumen.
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
