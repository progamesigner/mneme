# Mneme agent guide

Read README.md first, then the docs it links. No chat history is needed.

## Where things are

- docs/product.md: scope, user flow and release order with acceptance criteria.
- docs/architecture.md: data flow, contracts and every rule or data-source decision, with its reason.
- docs/support.md: verified region, version and plugin combinations, known limits, how to verify a new one.
- docs/verification.md: real-log comparison results per analysis.
- docs/development.md: layout, commands, checks and deployment.
- Current state: `git tag` and `git log`. This file holds no progress log.

## Rules

- Inspect `git status` before editing and preserve uncommitted files. Work in a worktree under `.worktrees/`, not on main.
- Use npm workspaces and the root lockfile. `npm run check` must pass before a commit.
- Do not upload logs, publish, deploy, tag or push without a request in the current task.
- Real logs stay in the ignored `private/`. Only synthetic logs (private/browser feeders) may go into previews or screenshots shared with others.
- In the Bash sandbox `npm run check` works; signing, pushing and `git worktree add` must run outside it. There is no tsx: bundle private checks with esbuild.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
Analysis changes need 0 mismatches in the private real-log checks; record the numbers in docs/verification.md.
Changes that do not touch analysis must keep the report JSON hashes of the three real logs.
Keep decisions in docs/architecture.md and scope in docs/product.md. Do not append chat transcripts, progress logs or duplicate plans.
