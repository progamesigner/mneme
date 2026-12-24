import { isPlayerId, normalizeId } from "./actors";
import type { AddCombatant } from "./events";

export type PlayerName = Readonly<{
  // Player id as 8 uppercase hex digits.
  id: string;
  name: string;
  worldId: number | undefined;
  lineNumber: number;
}>;

// A 03 line on a player with a nonempty name gives a row when the name differs from the last one seen for that id.
export function nameTracker() {
  const names = new Map<string, string>();
  return (event: AddCombatant): PlayerName | undefined => {
    const { name, worldId, lineNumber } = event;
    const id = normalizeId(event.id);
    if (!isPlayerId(id) || name === "" || names.get(id) === name)
      return undefined;
    names.set(id, name);
    return { id, name, worldId, lineNumber };
  };
}
