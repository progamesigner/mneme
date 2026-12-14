import { type EncounterItem, type Mark, scanEncounters } from "./encounters";
import type {
  ActEventItem,
  ActionEffect,
  AddCombatant,
  PartyList,
} from "./events";

export type AttributedItem =
  | EncounterItem
  | Readonly<{
      type: "action-effect";
      event: ActionEffect;
      // Start of the window open at this line; undefined outside any window.
      window: Mark | undefined;
    }>
  // 03 lines pass through in input order so job labels can follow them.
  | Readonly<{ type: "combatant"; event: AddCombatant }>
  // 11 lines, with the window open at them, so windows can list members without damage.
  | Readonly<{ type: "party"; event: PartyList; window: Mark | undefined }>;

// Hits come out at once in input order; windows come out when they close.
export function* attributeActionEffects(
  items: Iterable<ActEventItem>,
): Generator<AttributedItem, void, undefined> {
  for (const item of scanEncounters(
    items,
    (e) =>
      e.type === "action-effect" ||
      e.type === "add-combatant" ||
      e.type === "party-list",
  )) {
    if (item.type !== "pass") yield item;
    else if (item.event.type === "action-effect") {
      yield Object.freeze({
        type: "action-effect",
        event: item.event,
        window: item.window,
      });
    } else if (item.event.type === "add-combatant") {
      yield Object.freeze({ type: "combatant", event: item.event });
    } else if (item.event.type === "party-list") {
      yield Object.freeze({
        type: "party",
        event: item.event,
        window: item.window,
      });
    }
  }
}
