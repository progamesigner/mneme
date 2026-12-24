import { hex8, isPlayer } from "./actors";
import { type ClosedRange, entry, type Tracker, windowList } from "./windowed";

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
export type HealingWindow = ClosedRange &
  Readonly<{
    // Sorted by player id; only players with a nonzero figure.
    rows: readonly HealingRow[];
    // HoT ticks on players: a 24 line adds up every HoT on its target, so they are not credited to anyone.
    hot: number;
    heals: readonly DirectHeal[];
  }>;

// The heal figures of one line above maxHp - hp, both logged before the effect; 0 when either is unknown or maxHp
// is 0. Several heals on one line share the room. Close to the HP after the heal in 37 lines, so kept as an estimate.
const overhealOf = (
  heal: number,
  hp: number | undefined,
  maxHp: number | undefined,
) =>
  hp === undefined || !maxHp ? 0 : Math.max(0, heal - Math.max(0, maxHp - hp));

export function healingTracker(): Tracker<HealingWindow> {
  // Damage taken by a player, or a HoT tick (no player).
  const flows = windowList<{
    timeMs: number;
    player: string | undefined;
    amount: number;
  }>();
  const direct = windowList<DirectHeal>();
  const flow = (timeMs: number, player: string | undefined, amount: number) => {
    if (amount !== 0) flows.push({ timeMs, player, amount });
  };
  return {
    hit(
      { timeMs, source, caster, target, actionId, damage, heal, hp, maxHp },
      open,
    ) {
      if (!open) return;
      if (caster === 0) {
        if (isPlayer(target)) flow(timeMs, hex8(target), damage);
      } else if (heal !== 0)
        direct.push({
          player: hex8(caster),
          target: hex8(target),
          actionId,
          timeMs,
          pet: caster !== source,
          amount: heal,
          overheal: overhealOf(heal, hp, maxHp),
          hpKnown: hp !== undefined && !!maxHp,
        });
    },
    tick({ timeMs, target, dot, amount }, open) {
      if (open) flow(timeMs, dot ? hex8(target) : undefined, amount);
    },
    close(range) {
      const heals = direct.take(range);
      const taken = flows.take(range);
      if (range === undefined || !heals || !taken) return undefined;
      const rows = new Map<
        string,
        { taken: number; healing: number; overheal: number }
      >();
      const rowOf = (player: string) =>
        entry(rows, player, () => ({ taken: 0, healing: 0, overheal: 0 }));
      let hot = 0;
      for (const { player, amount } of taken)
        if (player === undefined) hot += amount;
        else rowOf(player).taken += amount;
      for (const h of heals) {
        const row = rowOf(h.player);
        row.healing += h.amount;
        row.overheal += h.overheal;
      }
      return {
        ...range,
        // Ids have eight digits, so their text sorts like their number.
        rows: [...rows]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([player, row]) => ({ player, ...row })),
        hot,
        heals,
      };
    },
  };
}
