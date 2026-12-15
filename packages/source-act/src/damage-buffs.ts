import { hex8, isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import { windowLists } from "./windowed";

// Party buffs that raise damage dealt by a percentage: status id to the increase. Values from the game's action
// tooltips (XIVAPI v2 ActionTransient, game version a6763f1ad063eb10, retrieved 2026-12-15); the action id is noted.
// Crit and direct hit buffs (Battle Litany, Battle Voice) and debuffs on enemies are not percentages of damage dealt.
export const damageBuffs: ReadonlyMap<number, number> = new Map([
  [0x756, 0.06], // Divination (16552)
  // Technical Finish (16004) gives 1/2/3/5% for 1-4 steps; the status line does not say which, so 4 steps is assumed.
  [0x71e, 0.05],
  // Radiant Finale (25785) gives 2/4/6% for 1-3 coda; 3 is assumed for the same reason.
  [0xb94, 0.06],
  [0x4a1, 0.05], // Brotherhood (7396)
  [0xa27, 0.03], // Arcane Circle (24405)
  [0xa8f, 0.05], // Searing Light (25801)
  [0x511, 0.05], // Embolden on party members (7520)
  // Embolden on the Red Mage itself raises only its magic damage; 5% in 7.3 (patch 7.4 made it 10%).
  [0x4d7, 0.05],
  [0xe65, 0.05], // Starry Muse (34675)
]);

// Buffs that raise only magic damage.
const magicOnly = new Set([0x4d7]);

// The damage type of a damage effect: LogGuide ActionEffect flags bits 16-19, 5 for magic (observed: the Red Mage's
// Fleche logs 72xxxx, piercing, and Enchanted Riposte 75xxxx).
export const isMagicFlag = (flags: number) => ((flags >>> 16) & 0xf) === 5;

export type BuffShareRow = Readonly<{
  // Actor id as 8 uppercase hex digits: a player credited with damage, or a buff's source.
  actor: string;
  // Damage of this player's hits that other actors' buffs added.
  external: number;
  // Damage this actor's buffs added to other players' hits.
  given: number;
}>;
export type BuffShareWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // Sorted by actor id; only actors with a nonzero figure.
  rows: readonly BuffShareRow[];
}>;

type Active = { source: number; start: number; end: number };
type Hit = { timeMs: number; actor: number; parts: [number, number][] };

// Tracks the damage buffs on each player from 26/30 lines and splits every credited damage row: the buffs active at
// its stamp multiply it by the product of (1 + increase); the added part is shared by ln(1 + increase), so the shares
// do not depend on the order buffs are applied in. A buff the attacker gave itself stays its own.
// One buff id counts once: a newer 26 from another source replaces the older one.
export function buffShareTracker() {
  const onPlayer = new Map<number, Map<number, Active>>();
  const hits = windowLists<Hit>();
  return {
    // A 26 line; duration in seconds, undefined when the line has none.
    add(
      time: number,
      source: number,
      target: number,
      effectId: number,
      duration: number | undefined,
    ) {
      if (!damageBuffs.has(effectId) || !isPlayer(target)) return;
      let buffs = onPlayer.get(target);
      if (buffs === undefined) {
        buffs = new Map();
        onPlayer.set(target, buffs);
      }
      buffs.set(effectId, {
        source,
        start: time,
        end:
          duration === undefined
            ? Number.POSITIVE_INFINITY
            : time + Math.round(duration * 1000),
      });
    },
    // A 30 line; it ends the buff only when it is from the source that applied it.
    remove(time: number, source: number, target: number, effectId: number) {
      const active = onPlayer.get(target)?.get(effectId);
      if (active && active.source === source)
        active.end = Math.min(active.end, time);
    },
    // A damage row of the summary, credited to actor (a player); magic from the effect's flags (isMagicFlag).
    damage(
      windowId: number,
      actor: number,
      timeMs: number,
      amount: number,
      magic: boolean,
    ) {
      const buffs = onPlayer.get(actor);
      if (buffs === undefined || amount === 0) return;
      let product = 1;
      let weights = 0;
      const live: [number, number][] = [];
      for (const [effectId, b] of buffs) {
        if (timeMs < b.start || timeMs >= b.end) continue;
        if (!magic && magicOnly.has(effectId)) continue;
        const increase = damageBuffs.get(effectId) ?? 0;
        product *= 1 + increase;
        weights += Math.log1p(increase);
        live.push([b.source, Math.log1p(increase)]);
      }
      if (weights === 0) return;
      const added = amount - amount / product;
      const parts = live
        .filter(([source]) => source !== actor)
        .map(([source, w]): [number, number] => [
          source,
          (added * w) / weights,
        ]);
      if (parts.length) hits.push(windowId, { timeMs, actor, parts });
    },
    close(encounter: Encounter): BuffShareWindow | undefined {
      const taken = hits.take(encounter);
      if (taken === undefined) return undefined;
      const rows = new Map<number, { external: number; given: number }>();
      const rowOf = (id: number) => {
        let row = rows.get(id);
        if (row === undefined) {
          row = { external: 0, given: 0 };
          rows.set(id, row);
        }
        return row;
      };
      for (const hit of taken.items)
        for (const [source, part] of hit.parts) {
          rowOf(hit.actor).external += part;
          rowOf(source).given += part;
        }
      return Object.freeze({
        windowId: taken.windowId,
        startMs: taken.startMs,
        endMs: taken.endMs,
        rows: Object.freeze(
          [...rows]
            .sort((a, b) => a[0] - b[0])
            .map(([id, r]) => Object.freeze({ actor: hex8(id), ...r })),
        ),
      });
    },
  };
}
