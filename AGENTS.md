# Mneme handoff

Start here after a context reset. Use this worktree, not the empty main checkout.
Read docs/product.md for scope and docs/architecture.md for contracts. No chat history is required.
Inspect git status before editing. Preserve uncommitted files. Use npm workspaces and the root lockfile.
Do not upload logs, publish, deploy, or push without a request.

## Current checkpoint

- packages/combat exposes summarize over normalized synthetic damage. Its immutable result uses a shared time denominator.
- apps/web is a Vue sample for two time windows. It persists only a display preference.
- packages/source-act (envelope.ts, events.ts) decodes UTF-8 ACT network log lines into immutable records and diagnostics.
  decodeActStream yields records and diagnostics one at a time; decodeAct collects them and decodeActEvents adds typed events.
  Envelope: physical line numbers, byte offsets, timestamp strings including offsets, kinds and input order are preserved.
  Recognized kinds are 00, 01 and 260; other kinds are retained as raw with unknown-record-type.
  Typed: only 01 ChangeZone (hex zone id, name) and 260 InCombat (four 0/1 flags); the checksum stays opaque.
  Fields that do not match the documented layout stay raw with an invalid-fields diagnostic. Source is in docs/architecture.md.
- packages/source-act/src/encounters.ts: windowEncounters turns typed events into encounter windows one at a time.
  Opens at 260 inGameCombat 1, closes at 260 with 0 or at an intervening 01. Rules and diagnostics are in docs/architecture.md.
- Synthetic tests cover every two-chunk byte split and fixed chunk size, split CRLF, unterminated lines,
  malformed timestamps, unknown kinds, invalid UTF-8 recovery, BOM offsets, reused reader buffers,
  stream-equals-whole decoding, lazy reading and typed/invalid 01 and 260 lines.
- npm run check passes inside the Bash sandbox: Biome, all three workspace typechecks, 44 tests (41 source-act) and the Vite build.
  biome.json skips sandbox placeholder files (.claude, .idea, .mcp.json, .vscode). Signing and pushing still need to run outside it.
  For isolated input tests use npm test -w @review/source-act.
- User-provided facts (not inferred from the logs): the three logs in ignored private/ are from the Traditional Chinese
  (Taiwan) server, game version 7.3, ACT plugin 3.0.3.7 (517 MB, 4.83M lines, CRLF, no BOM, valid UTF-8).
- Verified on those logs: every line decodes to one record. An independent Python line scanner matched line, byte offset,
  kind, timestamp, field count and a CRC of the fields for every record. Streaming the same logs matched it with 0 mismatches
  and peak RSS (VmHWM, 64 KiB chunks, including reading the expectation file) of 320, 245 and 197 MB, against 2.6 GB for decodeAct.
- Typed 01/260 verified: a separate regex-based Python script (not sharing code) wrote line, offset, zone id and flags
  for all 01/260 lines (34+12+9 zones, 138+99+73 combat lines). decodeActEvents matched in order with 0 mismatches
  and 0 invalid-fields, at 64 KiB and 4097 B chunks. Every other line was raw. Names and timestamps were not compared.
- Encounters verified: a separate Python script (private/encounters-expect.py, no shared code) wrote start/end line, both
  timestamp strings, zone id and end reason for every window. windowEncounters matched in order with 0 mismatches at 64 KiB
  and 4097 B chunks: 61, 12 and 9 windows, all ended by combat-ended, plus 2, 1 and 1 combat-end-without-start.
  In these logs 260 lines also fire when only the ACT flag changes, so repeats with gameChanged 0 are normal and silent.
  No window was cut by a zone change or left open, so those two paths are covered by synthetic tests only.
  Zone names were not compared.
- Gaps: no damage, ActionEffect or combatant events are decoded; summarize is not wired to any log data.
  Zone id meanings are not mapped. The format document was not checked against 3.0.3.7 itself, only against these logs.
  Windows live in source-act until a standard event contract exists. The roadmap is not a list of shipped features.

## Next task for 1.0

Decode ActionEffect (21) and AOEActionEffect (22) lines into typed damage events. Write a failing synthetic test first
(single hit, multi-target, unknown or invalid fields stay raw with invalid-fields). Expected values come from an independent
script over the logs in private/: line, offset, source and target ids, action id, effect flags and damage. Keep raw logs,
names and identifiers out of git. Pass when events match with 0 mismatches and npm run check passes.
Then attribute hits to the encounter windows. Keep the Vue sample separate until damage events are verified.

## Working agreement

Add the smallest tested slice. Use mature libraries for general infrastructure.
Keep each layer testable without its neighbors. Do not create empty packages for roadmap features.
Start fixes with a failing test. Preserve old results when recomputing immutable snapshots.
When stopping, replace the checkpoint and next task here with verified facts, gaps and one testable next step.
Keep decisions in the two linked documents. Do not append chat transcripts or duplicate plans.
