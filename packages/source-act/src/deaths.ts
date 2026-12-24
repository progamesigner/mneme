import { hex8, isPlayer, parseId } from "./actors";
import type { Encounter } from "./encounters";
import type { Death } from "./events";
import type { Hit, Tick } from "./readings";
import { timestampMs } from "./time";
import { entry } from "./windowed";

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

export function deathTracker() {
  // The last closed window.
  let last: { windowId: number; endMs: number } | undefined;
  // Per player, recent entries, oldest first.
  const recent = new Map<number, RecapEntry[]>();
  const remember = (
    line: Hit | Tick,
    what: Pick<RecapEntry, "kind" | "id" | "name" | "damage" | "heal">,
  ) => {
    const { lineNumber, timeMs, hp, maxHp } = line;
    const { kind, id, name, damage, heal } = what;
    const [sourceId, sourceName] = [line.sourceId(), line.sourceName()];
    const list = entry(recent, line.target, () => []);
    list.push({
      lineNumber,
      timeMs,
      kind,
      id,
      name,
      sourceId,
      sourceName,
      damage,
      heal,
      hp,
      maxHp,
    });
    // Stamps can step back a little, so trim only what is far behind and keep at most twice the limit.
    while (
      list.length > RECAP_LIMIT * 2 ||
      ((list[0] as RecapEntry).timeMs < timeMs - RECAP_MS * 2 &&
        list.length > 1)
    )
      list.shift();
  };
  return {
    hit(hit: Hit) {
      const { damage, heal, actionId } = hit;
      if (!isPlayer(hit.target) || (damage === 0 && heal === 0)) return;
      remember(hit, {
        kind: "action",
        id: actionId,
        name: hit.actionName(),
        damage,
        heal,
      });
    },
    tick(tick: Tick) {
      const { dot, amount, effectId } = tick;
      const [damage, heal] = dot ? [amount, 0] : [0, amount];
      remember(tick, {
        kind: dot ? "dot" : "hot",
        id: effectId,
        name: "",
        damage,
        heal,
      });
    },
    // window is the start line of the window open at the death's line.
    death(
      event: Death,
      timeMs: number,
      window: number | undefined,
    ): PlayerDeath | undefined {
      const player = parseId(event.targetId);
      if (!isPlayer(player)) return undefined;
      const { lineNumber, sourceId, sourceName } = event;
      const afterEnd =
        window === undefined &&
        last !== undefined &&
        timeMs - last.endMs <= DEATH_GRACE_MS;
      const recap = (recent.get(player) ?? [])
        .filter((e) => e.timeMs >= timeMs - RECAP_MS)
        .slice(-RECAP_LIMIT);
      recent.delete(player);
      const windowId = afterEnd ? last?.windowId : window;
      return {
        windowId,
        player: hex8(player),
        timeMs,
        lineNumber,
        sourceId,
        sourceName,
        afterEnd,
        recap,
      };
    },
    close({ start, end }: Encounter) {
      const endMs = end && timestampMs(end.timestamp);
      last =
        endMs === undefined ? undefined : { windowId: start.lineNumber, endMs };
    },
  };
}
