import { normalizeId } from "./actors";
import type { AddCombatant } from "./events";

export type PlayerName = Readonly<{
  // Player id as 8 uppercase hex digits.
  id: string;
  name: string;
  worldId: number | undefined;
  lineNumber: number;
}>;

// For summarizeLog: a 03 line on a player id (10 prefix) with a nonempty name gives a row
// when the name differs from the last one seen for that id.
export function nameTracker() {
  const names = new Map<string, string>();
  return (event: AddCombatant): PlayerName | undefined => {
    const id = normalizeId(event.id);
    if (!id.startsWith("10") || event.name === "") return undefined;
    if (names.get(id) === event.name) return undefined;
    names.set(id, event.name);
    return Object.freeze({
      id,
      name: event.name,
      worldId: event.worldId,
      lineNumber: event.lineNumber,
    });
  };
}
