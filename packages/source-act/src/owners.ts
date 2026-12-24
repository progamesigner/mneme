import { isPlayerId, normalizeId } from "./actors";
import type { AddCombatant } from "./events";

export type ActorOwner = Readonly<{
  // NPC id as 8 uppercase hex digits.
  id: string;
  // The player that owns it, as 8 uppercase hex digits; undefined once a 03 line gives the id no player owner.
  owner: string | undefined;
  // Its name is not a row of the game's name table (BNpcNameID 0 or unreadable): a chocobo companion's is the one
  // its owner typed. Pets (Eos, Carbuncle, autoturrets) have their table row.
  custom: boolean;
  lineNumber: number;
}>;

// A 03 line on a non-player id gives a row when the player owning it, or whether its name is custom, differs from the
// last row for that id. Ids are reused, so an id with no row yet has no owner.
export function ownerTracker() {
  const known = new Map<string, ActorOwner>();
  return (event: AddCombatant): ActorOwner | undefined => {
    const id = normalizeId(event.id);
    if (isPlayerId(id)) return undefined;
    const owned = event.ownerId !== undefined && isPlayerId(event.ownerId);
    const owner = owned ? normalizeId(event.ownerId ?? "") : undefined;
    const custom = owned && !event.npcNameId;
    const last = known.get(id);
    if (last?.owner === owner && (last?.custom ?? false) === custom)
      return undefined;
    const row = { id, owner, custom, lineNumber: event.lineNumber };
    known.set(id, row);
    return row;
  };
}
