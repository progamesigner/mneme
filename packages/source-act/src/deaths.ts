import { type Encounter, type Mark, scanEncounters } from "./encounters";
import type { ActEventItem, ActionEffect, Death, Periodic } from "./events";
import { timestampMs } from "./time";

// One line that hit or healed the player: a 21/22 action, or a 24 DoT/HoT tick.
export type RecapEntry = Readonly<{
  lineNumber: number;
  timeMs: number;
  kind: "action" | "dot" | "hot";
  // Action id for an action, effect id for a tick (0 is common on HoT ticks).
  id: number;
  // Action name; ticks have none.
  name: string;
  sourceId: string;
  sourceName: string;
  // Sums over the line's damage effects with a figure, and over its heal effects.
  damage: number;
  heal: number;
  // Target HP as logged on the line, before the line's effects apply.
  hp: number | undefined;
  maxHp: number | undefined;
}>;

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
  // Lines on this player stamped at most RECAP_MS before the death and after their previous death, oldest first.
  recap: readonly RecapEntry[];
}>;

// 25 lines come 2.05-3.85 s after the last hit on the player in the three 3.0.3.7 logs, so a wipe's deaths often
// follow the end 260. 5 s covers that delay plus the end stamp's back-dating (max 486 ms seen).
export const DEATH_GRACE_MS = 5000;
// The killing hit comes 2-4 s before the 25 stamp, so 15 s before it shows about 11 s of the fight.
export const RECAP_MS = 15000;
export const RECAP_LIMIT = 30;

// LogGuide "Object ID": player ids start with byte 10.
const isPlayer = (id: string) =>
  Math.floor(Number.parseInt(id, 16) / 0x1000000) === 0x10;

// The death state machine shared by playerDeaths and summarizeLog; window is the start of the window open at the
// line, as scanEncounters reports it.
export function deathTracker() {
  let last: { windowId: number; endMs: number } | undefined;
  // Player id (uppercase) -> recent entries, oldest first.
  const recent = new Map<string, RecapEntry[]>();
  const remember = (target: string, entry: RecapEntry) => {
    const player = target.toUpperCase();
    let list = recent.get(player);
    if (list === undefined) {
      list = [];
      recent.set(player, list);
    }
    list.push(Object.freeze(entry));
    // Stamps can step back a little, so trim only what is far behind and keep at most twice the limit.
    while (
      list.length > RECAP_LIMIT * 2 ||
      ((list[0] as RecapEntry).timeMs < entry.timeMs - RECAP_MS * 2 &&
        list.length > 1)
    )
      list.shift();
  };
  return {
    // An entry read some other way (summarizeLog reads it from bytes); target is the player id as logged.
    remember,
    hit(event: ActionEffect) {
      if (!isPlayer(event.targetId)) return;
      let damage = 0;
      let heal = 0;
      for (const e of event.effects) {
        if (e.kind === "damage") damage += e.damage ?? 0;
        else if (e.kind === "heal") heal += e.amount;
      }
      if (damage === 0 && heal === 0) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      remember(event.targetId, {
        lineNumber: event.lineNumber,
        timeMs,
        kind: "action",
        id: event.actionId,
        name: event.actionName,
        sourceId: event.sourceId,
        sourceName: event.sourceName,
        damage,
        heal,
        hp: event.targetHp,
        maxHp: event.targetMaxHp,
      });
    },
    tick(event: Periodic) {
      if (!isPlayer(event.targetId)) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      const dot = event.which === "DoT";
      remember(event.targetId, {
        lineNumber: event.lineNumber,
        timeMs,
        kind: dot ? "dot" : "hot",
        id: event.effectId,
        name: "",
        sourceId: event.sourceId,
        sourceName: event.sourceName,
        damage: dot ? event.amount : 0,
        heal: dot ? 0 : event.amount,
        hp: event.targetHp,
        maxHp: event.targetMaxHp,
      });
    },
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
      const player = event.targetId.toUpperCase();
      const recap = (recent.get(player) ?? [])
        .filter((e) => e.timeMs >= timeMs - RECAP_MS)
        .slice(-RECAP_LIMIT);
      recent.delete(player);
      return Object.freeze({
        windowId,
        player,
        timeMs,
        lineNumber: event.lineNumber,
        sourceId: event.sourceId,
        sourceName: event.sourceName,
        afterEnd,
        recap: Object.freeze(recap),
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
// Each row carries the recap of 21/22/24 lines on the player.
// Rules and sources are in docs/architecture.md.
export function* playerDeaths(
  items: Iterable<ActEventItem>,
): Generator<PlayerDeath, void, undefined> {
  const tracker = deathTracker();
  for (const item of scanEncounters(
    items,
    (e) =>
      e.type === "death" || e.type === "action-effect" || e.type === "periodic",
  )) {
    if (item.type === "pass") {
      const { event } = item;
      if (event.type === "action-effect") tracker.hit(event);
      else if (event.type === "periodic") tracker.tick(event);
      else {
        const row = tracker.observe(event as Death, item.window);
        if (row) yield row;
      }
    } else if (item.type === "encounter") tracker.close(item.encounter);
  }
}
