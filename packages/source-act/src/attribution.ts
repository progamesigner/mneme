import { type EncounterItem, type Mark, scanEncounters } from "./encounters";
import type { ActEventItem, ActionEffect } from "./events";

export type AttributedItem =
  | EncounterItem
  | Readonly<{
      type: "action-effect";
      event: ActionEffect;
      // Start of the window open at this line; undefined outside any window.
      window: Mark | undefined;
    }>;

// Hits come out at once in input order; windows come out when they close.
export function* attributeActionEffects(
  items: Iterable<ActEventItem>,
): Generator<AttributedItem, void, undefined> {
  for (const item of scanEncounters(items, (e) => e.type === "action-effect")) {
    if (item.type !== "pass") yield item;
    else if (item.event.type === "action-effect") {
      yield Object.freeze({
        type: "action-effect",
        event: item.event,
        window: item.window,
      });
    }
  }
}
