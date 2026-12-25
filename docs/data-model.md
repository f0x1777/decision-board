# Data model

The board renders one JSON document. Agents write it; the UI never edits it.
What the human does in the UI (confirm, answer, note, change status, edit the
sprint) is kept in a separate **overlay** and merged on load. The formal schema
is [`schema/board.schema.json`](../schema/board.schema.json); the sample is
[`data/sample.json`](../data/sample.json).

## Top level

| Key | What it holds |
|---|---|
| `version` | Always `1` for now. |
| `project` | Name, operator id, timezone, optional `repo` (repository URL), optional `color`, optional `asOf` to freeze "now" for demos. A separate `updatedAt` for liveness is proposed below and is not in the schema yet. |
| `currentSprint` | The sprint agents write to. Other sprints open read-only: an earlier start reads as **past**, a later one as **planned**. |
| `sprints` | Every sprint the board keeps, past, current and planned: start date, length (1–8 weeks or `"month"`), key date, week labels, days off. See [Sprints and projects](#sprints-and-projects). |
| `lanes` | Workstreams with a colour. |
| `people` | The human operator and the agents. `kind` is `human` or `agent`. |
| `milestones` | Dated markers shown in the calendar. |
| `items` | Everything on the board. See below. |
| `packages` | The exact-confirmation payloads, one per `confirm` item. |
| `questions` | Options for `decision` items. |
| `confirmations` | Confirmations recorded outside the UI (optional). |
| `decisions` | Other recorded decisions, such as `not_yet` (optional). |
| `activity` | The log. Plain text, newest first after merge. Do not put pull requests or commits here. |
| `repoActivity` | Optional. Pull requests and commits for Analytics. `group` (or `lane`) is a lane id. |
| `register` | Optional. The decisions register. See [`register`](#register). |
| `snapshots` | Optional. Daily status counts for the burn-up. See [`snapshots`](#snapshots). |

## Several writers, one project

`boards.json` (or the inline `#board-index`) may set `src` to a list:

```json
{ "id": "quarry", "name": "Quarry", "src": ["data/coordinator.json", "data/group-a.json"] }
```

The page merges those files at load. The first file is the project. Later files add rows. Lists with an `id` (`items`, `packages`, `questions`, `people`, `lanes`, `sprints`, `milestones`, `activity`, `confirmations`, `decisions`, `roster`) are merged by that id. `routing` is merged by `taskClass`. The same key in a second file is a duplicate: the banner names both files and the first copy is kept. A group file that omits `roster` or `routing` does not clear the lists from the first file. On a host that cannot fetch, each entry in `src` is a `data-project` block id, not a URL.

The top coordinator writes only the first file. Each group coordinator writes only its own file. Executing subagents do not write the board. Prefix ids per writer (`GA-12`) so two files do not collide.

`project.updatedAt`, when several files set it, becomes the oldest of those times, so a quiet writer still shows as stale.

## Sprints and projects

**Sprints.** Keep past sprints in `sprints[]` with their items (`item.sprint`), add the next one when it is planned, and move `currentSprint` when it starts. The page never changes `currentSprint`. The sprint in view is `?sprint=<id>` in the address. With no parameter it is the sprint whose date range contains today (read in `project.timezone`), else `currentSprint`; this only picks what is in view, `currentSprint` stays the writable sprint. A month selector in the sidebar card lists every sprint on every view, remembers the viewer's choice per board in the browser, and offers "Back to the current month". A sprint id the board no longer has falls back to the same default. Example for a monthly board:

```json
"currentSprint": "s-2026-12",
"sprints": [
  { "id": "s-2026-11", "name": "Noviembre 2026", "start": "2026-11-01", "length": "month" },
  { "id": "s-2026-12", "name": "Diciembre 2026", "start": "2026-12-01", "length": "month", "keyDate": { "date": "2026-12-14", "label": "Demo con clientes" } },
  { "id": "s-2027-01", "name": "Enero 2027", "start": "2027-01-01", "length": "month" }
]
```

**Moving a card between sprints.** Change the item's `sprint` and keep where it was first planned in the optional `plannedSprint` (a sprint id on the board; `scripts/check-refs.mjs` flags an unknown one). The sprint it left then reports its original plan: "Original plan: X of N (Y%) · Moved to January: M · Done of what stayed: Z/(N−M) (W%)", on the Overview and Analytics, in the sidebar card, and per lane. Cancelled items are out of every count. The sprint it joined marks the card "from December" in the list and the properties. A card with no `plannedSprint`, or one equal to its `sprint`, never moved.

Items, milestones and snapshots of November carry `"sprint": "s-2026-11"` (snapshots are scoped by date). A planned sprint may have no items yet.

**Projects.** One board JSON is one project (`project.id`). Several projects on one page come from `boards.json` (modular page) or `#board-index` plus `data-project` blocks (single file); see the README's *Several projects*. Each project has its own overlay, its own answers export and its own remembered view.

**Requests.** The operator can ask for a new sprint or project. The page records the request; it never writes it into the board. Requests travel with the other answers:

| Export key | Entry |
|---|---|
| `requests` | `{ id, at, type: "sprint", sprint: { id, name, start, length, keyDate? }, text? }` or `{ id, at, type: "project", project: { id, name }, text? }` |

A sprint request reads as **Added to the board** once `sprints[]` has that id; a project request once the page lists that project. A `revocations` entry whose `target` is the request id withdraws it. Ack it like any other entry.

**Per-viewer prefs.** The sprint in view and the lane, agent and rigor filters are stored per project in `localStorage` under `decision-board:project-views`, so switching projects returns to where the viewer left each one. Not part of the export.

## Who filed an item

These fields are optional. Nothing is shown when they are absent.

| Field | What it is |
|---|---|
| `agent` | The agent the item is for. The answers export copies it onto answers, confirmations, decisions, and notes so the coordinator can route them. |
| `group` | The group coordinator, when that is not `agent`. |
| `parentAgent` | The coordinator above `agent`. |

The overview draws a tree, coordinator then group then agent, with pending and blocked counts. The inbox can filter by any of those ids. A board with none of the fields has no Agents section.

## Home, panels and goals

Three optional parts turn the board into something to open every day.

**Home.** `project.home` names the view the board opens on when the address names none: `inbox`, `overview`, `analytics`, `models` (alias `stack`), `team`, `roadmap`, `log`, `reference` or `goals`. Absent, the Overview opens when the board has items, panels or goals; an empty board opens on the Inbox. `reference` needs `panels` (and opens Models on a board with models), `goals` needs `goals`, and `models` needs a roster, routing or providers; without them the default applies. A `#view` link always wins. The Overview is the home: a summary strip, what needs the operator first, what is in progress, the latest movement, the calendar, progress per lane and per group, a goals table, and every panel with `placement: "home"`.

**`panels[]`** are titled reference sections the agent publishes: a policy, risks, a plan. Each is `{ id, title, kind, placement?, description?, ... }`. `placement` is `home` (also on the Overview) or `reference` (default). Every panel is listed in the Reference view, which appears in the navigation when `panels` is not empty and the board has no models. On a board with a roster, routing or providers, the `reference` panels are the Notes at the end of the Models screen instead. Set the field that matches `kind`:

| `kind` | Field | Shape |
|---|---|---|
| `table` | `columns`, `rows` | `columns`: header labels. `rows`: one list per row, one string or number per column. The first column is the row header. |
| `list` | `items` | A list of strings. |
| `text` | `text` | Paragraphs separated by a blank line. A paragraph whose lines all start with `- ` is a bullet list. `**bold**` and `` `code` `` are the only inline marks. |
| `cards` | `cards` | `{ title, subtitle?, bullets? }` blocks. |

Every value is drawn as text. Markup in a value is shown, never run. Limits: 40 panels, 12 columns, 200 rows, 100 list items, 40 cards. A panel that breaks the shape is dropped and named in the banner.

**`goals[]`** track results against targets: `{ id, label, unit?, baseline, target | (milestone, final), current, updatedAt?, status?, note?, milestoneLabel?, lane?, previous? }`. Values are numbers or short strings. `updatedAt` is a day or a time. `status` is `on_track`, `at_risk`, `behind` or `achieved`. `lane` names the owning lane. `previous` is the measurement before `current` (`{ value, at? }`); when both are numbers the Goals view shows the change and whether it moves toward the target. The Goals view shows one card per goal, riskiest first, with notes collapsed; the Overview shows a compact table; when `baseline`, `current` and the end target (`final`, else `target`, else `milestone`) are numbers, a progress bar runs from baseline to target, with a mark at `milestone`. It also works for a target below the baseline.

**Steps.** `steps[]` is `{label, state, who?}` with `state` of `done`, `now` or `todo`. `who` is optional: `you` or `agent`. On a task that needs the person, the "Yours to do" card lists only steps whose `who` is not `agent` (no `who` counts as the person's, as before). Agent steps stay out of that checklist; the Progress pane in the properties still lists every step. If no step is the person's, the card shows `summary` instead of an empty list, so keep `summary` as a plain "what you need to do" line.

**Item fields.** `rigor` is a free short label (up to 40 characters, for example `A`, `B`, `C` or `strict`); `tier` is an alias used when `rigor` is absent; `rigorNote` explains it. The Inbox shows a filter chip row when any item has a rigor, and `#inbox?rigor=B` is the link. `deps` is a list of item ids this item waits on, shown as links in the properties (an unknown id stays text). `doneWhen` is the condition that makes the item done. All three show under the item's properties. The board gives `rigor` no meaning; put the policy in a panel.

## Agents and models

`roster`, `routing` and `providers` are optional. When all are absent, the Models link is hidden and Analytics has no roster breakdown. Opening the Models view anyway (a direct `#models` link) shows an empty state that names the fields. The view was called Stack before; `#stack` still works and redirects to `#models`.

`roster` is a list of `{ id, name, kind, provider?, role?, usedFor?, rigor?, fallback?, costTier?, status?, model?, effort?, resolved?, tier?, version?, versionPolicy?, bestFor?, whenToUse?, preferOver? }`. `kind` is `model`, `agent`, or `tool`. `usedFor` is a list of task classes such as `audit`, `code`, `review`, `research`, `design`, and `ops`. `rigor.level` is `light`, `standard`, or `strict`. `rigor.review` is `none`, `self`, `second-model`, or `human`. `costTier` is `low`, `mid`, or `high`. `status` is `active`, `trial`, or `retired`.

`routing` is a list of `{ taskClass, primary, fallback?, reviewer?, rigor?, model?, effort?, resolved? }`. `primary`, `fallback`, and `reviewer` are roster ids.

`model` and `effort` are independent. Each may be `auto` or fixed. A fixed `model` is a roster id. `effort` is `auto`, `low`, `medium`, `high`, or `max`. When a choice is `auto`, `resolved` may say what the coordinator actually used: `{ model, effort }` with `effort` one of `low`, `medium`, `high`, `max`. The page shows that as a hint. It does not treat `resolved` as the setting.

`project.routingEditable: true` lets the operator change `model` and `effort` in Stack. The page stores that as a `routingOverride` in the overlay and includes it in the answers export. It does not write the board file. The shape is `{ id, at, taskClass?, agentId?, model, effort }`. One of `taskClass` or `agentId` is set. A version-policy change has the shape `{ id, at, agentId, versionPolicy, version? }` (see the Models screen below). The two kinds of entry never replace each other: for each target the coordinator applies the latest model/effort entry and the latest version-policy entry independently, and writes only that entry's fields. Models says **Requested · pending coordinator** until the board's `model` and `effort` equal that pair (a missing value counts as `auto`), then **Applied**. Absent or false `routingEditable` shows the same roster read-only.

An item may set `by` to a roster id or a list of them. That is who did or proposed the item. The roster card and Analytics count items and linked pull requests from it. Nothing is shown when `by` is absent.

**What runs, and what is only a preference.** The page cannot change what any script or agent runs. Every field here is optional.

- `providers[]` may add `usedFor` (else derived from the tasks whose default or backup model belongs to the provider), `enabled` (absent: on, unless `status` is `disabled` or `not_configured`), `checkedAt`, `source`, `group`, `appliedBy` and `appliedAt`. `status` also accepts `paused` (with `until`) and `out_of_quota`. A `paused`, `disabled`, `limited` or `out_of_quota` provider whose `until` is in the past shows as expired.
- `routing[]` may add `label`, `description`, `group`, `appliedBy`, `appliedAt`, `notMeasured` (why there is no figure) and `ran`: `{ from, to, source, runs: [{ model, n }], unrecorded? }`. The default is `model` when fixed, else `primary`. The match rate is the default's `n` over the sum of `runs`; `unrecorded` runs are reported apart. Without `ran`, or with no runs, the task shows "Not measured".
- `roster[]` may add `appliedBy`, `appliedAt` and `appliedValue` for its model, effort and version controls, and `modelIds` (full ids that records use). A recorded model also matches by id or name, or when it differs from an id only by a vendor word and version numbers.
- `appliedBy` names what reads the value and enforces it, `appliedAt` when it last did, and `appliedValue` what it applied: the boolean for a provider, `{ primary, fallback, effort }` for a task, `{ model, effort, versionPolicy, version }` for a member (an absent effort or model is `auto`). All three are needed. The control is active only while `appliedValue` equals the board value and `appliedAt` is not older than the last request; otherwise it is a preference. A paused, out of quota, disabled or unconfigured provider shows as not usable, apart from the wanted on/off.

Write-back of a default/backup request: write `primary` and `fallback`, set `model` to `auto`, then record the three fields.

```json
{ "id": "openai", "name": "OpenAI", "enabled": true, "appliedBy": "dispatch script", "appliedAt": "2026-01-05T08:00:00Z", "appliedValue": true }
```

A change is a `routingOverrides` entry in the answers: `{ providerId, enabled }`, `{ taskClass, primary, fallback }` (empty `fallback`: none), or the existing model/effort and version-policy entries. It reads "requested" until the board shows the value **and** `appliedAt` is at or after the request. If the board shows the value and nothing applies it, it reads "on the board; nothing applies it yet". Only write `appliedAt` from the thing that enforces the value, after it has read it, and only write `ran` from a record of the model that actually ran.

**Providers and usage.** These answer three questions in the Models view: which providers are connected, which models are really used, and when and why each is used.

`providers` is a list of `{ id, name?, status?, note?, since?, until?, docsUrl? }`. `status` is `connected`, `limited`, `disabled` or `not_configured`. `note` is one line of why (for example "quota exhausted until Dec 12" or "account suspended, appeal pending"). `since` and `until` are days (`YYYY-MM-DD`, not timestamps); use `until` for a quota reset. `docsUrl` must be https. A roster member names its provider in `provider`, by id or by name (case-insensitive). The view groups members by provider with a status badge and the note. A member whose `provider` matches nothing is grouped under that text with no status; a member with no `provider` goes to "No provider named".

`usage` is a list of `{ date, member, runs, kind?, costUsd?, tokens? }`: one row per day, roster id (`member`) and `kind` (`work`, `review` or your own id). Keep it to one row per key and update that row with the day's cumulative totals; a repeated key is dropped (the first wins) and reported. `runs` is a whole number. For each member and provider the view shows runs in the last 7 days (ending on the board's today), runs in the sprint being viewed, a per-day bar series, the share of the sprint's runs, and the last day with runs. Cost and tokens add up over the sprint. A member is flagged **Idle** when its provider is explicitly `connected` (a provider with no status, or one that matches nothing, never counts; a member that names no provider does), it is not `retired`, and it has no runs in the last 7 days. If the board has no `usage` at all, nothing is flagged: absent data is not zero use. Rows with a bad date, an unknown member or a non-integer `runs` are dropped and listed in the validation banner. At most 5000 rows are read.

**Which model for which task.** `routing` renders as Tasks: one row per task class with its sentence, default, backup, reviewer, model and effort, rigor, and what really ran. Without `routing` the section is hidden. When `project.routingEditable` is true, the editable cards are under "Adjust routing" (closed by default).

**The Models screen.** Models is one screen for choosing and watching models. It replaced the separate Reference view on boards that have models: the nav lists Models only, `#reference` and `project.home: "reference"` land on `#models`, and the panels with `placement: "reference"` are shown at the end of Models under **Notes** (home panels stay on the Overview). A board with panels and no roster, routing or providers keeps the Reference view.

- **Tiers.** `modelGuide` is optional: `{ lead?, note?, tiers?: [{ key, label?, models?, summary?, guard?, use?: [text] }], escalation?: [text], anti?: [text] }`. `lead` is the base rule, `note` the operator's current policy (a callout). Models shows one column per tier in the guide's order, then tiers that only the roster names, then **No tier** for models without one. A model joins a column through `roster[].tier` (the tier `key`). `escalation` and `anti` are shown as "When to escalate" and "What to avoid" beside the matrix. Agents and tools are not models: they are listed under "Agents and tools".
- **Per model.** `roster[]` may add `tier`, `version` (the version the alias runs today, for example `5.5` or `gpt-6.2-sol`), `versionPolicy` (`latest` or `pinned`), `bestFor`, `whenToUse` and `preferOver` (one line each). Without them the card falls back to `role`, `usedFor` and `fallback`. Status is derived, not written: **Disabled** when the member is `retired` or its provider is `disabled` or `not_configured`; **Limited** while its provider is `limited` (with "until" when the provider has `until`; once that day has passed the model shows as **Available**); else **Available**. `costTier` is shown as low, mid or high cost; `status: "trial"` as "On request".
- **Usage.** Runs and tokens per model for the last 7 days and the sprint in view, as ranked bars (sprint tokens) and a table that also keeps each model's share of sprint runs, last day used, a 7-day runs trend and, when the feed publishes `costUsd`, the sprint cost. Each provider keeps its run totals and 7-day trend. A model with runs but no `tokens` in that window shows **not reported**, never 0; when only some of its rows carry `tokens` the figure is a lower bound and is shown exactly (`≥ 1,999,999`), never rounded up. Dates and numbers follow `project.locale`. `usageMeta` is optional: `{ generatedAt?, days?, note? }`. `generatedAt` (an ISO timestamp) is shown as the freshness of the usage figures; without it the screen says the feed has no timestamp. `note` says how runs and tokens are counted.
- **Version policy.** One row per model alias with **Latest** / **Pinned** and the pinned version. The board's value is `roster[].versionPolicy` and `roster[].version`. When `project.routingEditable` is true, a change is stored as a `routingOverride` `{ id, at, agentId, versionPolicy, version? }` (`version` only when pinned; pinning without one pins the version the board shows, and a model with no published version enables the field so the operator names one first; an invalid explicit version is refused, never replaced) and exported with the answers like a model or effort change. It reads **Requested · pending coordinator** until the board shows the same policy (and version, when pinned), then **Applied**. The tier cards keep showing the published policy, with a **Requested:** marker while a request is pending, and the log line says "requested". A version-policy entry never changes the member's model or effort, and the reverse. Read-only boards show the same rows disabled.

**Who's doing what.** Above the columns, "Coordinators and their models" lists each `people[]` agent with `model` (a roster id, shown by its roster name with provider, tier and status; free text is shown as written; absent reads "Model not published"). "Reported tokens by model · sprint" is a donut of the sprint tokens the feed reports per roster member from `usage` (shares and the total cover reported tokens only; a model with some uncounted runs is marked partial, and a line names every model with partial or missing counts; zero reported tokens and no counts read differently): at most six slices (with more models, the five largest and **Other**), a legend with each count and share, the total in the middle, and a line naming models that ran without a token count. Colours follow the model's place in the roster (the dataviz reference palette, eight slots), never its rank.

**Per item.** An item may set `model` (a roster id, shown by its roster name, or free text), `reviewer` (same) and `modelWhy` (up to 400 characters). The Inbox list shows `model` as a chip (hover shows `modelWhy`), and the properties show the model, the reviewer and why.

**Language.** One language per board. `project.locale` is `en` (default) or `es`; `es-AR` and similar read as `es`. It decides every word the page shows: navigation, views, labels, accessible names, empty states, validation messages, dates and numbers, and `<html lang>`. An unsupported language falls back to English and is reported in the validation banner.

The page never translates card text. Agents write it in the board locale: item `title`, `summary`, `lede`, `doneWhen`, `rigorNote`, `modelWhy`, `exclusive`, `action`, `steps[].label`, `waitingOn.note`, `recommendation`, question prompts and options, and package text. Code, commits and pull requests stay in English, and link titles keep the pull request's or issue's own title. `panels`, `goals`, `register` and `activity` follow the same rule but the checker does not read them.

`node scripts/check-locale.mjs <board.json>` reports open cards, questions and packages written in the other language (id, field, excerpt) and exits 1; 2 means wrong use or unreadable input. To adopt it on an existing board, run `--baseline <file> --init-baseline` once, then keep `--baseline <file>` in the gate; `--update-baseline` removes fixed entries and never adds one. An entry holds a hash of the text, so an edited field is checked again. The check counts common words of each language, ignores backticked and quoted text, URLs, identifiers and capitalized names, and says nothing when it cannot tell, so short titles without such words can pass in either language.

Example names for a roster are Opus, Sonnet, Grok, Codex, Auditor agent, and Builder agent. Do not copy private names into the sample.

### `asOf` and `updatedAt`

`project.asOf` freezes "now" for demos and snapshots. `nowFor` in
[`src/model.js`](../src/model.js) uses it as the clock for today, relative
times, and the sprint phase. Omit it on a board that should track the real
clock. Do not write it just to show that the board was checked.

`project.updatedAt` is optional. It is an ISO-8601 time the coordinator sets
when it publishes, including a publish where no item changed. The page
compares it to the wall clock. When it is older than `project.staleAfterHours`
(a positive number of hours, default 24), the header says how long ago the
board was updated. A missing `updatedAt` shows nothing. It does not feed
`nowFor`.

`project.density` is optional: `"compact"` (default) or `"full"`. Compact shows
what the operator needs to decide and to see progress: the Overview keeps the
asks, blockers and per-lane progress (everything else is behind "Show more"),
the inbox folds the properties column into a Details disclosure, the Models
page folds per-model guidance, and the Roadmap leaves out the issues bar.
`"full"` shows every panel. A viewer's own choice in that browser
(`localStorage["decision-board:density"]`) wins over the board. See
[`docs/audit/2026-12-ux-density.md`](audit/2026-12-ux-density.md).

Both fields are in [`schema/board.schema.json`](../schema/board.schema.json).
A board that only has `project.id`, `project.name`, and items of `id` plus
`title` is described by [`schema/board-lite.schema.json`](../schema/board-lite.schema.json).

### `project.color`

Optional. A hex color (`#rgb`, `#rrggbb`, `#rrggbbaa`) or a named token (`ink`, `faint`, `mute`, `signal`, `panel`, `green`, `red`, `amber`, `violet`, `blue`). Sanitized the same way as a lane or person color. Anything else, including `url()`, is dropped and named in the validation banner.

The same field may sit on a row in `boards.json` (or the inline `#board-index`) and on a `data-color` attribute of a `data-project` block. The page uses the first of: a local override, `project.color`, the index or `data-color` value. When none of those is set, the color is a stable pick from a fixed palette, hashed from `project.id`.

The switcher can override a project's color. That override is stored only in `localStorage` under `decision-board:project-colors`. It is not written to the board JSON and it is not part of the answers export.

## `repoActivity`

Agents publish this array. The page never writes it and never calls GitHub.
`activity` stays the human-readable log.

```json
{ "type": "pr", "group": "platform", "at": "2026-12-08T15:19:00Z",
  "url": "https://git.example.org/quarry/quarry/pull/151",
  "state": "review", "number": 151, "title": "Tighten the results keyboard model" }
```

```json
{ "type": "commit", "group": "data", "at": "2026-12-01T15:11:00Z",
  "url": "https://git.example.org/quarry/quarry/commit/b2c3d4e",
  "sha": "b2c3d4e", "title": "fix: resume token after a dropped batch" }
```

- `type` is `pr`, `commit`, or a lifecycle type: `pr_opened`, `pr_merged`, `pr_closed`, `review` (see below).
- `group` is a lane id. `lane` is an alias and wins when both are set. Both are optional.
- `at` is an ISO datetime. Analytics buckets it in `project.timezone` (UTC when the zone is omitted).
- `url` is optional and http(s) only, passed through `safeUrl`. Titles and shas render as text.
- `state` on a pull request uses the same enum as `links`.

A board with no `repoActivity` still counts linked pull requests whose `updated` time is set. Commits have no other home. Confirmations, answers, and recorded decisions from the overlay are counted as **Your decisions**. They stay in the overlay. Notes are not counted.

### Lifecycle events and timing

For flow analytics, publish one event per step of a pull request instead of one `pr` event. They fold into one pull request per `number`, counted once at its merge time:

```json
{ "type": "pr_opened", "number": 151, "at": "2026-12-08T09:00:00Z", "lane": "platform" }
{ "type": "pr_merged", "number": 151, "at": "2026-12-08T16:30:00Z", "lane": "platform",
  "queueEnteredAt": "2026-12-08T15:40:00Z", "ciMinutes": 14 }
```

Event shape: `type` (`pr_opened`, `pr_merged`, `pr_closed`, `review`), `number`, `at`, and optional `lane`, `openedAt`, `mergedAt` (wins over `at` for the merge time), `queueEnteredAt`, `ciMinutes` (number of minutes, at least 0), `stage`, `title`, `url`, `item`. A single `pr_merged` event may carry `openedAt` instead of a separate `pr_opened`. Do not publish both the `pr` and the lifecycle shape for the same pull request.

The same optional fields (`stage`, `openedAt`, `mergedAt`, `queueEnteredAt`, `ciMinutes`) can sit on a pull request in `links`, on an item or on a lane (`lanes[].links`). Where several sources describe one pull request, later wins: lane links, then item links, then events. A merged link with no `mergedAt` uses its `updated` time as the merge time.

Analytics (the Flow sections, for the sprint in view and the lane filter) computes:

| Section | Needs |
|---|---|
| Merged per day, with a 7-day average (the average of that day and the six before it, over all history) | a merge time on any pull request |
| Cycle time, open to merge: median, p90 (nearest rank) | `openedAt` and a merge time on the same pull request |
| Queue time | `queueEnteredAt` and a merge time |
| CI time per pull request: median, p90, total | `ciMinutes` on merged pull requests |
| Throughput by lane: merged per lane and its median cycle time | a merge time and a lane |
| Stage funnel | pull request `links` or events with a `number` |
| Pace, done against total, open tasks by state | `snapshots` |
| Issues opened against closed per day; open issues | `issueDays` (`opened`, `closed`, `open`) |
| Merge heatmap; median hours to merge and in queue (days with 5 or more) | `mergedAt`, `openedAt`, `queueEnteredAt` |
| Runs per model, last 7 days | `usage` |

An empty section says which field it needs.

## Timestamps and relative times

Every dated thing the page shows is rendered relative to the board's clock (`project.asOf`, else the wall clock): `5 min ago`, `3 hours ago`, `2 days ago`, then weeks, months and years; in the future, `in 1 day`. With `project.locale: "es"` it reads `hace 5 min`, `hace 3 h`, `hace 2 días`, `en 1 día`. The exact date and time, in `project.timezone` (UTC when absent), is the `title` tooltip. Under a minute reads `just now` / `ahora`. A bare day (`2026-12-10`, such as `due`) compares by calendar day: `today`, `in 1 day`, `2 days ago`. The page re-renders these every 60 seconds without a republish. The helper is `relTime(iso, now, locale)` in [`src/reltime.js`](../src/reltime.js).

Covered: activity, log and register rows, answers and confirmations, "Received by agent", linked work (`links[].updated`), repo activity, goals (`updatedAt`), due dates, and the header's "Updated …" line from `project.updatedAt` (shown while the board is fresh; the stale hint takes over after `staleAfterHours`).

Optional fields added for this, all backward compatible (absent means nothing is shown):

| Where | Field | Meaning |
|---|---|---|
| item | `updatedAt` | When the item last changed. Shown in the inbox row and the properties. |
| question | `askedAt` | When it was asked. Shown in the properties. |
| panel | `updatedAt` | A day or an ISO time. Shown under the panel title. |
| snapshot | `at` | When the snapshot was taken. The burn-up caption shows it; absent, it uses `date`. |
| activity entry | `repliedAt` | When an agent replied to that entry. Shown next to its time. |

The properties also show `blockedSince` and the package's `preparedAt` when present.

## `snapshots`

One entry per day, written by the agent. Set `sprint` to the sprint id and count only that sprint's items, without cancelled ones: the items the Overview's progress counts. Snapshots without `sprint` are older ones that usually count every sprint; they are used only when the sprint in view has none of its own, and the page says so. Dates outside the sprint in view are ignored. When a date repeats, the last entry wins.

Today is counted live (the board's `asOf`, else the clock in the board timezone) with the same function as the headline, and replaces a stored snapshot of the same day. It is added only when the board has `snapshots`. The group filter does not change these charts, because snapshots are not per group.

```json
{ "date": "2026-12-05", "counts": { "todo": 12, "in_progress": 4, "in_review": 2, "blocked": 1, "done": 3 } }
```

`counts` maps a status to a count (leave `cancelled` out of it). `done` is the done line. Scope is `total` when set, else the sum of `counts`.

## Counts

Every view counts with [`src/counts.js`](../src/counts.js), for the sprint in view. **Open** is not done and not cancelled. **For you** is what waits on the operator. **Blocked** is `status: "blocked"`. **At risk** is open and blocked, overdue or stale. A count that is a link opens the inbox list of exactly those items.

The Overview's **Progress** card compares the latest daily snapshot with the newest one at least 1 and at least 7 days old, inside the current sprint: closed is the change in `done`, added the change in scope, net the change in open items. It covers whatever the snapshots cover.

## Pipeline stages

`project.stages` lists the pull request stages in order. Each is `{ "id", "label", "color" }`; `label` defaults to the id and `color` is a hex or a token (`mute`, `violet`, `amber`, `blue`, `green`, `red`, ...). Without it the stages are `draft`, `review`, `queue`, `integrated`, `released`, `closed`.

A pull request's stage is its own `stage` when that id is in the list, else a stage whose id equals its `state`, else the default mapping when that id exists: `draft` to draft, `open` and `review` to review, `queued` to queue, `merged` to integrated, `closed` to closed. Otherwise it shows as "No stage". The Roadmap's **Pipeline** view (`#roadmap?tab=pipeline`) lists group, then item, then its pull requests with a stage chip, a funnel bar with counts, and stage filters. Pull requests on a lane (`lanes[].links`) show under the lane heading. The Timeline view is unchanged.

## `register`

The decisions register: numbered decisions the agent publishes. It is not `decisions`, which holds per-item choices.

```json
{ "id": "D12", "at": "2026-12-05T18:20:00Z", "actor": "operator", "kind": "scope",
  "text": "Ship the importer behind a flag.", "items": ["PLT-12"], "source": "https://example.org/notes/12" }
```

- `id` (unique), `at`, `text` are required. `actor` is `operator` (or the operator's person id), `agent`, or a name; default `agent`. `kind` is a short free label; default `decision`. `items` are item ids. `source` is a URL (http or https becomes a link) or plain text.
- The operator's own confirmations, answers and choices on the board are added to the view from the overlay with actor `operator`. They are not written to the board JSON.
- The **Decisions** view (in the nav when there is anything to show) has search, Who, Kind and Item filters and a range (all, today, 7 days, 30 days, custom). Entries are grouped by day and link to their items. An item's detail lists its own decisions. `#register?tab=<itemId>` filters to one item.
- Several `src` files merge `register` rows by id.

## Items

Every item has a `kind`:

- **`confirm`** — a protected operation. Points to a `package` with what
  happens, what changes, what can't be undone, how to revert, and the exact
  `object`.
- **`decision`** — an agent asks a question. Points to a `question` with
  options and an optional `recommended` option.

Every `decision` sets `item.question` and every `confirm` sets `item.package`.
If the field is missing, the page uses the question or package whose `item`
names this item, but only when exactly one does and no other item claims it.
When nothing resolves, the card says the agent has to attach it, offers no
answer or confirm action, and the item waits on the agent: it is not counted
under Needs you. `node scripts/check-refs.mjs <board.json>` lists
these problems before you publish.

- **`task`** — work. `needs: "you"` puts it in your inbox; `needs: "agent"`
  puts it under *Waiting*, grouped by `waitingOn` (below).

**`waitingOn`** (optional, any item) says who or what an open item waits on, so a blocked card does not read as "waiting for an agent":

```json
"waitingOn": { "kind": "card", "ref": "DAT-7", "note": "needs the language column" }
```

`kind` is one of `operator` (you), `third` (someone outside the team), `card` (another item; `ref` is its id and links to it), `pr` (a pull request; `ref` is a number, `owner/repo#n` or an https URL), `codex` (a Codex review or run), `promotion` (a release or promotion to production), `agent` (an agent is working on it) or `queued` (not started). `ref` is required for `card` and `pr`, up to 200 characters; `note` is plain text up to 300. An https URL in `ref` becomes a link, anything else is text. The **Waiting** tab (was "Waiting on agent") has one collapsible section per kind, in that order, titled "Waiting on you / a third party / another card / a pull request / Codex / a promotion", "In progress by an agent" and "Not started" (Spanish: "Espera a vos / a un tercero / a otra tarjeta / a un PR / a Codex / a una promoción", "En curso por un agente", "Sin empezar"). The reading pane shows a "Waiting on" line, the properties a row, and the Overview's Blocked and stale card names the reason. Without `waitingOn` an item is grouped by status: `todo` is *Not started*, `in_progress` and `in_review` are *In progress by an agent*, and a `blocked` one is *Blocked, no reason given*. `waitingOn` never changes whose turn it is (`turn()` is unchanged). `check-refs` fails an invalid `waitingOn`, a `card` ref that is not on the board, a task with `needs: "you"` whose kind is not `operator`, and an open task with kind `operator` and `needs` not `you` (so it would hide from Open); it warns about each `blocked` item that has none.

`status` is one of `todo`, `in_progress`, `in_review`, `blocked`, `done`, `cancelled`.
`cancelled` means descoped or superseded: the item stays on the board (muted and struck through, labelled "Cancelled") but is excluded from progress, both the done count and the total, and it never shows in the operator inbox. Keep a one-line reason in `summary` (for example "Replaced by X-12").

`links` lists every issue and pull request tied to the item:

```json
{ "type": "pr", "number": 137, "title": "Batched backfill script",
  "state": "queued", "url": "https://git.example.org/quarry/quarry/pull/137",
  "lane": "data", "updated": "2026-12-09T09:41:00Z" }
```

`state` is one of `open`, `draft`, `review`, `queued`, `merged`, `closed`.
The page does not fetch it.

### Status from evidence

Item ids are unique, compared after trimming spaces; `check-refs` fails on a repeated id.

A task's `status` must agree with its pull request links
(`evidenceStatus` in `src/evidence.js`); decisions, confirmations and
operator tasks (`needs: "you"`, the default when `needs` is absent) close
with the operator's answer, confirmation or action, never with a PR. When every `type: "pr"` link is
`merged` or `closed` and at least one is merged, the item is `done`. Set
`until` when merged is not the end:

- `until: "prod"` — done only once every merged PR link has
  `stage: "released"`; until then the item is `blocked`, even if it was
  marked done.
- `until: "manual"` — never derived from links (operator action, a
  production load, a standing process).

Items with no PR links, an open PR, or only closed-unmerged PRs are left
alone, and so are `cancelled` items. `check-refs` fails an item whose status disagrees, so derive it when
you build the board instead of editing it by hand.

An open item (not done, not cancelled) whose `updatedAt` is older than `project.itemStaleAfterHours`
(default 24) shows a **Stale** chip in the list, and the Overview's Sprint
progress card counts them. `check-refs` lists them as warnings without
failing. An item without `updatedAt` is never marked stale.

### Roadmap

The roadmap draws each item that has both `start` and `due` (`YYYY-MM-DD`) on the sprint calendar. It is a visual aid for the operator. It does not drive or constrain the development flow. Agents do not reorder, delay, or block work because of a bar's position unless the operator explicitly asked for that.

The operator can group the bars by lane (the workstream) or by `agent`, or turn grouping off. That choice is stored only in `localStorage` under `decision-board:roadmap-group`. It is not written to the board and it is not part of the answers export. Chips hide a group for the current visit. **All** shows every group again.

Each group heading carries a progress bar: a stacked bar by status (done, in review, in progress, blocked, to do, in the status colours), `N%` and `x/y done`. The percent is done over total, rounded down, so 100% means every item is done; a status the board does not define counts as to do. A **Progress** line above the timeline sums every group that is shown, with the same breakdown in words, in every grouping mode (with grouping off it is the only progress line).

**Show** picks the scope. **This sprint** (the default) draws the sprint in view and only items with both dates. **Everything** draws every item on the board: every sprint, items without dates (listed with "No dates"), done items, and every hidden group, over one window that covers every sprint and every dated item. It opens scrolled to today; labels and group headings stay pinned on the left. The choice is stored in `localStorage` under `decision-board:roadmap-scope`; picking a sprint goes back to **This sprint**.

A merge mark on the bar, and the same words on the hover card, come from links with `type: "pr"`:

| Pull requests | Mark |
|---|---|
| Every one `merged` | **Merged**, with a check and a slightly stronger fill |
| At least one `merged`, and not all | `2/3 merged` |
| None `merged`, and one is `open`, `draft`, `review`, or `queued` | **In review** |
| No pull requests, or only `closed` | Nothing |

Issues and other link types do not count. The page does not fetch GitHub.

#### Issue coverage

An issue link may list its pull requests in `prs` (optional): the pull
requests that close or reference it, each with its `number` and `state`
(the link states above). The page puts each issue in one bucket:

| Bucket | When |
|---|---|
| Closed | the issue's `state` is `closed` |
| Merged PR | open, and one of its `prs` is `merged` |
| Open PR | open, none merged, and one is `open`, `draft`, `review`, or `queued` |
| No PR | anything else: no `prs`, an empty list, or only `closed` ones |

```json
{ "type": "issue", "number": 118, "title": "Protect main", "state": "open",
  "url": "https://git.example.org/quarry/quarry/issues/118",
  "prs": [{ "number": 131, "state": "merged" }, { "number": 133, "state": "review" }] }
```

The roadmap shows the result as a second bar next to each group's status
bar, an **Issues** line under **Progress** for everything shown, and a short
bar with `resolved/total` under each item's id (resolved is closed or with a
merged PR). The bar is stacked closed (green), merged PR (blue), open PR
(amber); the empty rest is issues with no PR yet. The words read
`12 issues · 4 no PR`, and the hover title and the accessible label list
every bucket. An issue linked from several items counts once in a group, in
its most advanced bucket; a link to one of its comments (same URL with a
`#fragment`) is the same issue. A `type: "url"` link to a GitHub issue counts
as an issue, as its chip shows it. The Pipeline repeats the short bar per item,
also for an item whose only pull requests are on its issues (while no stage
filter is on), and an
item's **Linked work** shows the full line and, on each issue chip, its
pull request numbers (`PR #131 #133`, state in the tooltip). Nothing is shown
for items without issue links. Every string is rendered as text.

`type` may also be `linear` or `url`. `number` and `title` are optional when
`url` is set. A `github.com` issue or pull URL is labeled `repo#123`. A
`linear.app` URL is labeled `LIN-123` when that id is in the path. Anything
else uses the title, or `#number` when the agent set one. The chip is a link
only after `safeUrl`. Coordinators attach the issues, pull requests, or
Linear links (when Linear is connected) at the moment they publish a decision.

### What the operator has to do, and when they were asked

Two item fields tell the operator exactly what is wanted. Both are optional in
the schema so older boards still load, but the publish check
(`node scripts/check-refs.mjs`) fails for an open operator item without them.

- `askedAt` (ISO time): when the operator was asked. Required on every open
  operator item (a decision, a confirmation, or a task that needs the
  operator). For a decision, the question's `askedAt` counts when the item
  has none. The page shows "Asked today 16:32, 2 h ago" in the board's time
  zone.
- `action` (required on every open operator task): `{ text, how, where?, copy?, url?, minutes? }`.
  `text` is imperative and says exactly what to do (200 characters at most).
  `how` is `reply`, `run`, `open` or `do`. `where` is a short place such as
  "in the chat session". `copy` is the exact phrase or command to paste: the
  page shows it as text with a Copy button and never runs it. `url` is an
  http(s) link shown as an Open button. `minutes` is a rough estimate.

The card headline is `action.text`. For `how: "reply"` with a `where`, the
board cannot take the answer, so Copy is the main action and Mark done is
secondary. An open operator task with no `action` shows "The agent did not say
what to do". The note box on an item addresses its `agent`, never the operator.

### Blockers, recommendation, and diff

These fields are optional. Nothing is shown when they are absent.

`blocks` is a list of item ids or agent names this item is holding up.
`blockedSince` is an ISO time. Together they read `Blocking 3 · 2h`, with
the names after it. Needs-you and focus order by how many entries `blocks`
has, then by how long `blockedSince` has been set. A block older than
`project.blockedAfterHours` (a positive number of hours, default 4) is
highlighted.

`recommendation` is `{ option, reason, risk, reversible }`. `risk` is
`low`, `medium`, or `high`. The matching option is tagged Recommended, and
one click or the Enter key accepts it. On a confirmation that accept still
runs *Confirm as is*: the stored copy is the package `object`, and it
expires if that object changes.

`diff` is `{ before, after }` on the item or the package. A package may
instead set `before` next to `object` (the after side). `before` is not part
of the exact object. The page prints both as text and marks the keys that
differ. Agents add a diff when the human asks what will change.

`attachments` is optional. Agents use it for files the human should open.
Each entry has a `name` (shown as text), an `url` (`http` or `https` only;
the page passes it through `safeUrl`), and optional `type` (a MIME type) and
`size` (bytes).

```json
{ "name": "backfill-plan.pdf",
  "url": "https://git.example.org/quarry/files/backfill-plan.pdf",
  "type": "application/pdf", "size": 248110 }
```

## Visuals

`visuals` is an optional array of at most four charts. It may sit on an item,
on a question option, or on a recorded decision. The page draws each entry as
text or as SVG it builds itself. It does not fetch a chart library, and it
does not treat the spec as HTML. A spec it cannot draw becomes a one-line
note with the reason. The full rules, and when to skip a visual, are in
[VISUALS.md](VISUALS.md).

```json
{ "type": "bar", "title": "Median time to the right document", "unit": "s",
  "series": [{ "label": "B · Group by source", "value": 9.1 }] }
```

`type` is `bar`, `line`, `diagram`, or `compare`.

`mermaid` on an item is optional plain text, at most 8000 characters. The
reading pane shows it in a code block with a Copy button. Drawing it is a
browser setting, not a field on the board: see [VISUALS.md](VISUALS.md).

## Comparisons

`comparisons` is an optional array of one to twelve current-vs-proposed pairs on
an item: text, screenshots or a live HTML preview. A pair may name a `question`;
the operator answers it next to the pair, through the same answers as any other
question. The shape, the source rules and what a host has to publish are in
[VISUALS.md](VISUALS.md#comparisons-current-vs-proposed).

## Decision context

Optional `context` on a `question` or an item, for when the first read is not
enough. Every decision and confirmation card (reading pane, focus view, phone)
shows it behind a **More context** block, closed by default; the open or closed
choice stays while moving between cards.

```json
"context": {
  "why": "Two teams need the same window and only one can have it.",
  "options": { "A": "The release ships this week.", "B": "The release waits." },
  "ifNoAnswer": "The window passes and the release waits.",
  "graphic": {
    "kind": "bars",
    "title": "Open tasks",
    "note": "Counted this morning.",
    "rows": [{ "label": "Release", "value": 4 }, { "label": "Cleanup", "value": 9 }]
  }
}
```

- Every field is optional. A question's `context` wins over the item's.
- `options` keys are the question's option ids. A confirmation has no question:
  its keys are `confirm` and `not_yet`.
- `graphic.kind` is `parts` or `bars` (`rows`: `{label, value}`, value 0 or
  more) or `steps` (`steps`: `{label, state}`, state `done`, `now` or `todo`).
  `title` is required, 1 to 8 entries.
- `scripts/check-refs.mjs` fails on a bad kind, an unknown option id or a bad
  shape; the page leaves the bad part out.
- Without `context` the card only adds what it does not already show (the
  `summary` behind a `lede`, headed **About this** because it is not a written
  reason; in focus view, the package's `changes` and `undo`). With nothing to add, there is no block.

## Whose turn is it

The inbox tabs come from one pure function, `turn(item, state)` in
[`src/model.js`](../src/model.js):

| Kind | You | Waiting | Resolved |
|---|---|---|---|
| `confirm` | package ready, not confirmed, or confirmation expired | no package yet, or you said *not yet* after it was prepared | confirmation valid, or `status: done` |
| `decision` | no answer and `needs` is not `agent` | `needs: "agent"` | answered, or `status: done` |
| `task` | `needs: "you"` | `needs: "agent"` | `status: done` |

## Exact confirmation

*Confirm as is* stores a deep copy of the package's `object` at that moment.
The confirmation is **valid only while that copy JSON-equals the current
object** (object keys compared in sorted order, arrays in order). If an agent
changes any value afterwards, the item returns to your inbox and the card says
*Confirmation expired — object changed*, with the changed keys highlighted.

The store also refuses a confirmation whose object differs from the current
one, so a stale tab can't confirm something you never saw.

An agent executing the operation should run the same check: read the latest
confirmation for the item and compare it with the object it is about to act on.
The same check applies to a confirmation inside an answer export. See
[AGENTS-lite.md](AGENTS-lite.md).

```js
import { jsonEqual } from "./src/model.js";
const ok = confirmation && jsonEqual(confirmation.object, pkg.object);
```

## The overlay

The default adapter stores the overlay under
`decision-board:overlay:<project.id>`, in `window.storage` when that Claude
artifacts API is present, otherwise `localStorage`, otherwise memory for the
page only. The shape does not change. See [HOSTS.md](HOSTS.md).

```json
{
  "v": 1,
  "confirmations": [{ "id": "c-…", "item": "PLT-12", "at": "…", "object": { } }],
  "decisions":     [{ "id": "d-…", "item": "PLT-12", "at": "…", "decision": "not_yet", "note": "" }],
  "answers":       [{ "id": "a-…", "question": "q-web-9", "at": "…", "choice": "B", "text": "" }],
  "notes":         [{ "id": "n-…", "item": "DAT-7", "at": "…", "text": "Run it after 02:00." }],
  "attachments":   [{ "id": "f-…", "item": "DAT-7", "at": "…", "name": "screenshot.png", "type": "image/png", "size": 184320, "url": "data:image/png;base64,…" }],
  "statuses":      [{ "id": "s-…", "item": "PLT-18", "at": "…", "status": "done" }],
  "sprints":       [{ "id": "p-…", "at": "…", "sprint": { } }],
  "revocations":   [{ "id": "r-…", "target": "c-…", "item": "DAT-7", "at": "…", "label": "confirmed the exact object as is" }],
  "requests":      [{ "id": "q-…", "at": "…", "type": "sprint", "sprint": { "id": "s-2027-01", "name": "Enero 2027", "start": "2027-01-01", "length": "month" } }]
}
```

`attachments` are files the human added. They stay in this overlay. The page
does not copy them into the board JSON. `url` is an `http` or `https` link, or
a data URL for a PNG, JPEG, GIF, WebP, PDF, text, CSV, or JSON file. SVG is
refused. Caps, because this storage is small: 400 KB per file, 5 files on one
item, and 2 MB of data URLs in the whole overlay. A file that would pass a cap
is not stored. The answer export from **Send answers to agent** includes these
entries, data URLs included.

`revocations[].target` is an earlier overlay event the human undid. The event
stays in its list. Agents skip a revoked id. See [AGENTS-lite.md](AGENTS-lite.md).

Agents read human actions from the answer export when they cannot see this
storage. See [adapters.md](adapters.md) and [HOSTS.md](HOSTS.md).

## `project.github` (optional)

`{ owner, repo, issue?, agents?, acks? }` names the GitHub repository that receives the operator's entries. Without a token the page uses the issue link channel; with one it posts comments. `acks` is `[{ entry, at, by? }]`: entries the agent already read from `decision-board-entry` issues. The page cannot read a private repository, so an entry stays pending until it is listed here and the board is published. See [INSTALL-FOR-AGENTS.md section 5d](../INSTALL-FOR-AGENTS.md).

## `issueDays`

Optional. Issues opened and closed per day, from the tracker: `{ "date": "2026-12-05", "opened": 4, "closed": 6, "open": 120 }`. `open` is the count at the end of the day; without it the open issues chart says it is missing. Nothing is reconstructed.
