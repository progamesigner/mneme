import { creditOf, hex8, isPlayerId, normalizeId, parseId } from "./actors";
import type { AttributedItem } from "./attribution";
import type { Mark } from "./encounters";

export type PlayerDamage = Readonly<{
  // Player id as 8 uppercase hex digits; for a pet this is its owner.
  player: string;
  viaOwner: boolean;
  targetId: string;
  outcome: "damage" | "blocked" | "parried";
  amount: number;
  lineNumber: number;
  timestamp: string;
  window: Mark | undefined;
}>;

// Outgoing damage per damage effect: a player's own hits, plus its pets' via the 21/22 owner field.
// Hits on a player id (friendly fire) are dropped; hits on anything else count as enemy damage.
export function* playerDamage(
  items: Iterable<AttributedItem>,
): Generator<PlayerDamage, void, undefined> {
  for (const item of items) {
    if (item.type !== "action-effect") continue;
    const { sourceId, ownerId, targetId, effects, lineNumber, timestamp } =
      item.event;
    const player = creditOf(parseId(sourceId), parseId(ownerId ?? "0"));
    if (player === 0 || isPlayerId(targetId)) continue;
    for (const effect of effects)
      if (effect.kind === "damage" && effect.damage !== undefined)
        yield Object.freeze({
          player: hex8(player),
          viaOwner: !isPlayerId(sourceId),
          targetId: normalizeId(targetId),
          outcome: effect.outcome,
          amount: effect.damage,
          lineNumber,
          timestamp,
          window: item.window,
        });
  }
}
