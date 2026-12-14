import type { ActEventItem, AddCombatant } from "./events";

export type PlayerName = Readonly<{
  // Player id as 8 uppercase hex digits.
  id: string;
  name: string;
  lineNumber: number;
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

// Shared by playerNames and summarizeLog: a 03 line on a player id (10 prefix) with a nonempty name gives a row
// when the name differs from the last one seen for that id.
export function nameTracker() {
  const names = new Map<string, string>();
  return (event: AddCombatant): PlayerName | undefined => {
    const id = normalize(event.id);
    if (!id.startsWith("10") || event.name === "") return undefined;
    if (names.get(id) === event.name) return undefined;
    names.set(id, event.name);
    return Object.freeze({
      id,
      name: event.name,
      lineNumber: event.lineNumber,
    });
  };
}

// Player names as 03 lines give them, in line order, one row per change. The report shows them only on request.
export function* playerNames(
  items: Iterable<ActEventItem>,
): Generator<PlayerName, void, undefined> {
  const observe = nameTracker();
  for (const item of items) {
    if (item.type !== "event" || item.event.type !== "add-combatant") continue;
    const named = observe(item.event);
    if (named) yield named;
  }
}
