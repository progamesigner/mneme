import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem, ActionEffect, Periodic } from "./events";
import { timestampMs } from "./time";

export type HealingRow = Readonly<{
  // Player id as 8 uppercase hex digits.
  player: string;
  // Damage figures that enemies' 21/22 lines and DoT ticks dealt to this player.
  taken: number;
  // Heal figures of this player's (or its pets') 21/22 lines on any target, overheal included.
  healing: number;
  // Estimated part of healing above the target's missing HP before each line (overhealOf).
  overheal: number;
}>;
export type HealingWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // Sorted by player id; only players with a nonzero figure.
  rows: readonly HealingRow[];
  // HoT ticks on players: a 24 line adds up every HoT on its target, so they are not credited to anyone.
  hot: number;
}>;

const hex8 = (id: number) => id.toString(16).toUpperCase().padStart(8, "0");
// LogGuide "Object ID": player ids start with byte 10.
const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;
// The heal figures of one line above maxHp - hp, both logged before the effect; 0 when either is unknown or maxHp
// is 0. Several heals on one line share the room. Checked against 37 lines: docs/architecture.md.
export function overhealOf(
  heal: number,
  hp: number | undefined,
  maxHp: number | undefined,
) {
  if (hp === undefined || maxHp === undefined || maxHp === 0) return 0;
  return Math.max(0, heal - Math.max(0, maxHp - hp));
}

const TAKEN = 0;
const HEAL = 1;
const HOT = 2;

// Shared by takenAndHealing and summarizeLog. Figures are kept per window id (start line) with their time, so
// close can apply the window's [startMs, endMs + END_GRACE_MS] range as summarizeWindows does for damage.
export function healingTracker() {
  // window id -> flat [kind, player, timeMs, amount, overheal] tuples.
  const pending = new Map<number, number[]>();
  const add = (
    windowId: number | undefined,
    kind: number,
    player: number,
    timeMs: number,
    amount: number,
    over = 0,
  ) => {
    if (windowId === undefined || amount === 0) return;
    let list = pending.get(windowId);
    if (list === undefined) {
      list = [];
      pending.set(windowId, list);
    }
    list.push(kind, player, timeMs, amount, over);
  };
  return {
    taken: (w: number | undefined, player: number, t: number, a: number) =>
      add(w, TAKEN, player, t, a),
    heal: (
      w: number | undefined,
      player: number,
      t: number,
      a: number,
      over: number,
    ) => add(w, HEAL, player, t, a, over),
    hot: (w: number | undefined, t: number, a: number) => add(w, HOT, 0, t, a),
    action(event: ActionEffect, windowId: number | undefined) {
      if (windowId === undefined) return;
      const t = timestampMs(event.timestamp);
      if (t === undefined) return;
      const source = Number.parseInt(event.sourceId, 16);
      const owner =
        event.ownerId === undefined ? 0 : Number.parseInt(event.ownerId, 16);
      const caster = isPlayer(source) ? source : isPlayer(owner) ? owner : 0;
      const target = Number.parseInt(event.targetId, 16);
      let damage = 0;
      let heal = 0;
      for (const e of event.effects) {
        if (e.kind === "damage") damage += e.damage ?? 0;
        else if (e.kind === "heal") heal += e.amount;
      }
      if (caster === 0 && isPlayer(target))
        add(windowId, TAKEN, target, t, damage);
      if (caster !== 0)
        add(
          windowId,
          HEAL,
          caster,
          t,
          heal,
          overhealOf(heal, event.targetHp, event.targetMaxHp),
        );
    },
    periodic(event: Periodic, windowId: number | undefined) {
      const target = Number.parseInt(event.targetId, 16);
      if (windowId === undefined || !isPlayer(target)) return;
      const t = timestampMs(event.timestamp);
      if (t === undefined) return;
      if (event.which === "DoT") add(windowId, TAKEN, target, t, event.amount);
      else add(windowId, HOT, 0, t, event.amount);
    },
    close(encounter: Encounter): HealingWindow | undefined {
      const windowId = encounter.start.lineNumber;
      const list = pending.get(windowId) ?? [];
      pending.delete(windowId);
      const startMs = timestampMs(encounter.start.timestamp);
      const endMs = encounter.end && timestampMs(encounter.end.timestamp);
      if (startMs === undefined || endMs === undefined || endMs <= startMs)
        return undefined;
      const rows = new Map<
        number,
        { taken: number; healing: number; overheal: number }
      >();
      let hot = 0;
      for (let i = 0; i < list.length; i += 5) {
        const kind = list[i] as number;
        const player = list[i + 1] as number;
        const t = list[i + 2] as number;
        const amount = list[i + 3] as number;
        if (t < startMs || t > endMs + END_GRACE_MS) continue;
        if (kind === HOT) {
          hot += amount;
          continue;
        }
        let row = rows.get(player);
        if (row === undefined) {
          row = { taken: 0, healing: 0, overheal: 0 };
          rows.set(player, row);
        }
        if (kind === TAKEN) row.taken += amount;
        else {
          row.healing += amount;
          row.overheal += list[i + 4] as number;
        }
      }
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        rows: Object.freeze(
          [...rows]
            .sort((a, b) => a[0] - b[0])
            .map(([player, row]) =>
              Object.freeze({ player: hex8(player), ...row }),
            ),
        ),
        hot,
      });
    },
  };
}

// Per closed window: damage taken and direct healing per player, and the window's HoT ticks on players.
// Taken: damage figures of 21/22 lines on a player whose source is not a player or a player's pet, plus DoT ticks
// on a player. Healing: heal figures of 21/22 lines cast by a player or a pet with a player owner (credited to the
// owner), on any target. A line counts for the window open at it when stamped in [startMs, endMs + END_GRACE_MS].
// Windows that are unterminated or whose end is not after their start are skipped. Rules: docs/architecture.md.
export function* takenAndHealing(
  items: Iterable<ActEventItem>,
): Generator<HealingWindow, void, undefined> {
  const tracker = healingTracker();
  for (const item of scanEncounters(
    items,
    (e) => e.type === "action-effect" || e.type === "periodic",
  )) {
    if (item.type === "pass") {
      const { event } = item;
      const windowId = item.window?.lineNumber;
      if (event.type === "action-effect") tracker.action(event, windowId);
      else if (event.type === "periodic") tracker.periodic(event, windowId);
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}
