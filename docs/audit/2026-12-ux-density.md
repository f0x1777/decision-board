# Board UX and information density audit (2026-12-19)

Scope: the board as the operator sees it, audited on a real production board
(a 9-lane sprint of over 200 items, Spanish locale, 13 open asks) at 1440 px and 390 px,
plus the sample boards in `data/`. The screenshots
come from a private board and are not committed; the findings can be reproduced
on `data/home-demo.json` and `data/sample.json`.

The operator opens the board to do two things: **decide** (what needs me, with
enough context to answer in one action) and **see progress** (is the sprint on
track, what is stuck). Everything else is reference material and should not
compete with those two for attention.

## Findings, ranked by impact

| # | Screen | Finding | Fix |
|---|---|---|---|
| 1 | Overview | Eleven cards on one page (needs, risks, progress, PRs, trend, goals, in progress, feed, calendar, groups, models) plus a five-tile KPI strip. The two things the operator came for are in the first two cards, then nine more compete for attention and make the page a scroll of about 2,800 px. | PR 1: compact Overview keeps needs, blockers and per-lane progress; the other cards sit behind one "Show more" control. |
| 2 | Overview | KPI strip repeats the heading ("13 need you" under "13 things need you"), shows "in progress" and "goals met" that no decision depends on, and each tile carries a third line of secondary text. | PR 1: compact keeps only done and blocked. |
| 3 | Overview | The lane progress table has seven columns (lane, bar, done, review, in progress, blocked, to do, %). Four of them are zero for most lanes and the bar already encodes them. | PR 1: compact shows lane, bar, done, blocked and %. |
| 4 | Inbox | The right-hand Properties column (status, needs, owner, agent, waiting on, updated, prepared, asked, window, progress steps, linked work, sprint) takes 260 px of the decision card on every item, and its content is mostly already in the card. | PR 2: compact collapses it into a "Details" disclosure under the card. |
| 5 | Inbox list | Rows show up to eight facts: kind icon, title, id, action badge, owner, summary, model chip, link count, attachment count, "Asked 3 h ago" and the same age again ("hace 3 h"). The age appears twice and in two languages. | PR 2: compact rows keep title, id, action badge, one-line summary, the asked age once, and any warning (blocking, stale, unsent, expired). |
| 6 | Inbox (mobile) | About 250 px of chrome (title, tabs, Focus, tier chips, type chips) sits above the first row. Titles are cut to one line, so two different asks can look alike. | PR 3: tighter header, tier row scrolls horizontally, two-line titles. |
| 7 | Models | The tier columns open with a paragraph of policy prose, then a boxed policy, then each model repeats "Ideal for / When to use / Prefer over others" in full. It is a reference page, but it reads as a wall of text. | PR 3: in compact, per-model guidance collapses to the model, its tier and status; the detail opens on demand. |
| 8 | Sidebar | A permanent four-line hint ("Each answer opens a GitHub issue...") sits between the actions and the navigation, and the tagline can run to three lines. | Out of this PR series (owned by the transport work on `feat/same-origin-api` and `feat/github-tokenless`): move the hint into a tooltip on the send action. |
| 9 | Roadmap | Three control groups (view, show, group), a lane filter that wraps to two rows of chips, two progress lines, a note about counting rules, then the timeline. The first row of data starts 300 px down. | PR 3: in compact, the explanatory note and the issues bar go behind the filter row. |
| 10 | Whole app | Mixed languages in one row ("Asked 3 h ago  hace 3 h", "5d late", "Window", "Needs") when `project.locale` is `es`. A viewer reads two different clocks. | Partly fixed in PR 2 (single age). The rest of the English-only strings in `inbox.js` need an i18n pass; tracked in the follow-ups below. |

Other observations that did not make the top ten:

- Contrast: secondary text (`--mute`) on the panel color is about 4.6:1, which
  passes for body text but is thin for the 12 px captions used on the KPI tiles
  and list rows. Not changed here.
- The primary action is clear on the Overview ("Revisar" in solid blue) but in
  the decision card the confirm button sits below a long object block; the card
  itself is well structured (what happens, what changes, cannot be undone,
  revert) and is kept as is.
- Analytics repeats the sprint progress already on the Overview as its first
  chart; it is a drill-down, so it is left alone.
- The Decisions (register) page prints 100 KB of text for a long sprint; it is
  an archive and is reached on purpose.

## Design decision: `project.density`

One switch, two values, so other adopters keep what they have:

- `compact` (default): decisions, blockers, per-lane progress. Secondary panels
  are one control away, never removed.
- `full`: every panel, as before this audit.

Order of precedence: the viewer's own choice in that browser
(`localStorage["decision-board:density"]`, set by the "Show the full board" /
"Show less" buttons) over `project.density` over `compact`. The existing
Playwright specs run with `full` (set in `playwright.config.js`) because they
exercise every panel; `tests/density.spec.js` covers the compact default and
that `full` restores the earlier view.

## Follow-ups not done here

- Translate the English-only strings in the inbox list and properties pane.
- Move the sidebar GitHub hint into a tooltip once the transport PRs land.
- Raise `--mute` contrast for 12 px captions.
