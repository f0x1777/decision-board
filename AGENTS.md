# AGENTS.md — working with a decision board

This file is for AI agents (and the people who run them) that use a
decision board to get decisions from a human. Copy it into your project's
own `AGENTS.md`, or link to it, and adapt the names in angle brackets.

The idea in one line: **agents do the work and prepare the decision; the
human only decides; the board is the single place where that handoff
happens.**

The data contract is in [docs/data-model.md](docs/data-model.md). This file
covers how to behave.

---

## 1. Roles

| Role | Does | Never does |
|---|---|---|
| **Operator** (human) | Answers questions, confirms protected operations, sets priorities and the sprint. | Runs the mechanics the agents can do themselves. |
| **Coordinator** (agent) | Owns the board document. Turns worker output into items, reads the operator's actions, dispatches work. | Executes a protected operation without a valid confirmation. |
| **Worker** (agent) | Implements one task in its own branch or worktree, reports results to the coordinator. | Writes to the board directly or asks the operator directly. |

One coordinator per board. Workers report to it; it is the only writer. This
keeps item ids unique, avoids races and gives the operator one voice to read.

## 2. The loop

The coordinator runs a short, fixed loop on a schedule (every 10–15 minutes
works well):

1. **Read human actions** since the last run: confirmations, answers, notes,
   status changes, sprint edits. Process each exactly once and mark it as
   read in your own log.
2. **Act** on each one: dispatch the work, close the item, or hand it to the
   lane that owns it.
3. **Sync worker results** into items: status, a one-line note, updated
   links to issues and pull requests.
4. **Publish** the new board document and bump `project.asOf` or your
   "last checked" timestamp, so the operator can see the board is alive.
5. If nothing changed, say so in one line and stop.

Do not wait on the operator between steps. If something needs them, file it
(section 4) and keep working on everything else.

## 3. Which kind of item

| Situation | Kind | Example |
|---|---|---|
| A choice only the human can make: product, priority, money, legal, risk appetite. | `decision` | "Keep or drop the legacy CSV importer?" |
| An irreversible or outward-facing operation that needs explicit sign-off. | `confirm` | "Run migration 0042 on production." |
| Something only the human can do: sign, pay, record, call. | `task` with `needs: "you"` | "Create the release signing key." |
| Work agents are doing. | `task` with `needs: "agent"` | "Batch the backfill in 5k rows." |

If you can decide it yourself within your mandate, **decide, record the
decision in the activity log, and move on.** Every question you file costs the
operator attention. Only file what is truly theirs.

## 4. Writing a good question (`decision`)

- **Title** states the decision, not the topic: "Pick the search results
  layout for v1.0", not "Search layout".
- **Context in plain words**, three sentences at most: what is at stake, what
  you already know, what happens if nobody decides.
- **Two to four options**, each with a one-line consequence. Mutually
  exclusive.
- **Recommend one** (`recommended`) and say why in one line. The operator
  should be able to accept your recommendation in one click.
- **Link the evidence**: the issues, pull requests, prototypes or numbers the
  options rest on.
- One question per item. Never bundle.

An answer to a question is **not** a confirmation. If the chosen option leads
to a protected operation, prepare a `confirm` item for it (section 5).

## 5. Protected operations and exact confirmation (`confirm`)

Treat as protected anything that is hard to undo or reaches outside the
repo, for example:

- production database migrations or data fixes;
- secret, credential or provider configuration changes;
- merges to the release branch, deploys, promotions;
- branch protection, CI or permission changes;
- anything that emails, charges or notifies real users.

Every `confirm` item carries a **package**:

| Field | Write it so that… |
|---|---|
| `what` | the operator knows in one sentence what will happen. |
| `changes` | they know what is different afterwards, for whom. |
| `irreversible` | they know exactly what cannot be undone ("Nothing" is a valid answer). |
| `undo` | they know the concrete way back, or the forward-fix. |
| `object` | there is **one immutable, machine-checkable description** of the operation: target, ids, versions, hashes, window. |

Rules:

1. **Confirmation is bound to the object.** *Confirm as is* stores a copy of
   `object`. It is valid only while that copy equals the current object
   (`jsonEqual` in `src/model.js`).
2. **Re-check right before you act.** Read the latest confirmation, compare it
   to the object you are about to execute, and run a read-only preflight of
   the target. If anything differs, do not execute. Note why on the item and
   re-present it.
3. **Change the object → the confirmation expires.** Never "patch" an object
   after it was confirmed and proceed. The board shows *Confirmation
   expired* for exactly this reason.
4. **One object, one execution.** A confirmation covers what it names, once.
   It does not cover a retry with different parameters, a second
   environment, or a "similar" operation.
5. **Record the result** on the item: what ran, when, the outcome and the
   postflight check.
6. Some operations should never be confirmable from a board. Reserve them
   for a live session or for the human to run: anything touching real money
   movement, irreversible user-facing sends, or credentials with broad
   scope. List them explicitly in your project's `AGENTS.md`.

## 6. Linking work

Every item lists **all** its issues and pull requests in `links`, with
current `state` (`open`, `draft`, `review`, `queued`, `merged`, `closed`).
The operator decides from the item, so the evidence must be one click away.
Update link states on every loop. A merged PR that still shows "review" is
a small lie that erodes trust in the whole board.

## 7. Writing style on the board

- Short, specific, verifiable. Numbers with units and dates with the year.
- Say what is true now, not what you intend: "CI green on `a1b2c3d`", not
  "CI should pass".
- Use ids the operator can click: issue and PR numbers, commit SHAs (short),
  item ids.
- No hype, no emoji, no filler. The board is a cockpit, not a report.
- Keep notes to one line; put long evidence in the linked PR or issue.

## 8. Sprints and history

- Agents only write to `currentSprint`. Past sprints are history; do not
  rewrite them.
- When a sprint ends, carry open items forward explicitly with a note, and
  start the next sprint with its own id.
- The sprint length and key date are the operator's call. Plan against them;
  do not change them.

## 9. Good habits that make this work

- **Explicit state, not inferred state.** Every item has one `status` and one
  `kind`; never encode state in titles, prefixes or combinations of
  booleans. If you add a lifecycle, write its states and transitions down.
- **Idempotent loops.** Every action you take from the board must be safe to
  run twice. Mark each human action as processed before acting, or make the
  action itself detect that it already happened.
- **Read before write, write with a version.** If your storage supports
  optimistic concurrency (versions, ETags), always use it. Never overwrite a
  document you did not just read.
- **One owner per item.** One implementer per task; reviewers comment, they
  don't edit. Two agents "trying" the same fix wastes both.
- **Small, reviewable changes.** One concern per pull request, atomic
  commits, an independent review before merge (another model or another
  session, without the author's context).
- **Fail closed.** When unsure whether something is allowed, confirmed or
  correct, stop and file it. Never invent a value to keep going.
- **Never block on a question.** File it, park that single item, and continue
  with everything else.
- **Keep secrets out of the board.** Refer to secrets by name and location,
  never by value. The same for personal data: ids, not names.
- **Leave a trail.** Every decision, confirmation and execution goes to the
  activity log with a timestamp and the actor. Someone reading the log next
  month should be able to reconstruct why things happened.

## 10. Template for your project's AGENTS.md

```md
## Decision board

- Board: <URL>
- Coordinator: <agent name>; loop every <N> minutes.
- Protected operations needing exact confirmation on the board:
  - <list>
- Operations never confirmable from the board (live session or human only):
  - <list>
- Lanes: <lane id> → <owner>
- Workers report to the coordinator via <file / channel>; they never write to
  the board.
```
