# Mneme handoff

Start here after a context reset. Use this worktree, not the empty main checkout.
Read docs/product.md for scope and docs/architecture.md for contracts. No chat history is required.
Inspect git status before editing. Preserve uncommitted files. Use npm workspaces and the root lockfile.
Do not upload logs, publish, deploy, or push without a request.

## Current checkpoint

- packages/combat exposes summarize over normalized synthetic damage. Its immutable result uses a shared time denominator.
- apps/web is a Vue sample for two time windows. It persists only a display preference.
- Run npm run check. For isolated tests use npm test -w @review/combat or npm test -w @review/web.
- No real ACT fixtures or regional support have been verified. The roadmap is not a list of shipped features.

## Next task for 1.0

Build the first ACT input slice in packages/source-act. Keep the sample clearly separate.
Start with tests for UTF-8 chunks, CRLF split across reads, a final unterminated line, malformed timestamps
and an unknown record type. Compare whole-file decoding against every split of a small synthetic fixture.
Preserve line number, original byte offset, time including offset, record kind and stable input order.
Return explicit diagnostics. Do not guess damage from text or infer the region from the UI locale.
Pass when all chunkings produce identical records and diagnostics and npm run check passes.
Then verify one anonymized encounter against independent expected events before connecting it to summarize.
Do not check in raw logs, names or identifiers. Keep private inputs in ignored private/ only.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
When stopping, replace the checkpoint and next task here with verified facts, gaps and one testable next step.
Keep decisions in the two linked documents. Do not append chat transcripts or duplicate plans.
