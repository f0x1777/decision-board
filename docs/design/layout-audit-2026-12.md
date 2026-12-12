# Layout audit, December 2026

This audit looks at every screen of the board as a product, not as a set of
features. It merges two independent reviews: a screen-by-screen pass with
rendered screenshots (dark and light, 1440 px and 400 px) and a separate
information-architecture audit by another model family. Both used a large
real deployment as the test case: about 200 items in one sprint, a dozen
lanes, nine goals, five agent panels, daily snapshots, more than a thousand
repository events and a few hundred published decisions. Examples below are
generic.

The guiding rule: a screen answers one question first, and everything on it
earns its space. Prefer removing, regrouping and reordering over new machinery.

## What was wrong, screen by screen

### Overview (the home)

Purpose: tell the operator, in one viewport, what needs them, what is at
risk, and whether the sprint will land. Used every time the board opens.

- A wall of equally weighted cards. The decision card spanned two grid rows,
  so its height depended on its neighbours: two decisions sat in a tall,
  mostly empty box next to a twelve-row lane list.
- The same counts in four places (headline, KPI strip, progress card,
  sidebar), with different definitions: "45 in progress" in one tile, "43" in
  the In progress list (it excluded items waiting on the operator), "60%" in
  the card and "61%" in the sidebar (one rounded down, one rounded).
- The headline said "2 things need you before Dec 14" when one of the two
  was due a week after the key date: false urgency.
- Nothing said what was blocked, overdue or quiet. Twenty blocked items were
  a red number with no names.
- Reference material on the home: a model policy panel of several thousand
  characters, a stale-items panel the agent wrote by hand (and that was
  already out of date), a full goals table with paragraph notes.
- The agent tree repeated the sidebar. The Latest feed showed week-old
  entries on a board updated minutes ago, which made it look abandoned.
- Labels mixed two languages on a localized board.
- On a phone the page was about 9,800 px tall.

### Inbox

Purpose: decide. Works well on desktop. Problems: on narrow screens a gap of
about 200 px opened between the header and the content (the app grid
stretched its rows on short pages); tab labels were not localized.

### Roadmap (Timeline and Pipeline)

Purpose: see schedule and delivery exposure. Three stacked control rows
(View, Show, Group) plus two rows of lane chips used the first 300 px. Many
bars are too short for their labels ("#...", "S ✓ Merged"). About half the
items have no dates and are only reachable through the Everything scope.

### Analytics

Purpose: is delivery healthy? The page opened with "Hottest hour: Fri 13:00"
as its headline: trivia as the main finding. The burn-up (the one honest
scope-versus-done chart) sat at the very bottom, after a 20-row event list.
Some panels count different PR populations without saying so.

### Goals

Purpose: are outcomes on track? Long prose values were set in a monospaced
column and broke mid-word ("deliver / ables"); every note was printed in
full; achieved goals were listed before goals at risk.

### Who's doing what (Team)

Purpose: current load per agent. Completed items filled most of each column,
burying open work.

### Models

Purpose: provider availability and usage. A stylesheet collision: the usage
bars reused the `.bar` and `.bars` class names of roadmap bars and item
charts, so they could inherit absolute positioning, and item bar charts
could inherit a 140 px maximum width.

### Decisions, Log, Reference, Settings

Readable, with smaller issues: register filters spread over three rows, log
timestamps on three lines, reference sections of very different lengths in a
two-column grid, English-only settings copy. Left for later (P2/P3).

## Plan

### P1 (done in this change)

1. Overview as an executive summary, in this order:
   - Header: the number of asks, then day of sprint, week, key-date countdown
     and when the board was last written. No "before <key date>" claim.
   - KPI tiles that link to their screen and carry one supporting fact each:
     oldest ask, items in review, done delta since the last snapshot,
     overdue and stale counts, goals at risk.
   - Needs your decision: due dates as chips, the recommended option by name,
     at most six rows. With nothing waiting it shrinks to one line.
   - Blocked and stale: overdue blocked items first, then the most work held
     up, then overdue open items, then items without an update past the
     threshold. Links to the full list.
   - Sprint progress per lane as a table with right-aligned numbers and a
     total row that matches the KPI tile.
   - Delivery: merged this sprint, one bar per sprint day, and the PR state
     mix in a single line. Done vs scope from the daily snapshots, with the
     scope growth stated in words.
   - Goals: behind and at-risk first, no notes. In progress: the same
     population as the tile, minus items already in the decision queue
     (those are counted, not listed twice). Latest: the last three days only.
   - The agent tree leaves the Overview. Long home panels start clamped with
     a Show all toggle.
2. One progress figure everywhere (`sprintProgress`), including the sidebar.
3. Overview, sidebar, inbox tabs and goal statuses localized (English and
   Spanish).
4. Mobile: the header gap on short pages is fixed; the lane table drops
   secondary columns; goals drop the value column on phones.
5. Goals view: exceptions first, prose values wrap normally, notes clamp to
   three lines with Show more.
6. Analytics: sprint progress, lanes, burn-up and flow first; the activity
   charts, heatmap and event list follow under an Activity heading.
7. Roadmap: view, scope and grouping controls share one toolbar row.
8. Team: done work collapses into a "N done" disclosure per agent.
9. Usage bars get their own class names.

### P2 (next)

- Roadmap: deadline-only items as markers, an Unscheduled list, collapsible
  groups, and bar labels that do not truncate to a single character.
- Analytics: one stated PR population per panel, local tabs (Delivery, Flow,
  Activity), remove the duplicate merged-per-day chart, collapse the heatmap.
- Localize the remaining views (analytics filters, roadmap controls,
  settings, focus mode, confirmation labels, `dueLabel`, dates through the
  active locale).
- Blocked items: show what blocks the item (its open dependencies), not only
  what it blocks.
- Decision register: search first, filters behind one control.
- Focus mode: show the same confirmation evidence as the inbox detail.

### P3

- Shorter onboarding; the checklist disappears on its own once used.
- Table sorting where it helps; refreshed README screenshots and loop.

## Checks

`tests/layout.spec.js` pins the essentials: section order, KPI tiles as links
that agree with the lane table, no item listed twice, the slim empty decision
card, clamped panels, Spanish strings, and no header gap or sideways scroll at
400 px in both themes.

Before and after screenshots of the demo board are in
`docs/screenshots/redesign/`.
