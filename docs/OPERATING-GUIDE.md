# OPERATING-GUIDE.md — working with a decision board day to day

The board is the only channel between the operator and the agents of
`<project>`. If something is not on the board, the operator does not know
about it. If the operator acts on the board, that is enough for the agents
to act.

This page is the day-to-day guide. The contract for agents is
[AGENTS.md](../AGENTS.md); how the team does the work is
[PLAYBOOK.md](PLAYBOOK.md); the fields are in [data-model.md](data-model.md).

## What the board needs from the operator

| You see | You do | What happens next |
|---|---|---|
| A decision with options | Pick one (the recommended one is marked), add a note if you want, **Answer** | The coordinator reads it on its next loop, replies on the item and acts |
| A confirmation (package) | Read what changes, what cannot be undone and how to revert; **Confirm as is**, or **Not yet** | It counts only while the object is unchanged; if the agent changes it, the confirmation expires and you get a new card |
| A task for you | Do the exact action the card states, then **Mark done** | The coordinator closes it and moves on |
| A note on any item | Write anything | Read on the next loop and answered on the same item |

Every card for you says **what to do**, **when it was asked** and **by
when**. If one of the three is missing, that is a board bug, not your job to
guess.

## How to read the numbers

- **Sprint progress** = items done over items in the sprint. It does not
  count pull requests, so every item has to carry its real status.
- **Done** means the work is delivered. An item that also needs production
  (a release, a data load, an activation) stays **blocked** with the reason
  "waiting for release" until it is there.
- **Stale** marks an open item nobody updated in more than 24 hours. It is a
  signal for the coordinator, not for you.
- **Pull requests / Deliveries** measure throughput, not sprint progress.

## Agent loop

On every loop (every 10–15 minutes), as in [AGENTS.md § 2](../AGENTS.md#2-the-loop):

1. Read the inbox: `answers`, `confirmations`, `decisions`, `notes`,
   `statuses`, `attachments`, `revocations`, `routingOverrides`, `requests` under
   `inbox/<projectId>/`. New means no `ackAt`. A `requests` entry asks for a
   new sprint (add it to `sprints[]`) or a new project (add its board to the
   index and the page); see [Months and projects](#months-and-projects).
2. Apply `revocations` first: never execute a confirmation the operator has
   revoked, even if its object still matches.
3. Log each entry in your decisions log, act on it, reply on the item, and
   merge `ackAt`/`ackBy` into the entry (with the store's version check when
   it has one).
4. Update your source file: status and summary of the item. Keep an answered
   question or executed package as long as its item is on the board:
   `check-refs` fails a decision or confirmation whose record is gone, open
   or closed.
5. Rebuild the board, run `npm run check-refs -- <board file>` until it is
   clean, and **republish**. Until you republish, answered cards come back.

## Months and projects

- **Changing month.** Keep the old sprint and its items in `sprints[]`; the
  operator can still open it read-only from the header switcher. Add the next
  month as soon as it is planned, then move `currentSprint` on its first day.
- **A sprint request** (`requests`, `type: "sprint"`) carries `id`, `name`,
  `start`, `length`. Add that sprint (keep the id), republish, ack the entry.
- **A project request** (`type: "project"`) carries `id` and `name`. Create
  the board JSON for it (`project.id` equal to that id), add it to
  `boards.json` (modular page) or to `#board-index` plus a `data-project`
  block (single file), republish, ack. If you cannot, reply on the request
  with what is missing and ack it.

## Keeping status true

- **Status comes from evidence.** Link every pull request (`links`,
  `type: "pr"`). Your build derives status from those links
  (`evidenceStatus` in `src/evidence.js`): all merged or closed, at least
  one merged, means done. `check-refs` fails an item whose status disagrees.
  Only agent tasks (`needs: "agent"`) are derived; a task without `needs` is
  the operator's and closes when the operator does it, not when a PR merges.
- **Production gate.** Set `until: "prod"` on an item that is done only in
  production: it stays blocked until every merged PR has
  `stage: "released"`, and it is not done while one is not. Set `until: "manual"` on work no PR can finish
  (operator action, a data load, a standing process).
- **Items without PRs** (a decision, an operation, a provider step) are
  closed explicitly when done, with one line saying what was done.
- **Stale > 24 h.** Each loop, take the stale list `check-refs` prints and
  close, update or block (with a reason) every item on it.
- **Unique ids.** Two items with the same id fail `check-refs`.

## One language

Write card text in `project.locale`, even when the source (an issue, a pull
request, a log) is in another language. Keep identifiers in backticks and quote
what must stay as it was. Code, commits and pull requests stay in English. Run
`node scripts/check-locale.mjs <board file>` before publishing and fix what it
reports; see [data-model.md](data-model.md) for the baseline.

## Asking a question

One question per item, context a newcomer can follow, two to four options
with their consequence, one recommended. Anything inside the agent's
mandate is decided and logged, not asked. Details:
[AGENTS.md § 4](../AGENTS.md#4-writing-a-good-question-decision).

## Exact confirmations

A package carries the exact object (for example a pull request and SHA, a
variable and service, files and hashes) plus the plain version: question,
what changes, what is irreversible, how to undo. **Confirm as is** is valid
only when the confirmed object equals the package's object. Run a preflight
before executing; if anything differs, do not execute and present it again.
Details: [AGENTS.md § 5](../AGENTS.md#5-protected-operations-and-exact-confirmation-confirm).

## When the board is wrong

Never patch the published board by hand. Fix the build that produces it,
add a check that fails if the defect comes back, and contribute what is
generic to this template.

## Project-specific rules

A project's own repository rules win over this guide: which protected
operations stay outside the board, who executes them, and the language of
the cards.
