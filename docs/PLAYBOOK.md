# PLAYBOOK.md — how an agent team ships

[AGENTS.md](../AGENTS.md) covers how agents talk to the human through the board.
This file covers how they do the work. Everything here comes from running
many agents in parallel on one production codebase for months. Adapt the
names and numbers; keep the shape.

Contents:

1. Classify every task
2. What each class requires
3. Which model does what
4. Reviews
5. CI and tests
6. Ownership and parallel work
7. Merging, queues and releases
8. Database migrations
9. Parsers, heuristics and data quality
10. Running the fleet
11. A checklist per pull request

---

## 1. Classify every task

Every task gets two independent labels before work starts. The **size**
decides how much process it needs. The **risk tier** decides how much review
it needs.

### Size

| Size | What it is | Example |
|---|---|---|
| **Tiny** | Typo or copy, no change in meaning. | Fix a misspelled button label. |
| **Small** | Under ~50 lines, one function or one module. | Handle an empty list in a formatter. |
| **Major** | A feature, a schema change, anything touching auth, money or personal data, or anything spanning several modules. | Add per-seat billing. |

### Risk tier

The tier is the **highest** tier of any path the change touches. When in
doubt, take the higher one. A reviewer who finds a wrongly-tiered PR raises
the tier and the missing reviews run on the current head.

| Tier | Paths | Examples |
|---|---|---|
| **D — docs** | Descriptive docs and visible copy only. Not runbooks, specs, ADRs, legal text, or any file a script reads. | README, architecture notes. |
| **N — normal** | Everything else: app code, CI, scripts, runbooks, specs, ADRs, agent instructions. | A new UI component; a workflow tweak. |
| **S — sensitive** | Database and migrations; auth and sessions; payments, billing and invoices; identity and tax data; personal data and secrets; outbound email to customers; admin and internal endpoints; cron jobs; CI that holds production secrets or write tokens. | A migration; a webhook handler; a password-reset flow. |

