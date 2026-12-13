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

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");
// LogGuide "Object ID": player ids start with byte 10. Checked against 3.0.3.7 logs, where every
// 10 actor in 03 has a job and every owner field is a 10 id.
const isPlayer = (id: string) => normalize(id).startsWith("10");

// Outgoing damage per damage effect: a player's own hits, plus its pets' via the 21/22 owner field.
// Hits on a player id (friendly fire) are dropped; hits on anything else count as enemy damage.
export function* playerDamage(
  items: Iterable<AttributedItem>,
): Generator<PlayerDamage, void, undefined> {
  for (const item of items) {
    if (item.type !== "action-effect") continue;
    const { event } = item;
    const viaOwner = !isPlayer(event.sourceId);
    const player = viaOwner ? event.ownerId : event.sourceId;
    if (player === undefined || !isPlayer(player)) continue;
    if (isPlayer(event.targetId)) continue;
    for (const effect of event.effects) {
      if (effect.kind !== "damage" || effect.damage === undefined) continue;
      yield Object.freeze({
        player: normalize(player),
        viaOwner,
        targetId: normalize(event.targetId),
        outcome: effect.outcome,
        amount: effect.damage,
        lineNumber: event.lineNumber,
        timestamp: event.timestamp,
        window: item.window,
      });
    }
  }
}
