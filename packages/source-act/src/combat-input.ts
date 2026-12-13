import type { ActorId, WindowInput } from "@review/combat";
import type { AttributedItem } from "./attribution";
import { playerDamage } from "./ownership";
import { timestampMs } from "./time";

export type CombatInputItem =
  | WindowInput
  | Readonly<{
      type: "diagnostic";
      code: "invalid-timestamp";
      lineNumber: number;
    }>;

// Turns attributed ACT items into the stat layer's input, one item at a time. The window id is its
// start line. Rows outside any window are not emitted; a window without rows still is.
export function* combatInput(
  items: Iterable<AttributedItem>,
): Generator<CombatInputItem, void, undefined> {
  for (const item of items) {
    if (item.type === "encounter") {
      const { start, end } = item.encounter;
      yield Object.freeze({
        type: "window",
        windowId: start.lineNumber,
        startMs: timestampMs(start.timestamp) ?? Number.NaN,
        endMs:
          end === undefined
            ? undefined
            : (timestampMs(end.timestamp) ?? Number.NaN),
      });
    } else if (item.type === "action-effect") {
      for (const row of playerDamage([item])) {
        if (row.window === undefined) continue;
        const timeMs = timestampMs(row.timestamp);
        if (timeMs === undefined) {
          yield Object.freeze({
            type: "diagnostic",
            code: "invalid-timestamp",
            lineNumber: row.lineNumber,
          });
          continue;
        }
        yield Object.freeze({
          type: "damage",
          windowId: row.window.lineNumber,
          actor: Number.parseInt(row.player, 16) as ActorId,
          timeMs,
          amount: row.amount,
        });
      }
    }
  }
}
