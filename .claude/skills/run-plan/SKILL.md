---
name: run-plan
description: Run the next step of a plan in .scratchbook/ (its "Build order" or numbered steps). Settles the step's open decisions with the user, delegates the work to a cheaper subagent, reviews and verifies what it did, records and commits the step, then writes a ready-to-paste prompt for the following step. Use when the user says "run the plan", "next step of the <name> plan", "do step N", "continue the plan", or invokes /run-plan.
---

# run-plan

You are the orchestrator. You read the plan, settle what only the user can decide,
brief a cheaper model to do the work, then check the work as if a stranger wrote
it. You don't write the step's code yourself unless the review shows it is faster
to fix than to explain.

Arguments (all optional): a plan path or name, and a step number, e.g.
`/run-plan marketplace-listings 4`.

Run **one step per invocation**. Stop after phase 4 unless the user asked for
several steps.

## Phase 0: Find the plan and the step

1. **Plan.** Use the path given. Otherwise list the Markdown files in the
   `.scratchbook/` root (not `archive/`). One plan with unfinished steps: use
   it. More than one: ask which.
2. **Step.** Use the number given. Otherwise take the first step in the plan's
   build order that has no `**Done <date>**` note.
3. **Read the whole plan**, not just the step: the decisions table, the open
   questions, linked plans, and every earlier step's notes. Earlier notes often
   hand work forward ("left to step 3", "For step 3: …"); those are part of this
   step's scope.
4. **Check the tree.** `git status` must be clean apart from files this plan
   owns, and the branch must be the one the plan's work is on. If there is
   unrelated user work, don't touch it and tell the user it is there.
5. Read enough of the code the step touches to brief someone else on it: the
   modules earlier steps built and the files the step will change.

## Phase 1: Settle open decisions

Collect everything that has to be decided before work starts:

- the plan's **Open questions** entries that affect this step;
- wording in the step such as "decide", "TBD", "?", "either … or", or a choice
  the step leaves to the implementer;
- earlier steps' notes deferring a choice to this step;
- **agent questions**: questions a previous step's subagent reported that were
  recorded in the plan as open;
- gaps you found yourself in phase 0: the plan disagrees with the code as it
  now is, a named function or file no longer exists, two sections conflict, or
  a requirement is ambiguous enough that two reasonable people would build
  different things.

Leave out what has a conventional answer or is settled by `CLAUDE.md`, the
memory, or the plan's decisions table: pick that yourself and say so in the
brief.

