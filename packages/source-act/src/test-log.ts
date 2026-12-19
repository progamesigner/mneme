import { expect } from "vitest";
import type { PlayerDeath } from "./deaths";
import { type LogItem, summarizeLog, type WindowParts } from "./fast-summary";
import type { PlayerName } from "./names";
import type { EncounterOutcome } from "./outcomes";
import type { ActorOwner } from "./owners";

// Test helper: runs summarizeLog over log lines through the byte paths and through the decoder only,
// checks that both give the same items, and returns them.
export function logItems(
  lines: readonly string[],
  groups?: ReadonlyMap<number, string>,
): LogItem[] {
  const bytes = new TextEncoder().encode(lines.map((l) => `${l}\n`).join(""));
  const items = [...summarizeLog([bytes], groups)];
  expect(items).toEqual([...summarizeLog([bytes], groups, true)]);
  return items;
}

// One analysis of every window that has it, in window order.
export const windowsOf = <K extends keyof WindowParts>(
  key: K,
  lines: readonly string[],
  groups?: ReadonlyMap<number, string>,
) =>
  logItems(lines, groups).flatMap((i) =>
    i.type === "window" && i[key]
      ? [i[key] as NonNullable<WindowParts[K]>]
      : [],
  );

// Items that stream as lines are read (deaths, outcomes, names, owners), in order.
type Streamed = {
  death: PlayerDeath;
  outcome: EncounterOutcome;
  name: PlayerName;
  owner: ActorOwner;
};
export const streamOf = <T extends keyof Streamed>(
  type: T,
  lines: readonly string[],
): Streamed[T][] =>
  logItems(lines).flatMap((i) =>
    i.type === type ? [(i as unknown as Record<T, Streamed[T]>)[type]] : [],
  );
