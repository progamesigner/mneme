import { creditOf, hex8, isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import type { ActionEffect, Periodic } from "./events";
import { timestampMs } from "./time";
import { closedRange, inWindow } from "./windowed";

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
export type DirectHeal = Readonly<{
  player: string;
  target: string;
  actionId: number;
  timeMs: number;
  pet: boolean;
  amount: number;
  overheal: number;
  hpKnown: boolean;
}>;
export type HealingWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // Sorted by player id; only players with a nonzero figure.
  rows: readonly HealingRow[];
  // HoT ticks on players: a 24 line adds up every HoT on its target, so they are not credited to anyone.
  hot: number;
  heals: readonly DirectHeal[];
}>;

// LogGuide "Object ID": player ids start with byte 10.
// The heal figures of one line above maxHp - hp, both logged before the effect; 0 when either is unknown or maxHp
// is 0. Several heals on one line share the room. Close to the HP after the heal in 37 lines, so kept as an estimate.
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

// For summarizeLog. Figures are kept per window id (start line) with their time, so
// close can apply the window's [startMs, endMs + END_GRACE_MS] range as summarizeWindows does for damage.
export function healingTracker() {
  // window id -> flat [kind, player, timeMs, amount, overheal] tuples.
  const pending = new Map<number, number[]>();
  const direct = new Map<number, DirectHeal[]>();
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
  const heal = (
    w: number | undefined,
    player: number,
    t: number,
    amount: number,
    over: number,
    actionId: number,
    target: number,
    pet: boolean,
    hpKnown: boolean,
  ) => {
    add(w, HEAL, player, t, amount, over);
    if (w === undefined || amount === 0) return;
    let list = direct.get(w);
    if (list === undefined) {
      list = [];
      direct.set(w, list);
    }
    list.push(
      Object.freeze({
        player: hex8(player),
        target: hex8(target),
        actionId,
        timeMs: t,
        pet,
        amount,
        overheal: over,
        hpKnown,
      }),
    );
  };
  return {
    taken: (w: number | undefined, player: number, t: number, a: number) =>
      add(w, TAKEN, player, t, a),
    heal,
    hot: (w: number | undefined, t: number, a: number) => add(w, HOT, 0, t, a),
    action(event: ActionEffect, windowId: number | undefined) {
      if (windowId === undefined) return;
      const t = timestampMs(event.timestamp);
      if (t === undefined) return;
      const source = Number.parseInt(event.sourceId, 16);
      const owner =
        event.ownerId === undefined ? 0 : Number.parseInt(event.ownerId, 16);
      const caster = creditOf(source, owner);
      const target = Number.parseInt(event.targetId, 16);
      let damage = 0;
      let healAmount = 0;
      for (const e of event.effects) {
        if (e.kind === "damage") damage += e.damage ?? 0;
        else if (e.kind === "heal") healAmount += e.amount;
      }
      if (caster === 0 && isPlayer(target))
        add(windowId, TAKEN, target, t, damage);
      if (caster !== 0)
        heal(
          windowId,
          caster,
          t,
          healAmount,
          overhealOf(healAmount, event.targetHp, event.targetMaxHp),
          event.actionId,
          target,
          caster !== source,
          event.targetHp !== undefined &&
            event.targetMaxHp !== undefined &&
            event.targetMaxHp > 0,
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
      const heals = direct.get(windowId) ?? [];
      direct.delete(windowId);
      const range = closedRange(encounter);
      if (range === undefined) return undefined;
      const { startMs, endMs } = range;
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
        if (!inWindow(t, range)) continue;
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
        heals: Object.freeze(heals.filter((h) => inWindow(h.timeMs, range))),
      });
    },
  };
}
