import type { ActorId, WindowInput } from "@review/combat";
import type { AttributedItem } from "./attribution";
import type { Mark } from "./encounters";
import type { PartyList } from "./events";
import { playerDamage } from "./ownership";
import { timestampMs } from "./time";

export type CombatInputItem =
  | WindowInput
  | Readonly<{
      type: "diagnostic";
      code: "invalid-timestamp";
      lineNumber: number;
    }>;

export type PartyTracker = {
  observe(event: PartyList, window: Mark | undefined): void;
  // Player ids (10 prefix) in the party at any point of the window; call once, when it closes.
  close(windowId: number): ActorId[];
};

// Members of a window: the 11 list in effect at its start line plus every 11 list inside it.
export function partyTracker(): PartyTracker {
  let current: readonly string[] = [];
  let inside: { windowId: number; ids: Set<string> } | undefined;
  const players = (ids: Iterable<string>) =>
    [...ids]
      .map((id) => Number.parseInt(id, 16))
      .filter((id) => Math.floor(id / 0x1000000) === 0x10) as ActorId[];
  return {
    observe(event, window) {
      if (window !== undefined) {
        // The first 11 inside a window: current is still the list at its start.
        inside ??= { windowId: window.lineNumber, ids: new Set(current) };
        for (const id of event.ids) inside.ids.add(id);
      }
      current = event.ids;
    },
    close(windowId) {
      const ids = inside?.windowId === windowId ? inside.ids : current;
      if (inside?.windowId === windowId) inside = undefined;
      return [...new Set(players(ids))];
    },
  };
}

// Turns attributed ACT items into the stat layer's input, one item at a time. The window id is its
// start line. Rows outside any window are not emitted; a window without rows still is, after its
// members. Pass one party tracker when feeding items in several calls.
export function* combatInput(
  items: Iterable<AttributedItem>,
  party: PartyTracker = partyTracker(),
): Generator<CombatInputItem, void, undefined> {
  for (const item of items) {
    if (item.type === "party") party.observe(item.event, item.window);
    else if (item.type === "encounter") {
      const { start, end } = item.encounter;
      for (const actor of party.close(start.lineNumber))
        yield Object.freeze({
          type: "member",
          windowId: start.lineNumber,
          actor,
        });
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
