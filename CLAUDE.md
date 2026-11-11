# Project instructions for Claude

## Git branch naming

Name branches after the task, never with random or auto-generated names
(e.g. `claude/vigilant-brown-0eq5f5`).

- Format: `claude/<task-slug>`, lowercase kebab-case, short and descriptive.
- For phased work, include the phase: `claude/phase-<n>-<task-slug>`.
- Examples: `claude/phase-0-project-setup`, `claude/phase-1-market-data-rest`, `claude/fix-orderbook-rounding`.
- If the session was assigned a randomly named branch, create a task-named branch
  instead and develop/push there.
- One branch per task; don't reuse a branch for unrelated work.

## Branching and merging workflow

- `main` is the default and integration branch.
- Work is delivered phase by phase: each phase gets its own branch (e.g. `claude/phase-2-...`)
  and is merged into `main` via a pull request once reviewed.
- Start a new phase branch from the latest `main`. If the previous phase isn't merged yet,
  branch from the previous phase branch so the work stacks, and say so in the PR.
- Never push directly to `main`.
