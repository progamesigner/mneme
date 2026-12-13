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
- Verified on three real ACT 3.0.3.7 network logs (517 MB, 4.83M lines, CRLF, no BOM, valid UTF-8) kept in ignored private/:
  every physical line decodes to one record and the only diagnostic is unknown-record-type (one per non-00/01 line).
  An independent Python line scanner (not shared with the decoder) matched line, byte offset, kind, timestamp,
  field count and a CRC of the fields for every record, at 64 KiB, 4097 B and 1 MiB reused-buffer chunks.
  The decoder needed no fix. decodeActStream yields records and diagnostics one at a time; decodeAct is built on it and still keeps everything (2.6 GB peak for the largest log). Streaming the same logs against the independent expectations: 0 mismatches, peak RSS 320/245/197 MB (VmHWM of node 64 KiB chunks, incl. reading the expectation file).
- User-provided facts (not inferred from the logs): the three logs are from the Traditional Chinese (Taiwan) server, game version 7.3, ACT plugin 3.0.3.7.
- Typed decoding and summarize are unverified. The roadmap is not a list of shipped features.

## Next task for 1.0

Add typed decoding for 01 ChangeZone and 260 InCombat only.
Expected values come from an independent script over one anonymized encounter in private/: zone id, combat flags, order and counts.
Write a failing synthetic test first; keep raw logs, names and identifiers out of git.
Pass when typed output matches the independent expectations, chunking invariance holds and npm run check passes.
Keep the Vue sample separate until damage events are verified.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
When stopping, replace the checkpoint and next task here with verified facts, gaps and one testable next step.
Keep decisions in the two linked documents. Do not append chat transcripts or duplicate plans.
