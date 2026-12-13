# Mneme handoff

Start here after a context reset. Use this worktree, not the empty main checkout.
Read docs/product.md for scope and docs/architecture.md for contracts. No chat history is required.
Inspect git status before editing. Preserve uncommitted files. Use npm workspaces and the root lockfile.
Do not upload logs, publish, deploy, or push without a request.

## Current checkpoint

- packages/combat exposes summarize over normalized synthetic damage. Its immutable result uses a shared time denominator.
- apps/web is a Vue sample for two time windows. It persists only a display preference.
- packages/source-act decodes UTF-8 ACT network log envelopes into immutable records and diagnostics.
  It preserves physical line numbers, byte offsets, timestamp strings including offsets, kinds and input order.
  Only 00 and 01 type markers are recognized; fields and checksums remain opaque. Other kinds are retained with diagnostics.
- Synthetic tests cover every two-chunk byte split and fixed chunk size, split CRLF, unterminated lines,
  malformed timestamps, unknown kinds, invalid UTF-8 recovery, BOM offsets and reused reader buffers.
- npm run check passes: Biome, all three workspace typechecks, 25 tests (22 source-act) and the Vite build.
  For isolated input tests use npm test -w @review/source-act.
- No real ACT fixtures or regional support have been verified. The roadmap is not a list of shipped features.

## Next task for 1.0

Verify one anonymized encounter against independently prepared expected events before connecting to summarize.
Keep the input in ignored private/ only; do not check in raw logs, names or identifiers.
Record the explicit region, game and ACT format versions, and expected event order, timestamps and counts.
Add only the required typed record decoding with synthetic regression tests, without guessing damage from text
or inferring the region from the UI locale. Pass when decoded events match the independent expectations,
chunking invariance still holds and npm run check passes. Keep the Vue sample separate until that verification.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
When stopping, replace the checkpoint and next task here with verified facts, gaps and one testable next step.
Keep decisions in the two linked documents. Do not append chat transcripts or duplicate plans.
