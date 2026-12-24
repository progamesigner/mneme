import type { ActorId, WindowInput } from "@review/combat";
import { isPlayer, parseId } from "./actors";
import type { AttributedItem } from "./attribution";
import type { Encounter, Mark } from "./encounters";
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

// Members of a window: the 11 list in effect at its start line plus every 11 list inside it.
export function partyTracker() {
  let current: readonly string[] = [];
  let inside: Set<string> | undefined;
  return {
    observe({ ids }: PartyList, open: boolean) {
      // The first 11 inside a window: current is still the list at its start.
      if (open) inside = new Set([...(inside ?? current), ...ids]);
      current = ids;
    },
    // Player ids in the party at any point of the window; call once, when it closes.
    close(): ActorId[] {
      const ids = [...(inside ?? current)].map(parseId).filter(isPlayer);
      inside = undefined;
      return [...new Set(ids)] as ActorId[];
    },
  };
}

// A window for the stat layer; its id is its start line.
export const windowOf = ({ start, end }: Encounter) => ({
  windowId: start.lineNumber,
  startMs: timestampMs(start.timestamp) ?? Number.NaN,
  endMs: end && (timestampMs(end.timestamp) ?? Number.NaN),
});

// Turns attributed ACT items into the stat layer's input, one item at a time. Rows outside any window are not emitted;
// a window without rows still is, after its members. Pass one party tracker when feeding items in several calls.
export function* combatInput(
  items: Iterable<AttributedItem>,
  party = partyTracker(),
): Generator<CombatInputItem, void, undefined> {
  for (const item of items) {
    if (item.type === "party")
      party.observe(item.event, item.window !== undefined);
    else if (item.type === "encounter") {
      const window = windowOf(item.encounter);
      const { windowId } = window;
      for (const actor of party.close())
        yield Object.freeze({ type: "member", windowId, actor });
      yield Object.freeze({ type: "window", ...window });
    } else if (item.type === "action-effect") {
      const window: Mark | undefined = item.window;
      if (window === undefined) continue;
      for (const { player, amount, lineNumber, timestamp } of playerDamage([
        item,
      ])) {
        const timeMs = timestampMs(timestamp);
        const actor = parseId(player) as ActorId;
        const windowId = window.lineNumber;
        yield Object.freeze(
          timeMs === undefined
            ? { type: "diagnostic", code: "invalid-timestamp", lineNumber }
            : { type: "damage", windowId, actor, timeMs, amount },
        );
      }
    }
  }
}