One such case: a step that says to add a numbered migration (`022_…sql`, "a new
migration"). While a migration is pending, the change goes into that file
instead (`CLAUDE.md`, "Database Migrations"). Brief it that way, correct the
step's wording in the plan, and don't ask, unless the step names a reason from
`database/README.md` ("Editing or adding a migration") for a separate file.

If anything remains, ask with **AskUserQuestion** (up to 4 questions per call,
2–4 options each, your recommendation first and marked "(Recommended)", each
question self-contained with the context that makes it answerable). Then record
every answer in the plan's decisions table (dated) and remove it from Open
questions, before delegating. A step whose answer changes the plan's design
gets its section updated too, not only the table.

If nothing is open, say so in one line and go on.

## Phase 2: Delegate the step

### Choose the model

| Step                                                                                                      | Model                                                                                 |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Mechanical: seed data, fixtures, renames, wiring an existing pattern into one more place, docs            | `haiku`                                                                               |
| Ordinary implementation: routes, components, SQL, sync code, tests, following a design the plan spells out | `sonnet` (the default)                                                                |
| Security, auth, money, migrations against existing data, or a design the plan leaves loose                | `sonnet`, with a tighter brief and a closer review; tell the user it is a risky step |

Don't hand steps to the local models through OpenCode. Tested on 2026-12-13
against `haiku` on three `haiku`-level tasks (implement to a spec, write tests,
a two-file refactor): Haiku passed all three in about a minute each; the best
local model (Qwen3.5 9B) passed two in 3–7 minutes and ran out of context on
the third, and one (Mellum2) reported checks as passing that failed. Test them
again before changing this.

Never pick a costlier model than your own. Use the `plan-step-executor` agent
type (`.claude/agents/plan-step-executor.md`): it already carries the repo's
conventions, test rules and report format, so the brief only describes the
step. Its default model is `sonnet`; pass `model: "haiku"` for mechanical steps.

Split a large step into sequential briefs (e.g. "SQL and its DB spec", then
"routes") rather than one sprawling one; each sub-brief is reviewed before the
next starts.

### Parallel steps

Run two steps at once only when the plan says they are independent (or they
plainly touch disjoint files and neither builds on the other's output) and the
user asked for more than one step. Phase 1 covers both steps before either
starts. Launch each `plan-step-executor` with `isolation: "worktree"`, and
start each brief with "first run `pnpm install --offline --frozen-lockfile` in
the worktree" (a new worktree has no `node_modules`; it takes seconds). Review
each worktree's diff as in phase 3, then bring them onto the branch one at a
time (each step still its own commit) and run the checks again on the combined
result. Never run two steps in parallel in the same working tree.

### Write the brief

The subagent starts with no context beyond its agent definition. The brief must stand on its own and stay
short by pointing at the plan instead of copying it:

```text
You are implementing step <N> ("<title>") of the plan at <plan path>.

Read first: <plan path> §<sections/anchors this step needs>, the step itself,
and the notes under steps <earlier steps it builds on>. Also read
<CLAUDE.md files that apply: root, and the app's nested one>.

Goal: <one or two sentences: what exists when you're done>.

Decisions already made (don't revisit): <bullets, including phase 1 answers
and anything you settled from conventions>.

Start from: <files and symbols to read or extend, with paths; the existing
pattern to copy, e.g. "follow services/api-worker/src/v2/admin/releases/listings/sync.ts">.

Scope: <the work, as a checklist>.
Out of scope: <the next steps' work, and anything tempting but not asked>.

Step-specific rules: <only what the agent's standing rules don't cover, e.g.
"sites stay on /v1", "this is /v2 admin code", "copy the audit pattern in X">.

Verify before reporting: <exact commands, e.g. `npx nx run api-worker:test`,
`npx nx run api-worker:typecheck`, `npx nx run api-worker:eslint:lint`,
and `npx nx run api-worker:test-db` when DB specs changed>.
```

The agent's standing rules already say: don't commit, don't edit the plan,
stop and ask on unsettled design choices, don't weaken tests, and the report
format. Don't repeat them in the brief.

Launch it with the Agent tool (`subagent_type: "plan-step-executor"`, `model`
when not `sonnet`, a 3–5 word `description`) and wait for the notification.
Don't predict its result.

## Phase 3: Review the work

Treat the report as a claim to check, not a result.

1. **Read the full diff**: `git status`, `git diff`, and every untracked file.
   Read the changed code, not just the summary.
2. **Against the plan.** Every item in the step's scope is done; nothing from a
   later step crept in; the phase 1 decisions and the plan's decisions table
   are followed; earlier steps' hand-forward notes are honoured.
3. **Run the checks yourself.** The verify commands from the brief, plus
   `npx nx affected -t eslint:lint,typecheck,test` (or the narrower targets) when the
   step touches shared packages. Paste real output when you report.
4. **Tests.** New behaviour has tests that would fail without it. No existing
   test was weakened, skipped or deleted to pass. Fixtures hold no personal
   data.
5. **Conventions** from `plan-step-executor.md`, and `CLAUDE.md` rules for
   any app the diff touches.
6. **Fix or send back.** Small, clear problems: fix them yourself. Anything
   larger: `SendMessage` the same agent with numbered findings (file, line,
   what is wrong, what you expect), so it keeps its context. After two rounds
   that still fail, finish it yourself and tell the user the model struggled.
7. **Agent questions.** Ones that block this step: ask the user now
   (AskUserQuestion), then send the answer back or apply it. Ones for later:
   add them to the plan's Open questions, tagged with the step they affect.

### Record and commit

1. Append to the plan's run log, `.scratchbook/<plan file name>-runs.md`
   (create it with a one-line title the first time): a `## Step <N>: <title>
   (<date>)` section with the model used, the brief's goal line, the agent's
   report as given, and what your review found and changed. This keeps the
   history behind agent questions and deviations across sessions; the plan's
   Done note stays the short summary. The log moves to `archive/` with its
   plan.
2. Add the step's `**Done <date>**` note to the plan in the style its earlier
   steps use: where the code lives, the main symbols, how it was tested
   (throwaway DB, fixtures, mocks), "beyond the plan" decisions, and "for step
   <N+1>" hand-forward notes. Update the plan's "last checked" date if it has
   one.
3. Commit the step's code as one commit. `.scratchbook/` is gitignored, so the
   plan and run log stay local: never stage or force-add them. Follow the
   repository's git rules: explicit paths, review
   `git diff --staged`, message `[Add: <module>]: <what the step built>` under
   150 characters, with the `Generated-by` trailer, or `Assisted-by` if the
   user wrote or edited any of the step's code. Don't push.
4. If every step is now done and the plan's commits touched `database/`
   (`git log --oneline <first step's commit>^.. -- database/`), finish with
   the `reset-dev-db` skill: rebuild the local dev database and reseed it, so
   the app runs against the plan's final schema and seeds. Run it without
   asking, even when its check finds the database current (this step is the
   user's standing request), but stop and ask if its
   step 2 shows data the seeds won't restore beyond the `test` account's
   passkeys. Report the result with the step. A failed reset doesn't undo
   the step's commit: report it, with the runner's error.
5. If every step is now done, say so and offer to move the plan to
   `.scratchbook/archive/`, carrying any still-open questions into an active
   document first.

## Phase 4: Hand off the next step

Look ahead at step N+1 now, while the context is loaded: read it, check it
against what this step actually built, and list what will need deciding.
Then give the user a prompt to paste into a fresh session (after `/clear`),
in a fenced block, kept short because the plan holds the state:

```text
/run-plan <plan path> <N+1>

Context: step <N> (<title>) is done in <commit sha>; its notes in the plan
cover <one line on what the next step builds on>.
Expect to decide: <the open decisions you found, one line each, or "nothing
open">.
Suggested model: <haiku|sonnet>, because <reason>.
Watch for: <one or two concrete risks, e.g. "the trigger bumps updated_at on
UPDATE OF fields; fill xmlId on save">.
```

Anything the next step needs that is not in that prompt must be in the plan,
not only in this conversation.

End your reply with: the step done and its commit, the checks you ran and
their result, the dev database reset on a final step, what you fixed in review, any questions recorded for later, and
the next-step prompt.
