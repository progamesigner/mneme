import { type Encounter, type Mark, scanEncounters } from "./encounters";
import type { ActEventItem, Death } from "./events";
import { timestampMs } from "./time";

export type PlayerDeath = Readonly<{
  // Start line of the window the death belongs to; undefined when it belongs to none.
  windowId: number | undefined;
  // Player id as 8 uppercase hex digits.
  player: string;
  timeMs: number;
  lineNumber: number;
  // Source as the 25 line writes it (E0000000 when there is none).
  sourceId: string;
  sourceName: string;
  // The line came after the window's end line, within DEATH_GRACE_MS of its timestamp.
  afterEnd: boolean;
}>;

// 25 lines come 2.05-3.85 s after the last hit on the player in the three 3.0.3.7 logs, so a wipe's deaths often
// follow the end 260. 5 s covers that delay plus the end stamp's back-dating (max 486 ms seen).
export const DEATH_GRACE_MS = 5000;

// LogGuide "Object ID": player ids start with byte 10.
const isPlayer = (id: string) =>
  Math.floor(Number.parseInt(id, 16) / 0x1000000) === 0x10;

// The death state machine shared by playerDeaths and summarizeLog; window is the start of the window open at the
// line, as scanEncounters reports it.
export function deathTracker() {
  let last: { windowId: number; endMs: number } | undefined;
  return {
    observe(event: Death, window: Mark | undefined): PlayerDeath | undefined {
      if (!isPlayer(event.targetId)) return undefined;
      // The envelope accepts the same timestamps as timestampMs, so this does not happen on decoded lines.
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return undefined;
      let windowId = window?.lineNumber;
      const afterEnd =
        window === undefined &&
        last !== undefined &&
        timeMs - last.endMs <= DEATH_GRACE_MS;
      if (afterEnd) windowId = last?.windowId;
      return Object.freeze({
        windowId,
        player: event.targetId.toUpperCase(),
        timeMs,
        lineNumber: event.lineNumber,
        sourceId: event.sourceId,
        sourceName: event.sourceName,
        afterEnd,
      });
    },
    close(encounter: Encounter) {
      const endMs = encounter.end && timestampMs(encounter.end.timestamp);
      last =
        endMs === undefined
          ? undefined
          : { windowId: encounter.start.lineNumber, endMs };
    },
  };
}

// One row per 25 line on a player, in input order. A death belongs to the window open at its line; with none open,
// to the window that closed last if the death is stamped at most DEATH_GRACE_MS after that window's end line.
// Rules and sources are in docs/architecture.md.
export function* playerDeaths(
  items: Iterable<ActEventItem>,
): Generator<PlayerDeath, void, undefined> {
  const tracker = deathTracker();
  for (const item of scanEncounters(items, (e) => e.type === "death")) {
    if (item.type === "pass") {
      const row = tracker.observe(item.event as Death, item.window);
      if (row) yield row;
    } else if (item.type === "encounter") tracker.close(item.encounter);
  }
}