Keep the S path list in your repo and enforce it with a hook or CI check
(see [AGENTS.md § Guardrails](../AGENTS.md#10-guardrails)).

## 2. What each class requires

| | Tiny | Small | Major |
|---|---|---|---|
| **Spec** | — | — | Written **before** code (`docs/specs/<slug>.md`): scope, acceptance criteria, decisions, verification plan. |
| **Plan** | — | In the PR body | In the spec, step by step |
| **Tests** | — | Test first for the changed behaviour | Every acceptance criterion maps to a test in the suite of the package it touches |
| **ADR** | — | — | For every new architectural decision (`docs/decisions/<n>-<slug>.md`) |
| **State machine** | — | If it adds or changes a lifecycle | Required: states, transitions, writers, invariants, tests |

| | Tier D | Tier N | Tier S |
|---|---|---|---|
| **Reviews** | 1 independent | 2 independent (R1 + R2) | R1 + R2 + security review |
| **CI** | Lint for docs | Full required CI | Full required CI + any security / migration guards |
| **Merge** | Normal | Normal | Normal, plus exact confirmation for anything that runs against production |

Specs and ADRs travel with the code change they describe and take its tier.
After merge, a spec is a historical record of that change. A later behaviour
change needs a new spec or an explicit supersession, not an edit.

### Explicit state, always

Any lifecycle you add or change (a job, a subscription, a verification):

- declares its states as a typed domain and derives status with a pure
  function;
- persists state as one text column with a `CHECK` constraint, not as a
  combination of booleans, timestamps or error prefixes;
- centralises transitions in one function with a precondition
  (compare-and-set) when more than two writers exist or money/auth is
  involved;
- uses a discriminated union for async UI state;
- documents the table of states and transitions in the spec.

## 3. Which model does what

Route by the job, not by habit. Use the cheapest model that reliably does the
job, and step up when it doesn't. Model names below are examples from late
2026; review the routing monthly and always prefer the newest model of each
family.

### Default routing

| Job | Model class | Example |
|---|---|---|
| Most implementation: features, fixes, tests, refactors with a clear spec | **Fast coding model** | Claude Sonnet, medium effort |
| Code that "doesn't go": a fix that failed twice, flaky concurrency, tricky types, an unclear root cause | **Strongest reasoning model** | Claude Opus, high effort |
| Security review; SQL, money, auth, identity changes | **Strongest model, plus a second model family** | Opus for R1, a GPT/Codex model for R2 |
| Audits across the codebase, design of a new subsystem, a spec for a Major change | **Strongest model, high effort** | Opus, or an "audit" tier of the other family |
| Mechanical work: renames, formatting, data extraction, summarising logs | **Small fast model** | Claude Haiku |
| Coordinator (reads the board, dispatches, merges) | **Strong, steady model** | Opus or Sonnet at high effort; it makes many small judgments |
| Reviewer | **Different from the author** | Never the same session; prefer another family for tier S |

When a board publishes `roster` and `routing`, that table is the one the coordinator follows. `model` and `effort` on each row are independent, and each is `auto` or fixed. The contract is [Choosing a model](../AGENTS.md#13-choosing-a-model).

### Escalation

1. Start on the fast coding model.
2. If it fails the same check twice, or the reviewer finds the same class of
   bug twice, **re-dispatch to the strongest model** with the failing
   evidence, not the old transcript.
3. If two models disagree (review says bug, author says fine), a **third
   reviewer from the other family** reads the code and the two arguments
   without knowing who wrote what. Its verdict stands; if it's still unclear,
   escalate to the human with a `decision` item.
4. P0, security and money findings are fixed regardless of caps or budget.

### Budgets and fallbacks

- Check remaining quota **before** a fan-out, not after jobs start failing.
- When one family runs out, route its work to the other at the same tier
  and record it. Don't silently downgrade a tier-S review to a smaller model.
- Spread work across providers so one quota limit doesn't stop the fleet.

## 4. Reviews

- **Evidence, not people.** What makes a PR mergeable is a recorded review
  verdict tied to the exact head SHA, not who asked for it. A request or a
  launched agent is not a review.
- **Fresh context.** The reviewer gets the PR, head SHA, base and focus,
  never the author's reasoning.
- **A push invalidates reviews**, except a pure merge of the base branch that
  leaves the PR's own patch identical (`git patch-id --verbatim` equal, no
  overlapping paths). Record both patch-ids when you carry a review over.
- **Round caps.** For example 8 review/fix rounds for a standard PR, 7 for a
  hotfix, 9 for a large cluster. At the cap the PR stops and the human
  decides. Remaining findings become follow-up issues.
- **Merge over polish.** P0–P1 findings block. P2–P3 findings become
  follow-up issues and the PR merges. Endless polishing rounds cost more
  than the bugs they catch.
- **Delta reviews.** After a small fix, review only the diff since the last
  reviewed head, on the new head.

## 5. CI and tests

- **Required checks are required.** Pending or skipped doesn't count as
  green. Never disable a check to get a merge; fix the check in its own
  reviewed PR.
- **Test where the code lives.** Each package's tests sit in that package's
  suite. End-to-end flows have their own suite and run against a dedicated,
  resettable environment, never production.
- **Typecheck and lint at zero** across the whole repo, not just the touched
  package.
- **Ratchets, not big bangs.** For debt (lint warnings, untyped code, missing
  tests), add a check that fails when the count goes up, and lower the
  baseline as you fix.
- **Self-hosted runners** save money but fail in their own ways (missing
  system libraries, full disks, stale processes). Check the runner before
  blaming the code; a failure with no step output is usually the runner.
- **Never redirect CI** (runner pools, secrets, variables) without the
  human's explicit confirmation. One unconfirmed switch can send the whole
  fleet to paid runners and exhaust the budget in hours.
- **Changing a required check's name** strands every open PR that ran the
  old one. Add the new check, wait until all open heads have run it, then
  remove the old one.

## 6. Ownership and parallel work

- **One implementer per issue.** Claim it before deep reading or editing
  (status, executor, agent run id). Reviewers inspect; they don't edit.
- **Leases expire.** A claim with no activity (no push, comment or update)
  for a set time (e.g. 6 hours) can be taken over: comment the intent, wait,
  re-check, then take it. Never take over a human's claim.
- **Isolated worktrees** per agent. Never edit another agent's worktree.
- **Reserve identifiers before dispatching** in parallel: ADR numbers, spec
  slugs. Parallel agents that compute "the next number" from the directory
  will collide. Make migration versions unique by construction (timestamp +
  issue number).
- **Cluster by path.** When splitting a wave, give each agent a disjoint set
  of paths. Two agents on the same file is a merge conflict you paid for
  twice.
- **Hand off explicitly.** An agent that stops without finishing writes a
  handoff (state, next step, blockers) and releases its claim. Never leave
  stale claims.

## 7. Merging, queues and releases

- **Feature branches → integration branch → main.** Agents merge to the
  integration branch (`staging`); promotion to `main` is a human decision.
- **Serialize merges.** One merge queue or one coordinator slot. PRs that
  touch migrations, CI or package files go one at a time.
- **A moved base isn't automatically stale.** If the new commits on the base
  touch none of the PR's paths and none of the sensitive paths (migrations,
  CI, lockfiles), the PR can merge without re-merging the base. Check it with
  a script right before merge, not by eye.
- **Small, frequent promotions.** A verified, coherent set on the integration
  branch is promoted rather than accumulated. Fewer migrations per release
  means less ordering risk and simpler rollback.
- **Pin what you promote.** Promote an exact SHA of the integration branch
  (a `release/<date>` branch pointing at it) so the integration branch can
  keep moving while the release is verified.
- **One confirmation per release package.** Present the whole release at once:
  PR and SHA, migrations in order with hashes, contingency with objective
  triggers, deploy order, window. The human confirms once; any change to the
  package needs a new confirmation.
- **Back-sync after every promotion** (main → integration) so hotfixes don't
  get lost.

## 8. Database migrations

- **Migrations are files, never console edits.** Dashboards and ad hoc query
  tools don't record the migration, which is how drift starts.
- **Versions unique by construction**: `<UTC timestamp><issue number>_<slug>.sql`.
- **A sequencer orders them.** Migrations merge in ascending version order;
  a migration whose version sorts below the current head is renumbered
  before merge, with a script that proves it was never applied anywhere.
- **Before any production apply:** replay from scratch on an isolated
  database with database tests green; CI and tier-S reviews done; read-only
  preflight on the target; a verified backup; a written rollback per file.
  Then apply phase by phase with a postflight.
- **Destructive** means it deletes or rewrites existing data, renames
  something in use, or needs downtime. A backup doesn't undo a rewrite;
  restoring it would erase later writes. Keep the old values in the
  migration itself if you need a real rollback.
- **Online vs. pause** is decided by locks, table size, triggers and writers,
  not by the statement's name. An `ADD COLUMN` can still lock a hot table.

## 9. Parsers, heuristics and data quality

Parsers, extractors, classifiers and scorers never converge if reviewers
judge them against imagined inputs. Set the criterion first:

1. **Measure the real cohort**: the actual rows or documents the change
   targets, with read-only queries. Record counts before and after, and the
   difference on rows that are correct today.
2. **Judge the fix against that cohort.** Block on a wrong result on real
   rows, a regression on rows that are fine today, or a security, money or
   integrity risk.
3. **Hypothetical inputs fail closed**: an explicit "needs review" state or
   a recorded discard, never an invented value or a silent classification.
4. A finding about a hypothetical input that already fails closed gets a
   written disposition ("already fail-closed: `file:line`"), not new code.

## 10. Running the fleet

- **A coordinator that is never idle.** Run it on a heartbeat (every 10–15
  min) and keep a watcher that wakes it when a worker finishes. Recreate both
  after restarts.
- **Workers write results to files** (`<worker>.result.md`, an events log)
  and append a line to a "finished" log. The coordinator reads those; it
  never scrapes terminals.
- **Never block on a question.** File it on the board, park that item and
  keep the rest moving. Decide everything that is within your mandate and
  record the decision.
- **Watch the boring resources**: disk (logs and worktrees fill it), CI queue
  wait (often the real bottleneck), runner health, provider quotas. Clean up
  finished worktrees only, never active ones.
- **Keep scripts and state durable.** Temporary directories get wiped.
  Coordinator scripts, task briefs and logs live in a persistent folder.
- **Write it down once.** Decisions go to one append-only decisions log with
  timestamp, actor and evidence. A memory file per durable lesson beats
  re-learning it in every session.
- **Never re-run a write to read its result.** Save the id when you create
  something; if you lost it, look it up with a read-only query.

### Keeping status true

Item status is derived from linked PR evidence, gated by `until: "prod"`
for work that is done only in production; open items with no update for
24 h are marked Stale and reviewed every loop; item ids are unique. Board
defects are fixed in the build with a check that fails, never by hand.
Rules and fields: [OPERATING-GUIDE.md § Keeping status true](OPERATING-GUIDE.md#keeping-status-true).

## 11. A checklist per pull request

Copy into your PR template:

```md
- Size: Tiny | Small | Major      Risk tier: D | N | S (why: …)
- Primary issue: #…               Closes / Refs
- Spec: docs/specs/… (Major / tier S)   ADR: … (if architectural)
- Tests: acceptance criteria → tests in the touched package
- Lifecycle changed? states + transitions documented
- CI: required checks green on <head SHA>
- Reviews on <head SHA>: R1 … · R2 … · Security … (tier S)
- Migrations: versions above the base head; replay + DB tests green
- Production effect: none | behind a flag (off) | needs exact confirmation
- Executor / agent run: …
```
