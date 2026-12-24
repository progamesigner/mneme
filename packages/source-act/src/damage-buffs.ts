import { actionKind } from "./actions";
import { hex8, isPlayer } from "./actors";
import { type AddCombatant, CRITICAL, DIRECT } from "./events";
import { buffTable, damageIncrease, enemyBuffs } from "./party-buffs";
import { expiryOf } from "./readings";
import { type ClosedRange, entry, type Tracker, windowList } from "./windowed";

const BOTH = CRITICAL | DIRECT;
// A critical hit deals 1.35 + the player's own critical hit rate times the damage (the same stat sets both:
// 1.4 at the base 5%); a direct hit deals 1.25 times.
const BASE_CRITICAL_RATE = 0.05;
const critMultiplier = (rate: number) => 1.35 + rate;
const DIRECT_MULTIPLIER = 1.25;
const MAX_RATE = 0.95;

// The damage type of a damage effect: LogGuide ActionEffect flags bits 16-19, 5 for magic (observed: the Red Mage's
// Fleche logs 72xxxx, piercing, and Enchanted Riposte 75xxxx).
const isMagicFlag = (flags: number) => ((flags >>> 16) & 0xf) === 5;

// Guaranteed outcomes, from the 7.38 tooltips (XIVAPI v2 ActionTransient and Status, version 3309dd1cf84f989d):
// actions that always deliver a critical (direct) hit.
const SURE_ACTIONS: readonly [outcome: number, actions: readonly number[]][] = [
  [BOTH, [16463, 16465, 25753, 25792, 34678, 34679, 34680, 36925, 36982]],
  [CRITICAL, [7487, 16486, 25781, 25782, 36966, 36968]],
];
// Statuses on the attacker that make its weaponskills (or the listed actions) critical (direct) hits. Observed: the hit
// that consumes Reassembled, Life Surge or Inner Release is logged before the status's 30 line.
const OPO_ACTIONS = [53, 25767, 36945]; // Bootshine, Shadow of the Destroyer, Leaping Opo
const SURE_STATUSES: readonly [
  status: number,
  outcome: number,
  actions?: readonly number[],
][] = [
  [0x56, BOTH], // Berserk
  [0x353, BOTH], // Reassembled
  [0x74, CRITICAL], // Life Surge
  [0xcbb, CRITICAL], // Life Surge
  [0x499, BOTH, [3549, 3550]], // Inner Release: Fell Cleave, Decimate
  [0x6b, CRITICAL, OPO_ACTIONS], // Opo-opo Form
  [0x6e, CRITICAL, OPO_ACTIONS], // Perfect Balance
  [0x9d1, CRITICAL, OPO_ACTIONS], // Formless Fist
];
const sureActions = new Map(
  SURE_ACTIONS.flatMap(([outcome, ids]) => ids.map((id) => [id, outcome])),
);
const sureStatuses = new Map(
  SURE_STATUSES.map(([id, outcome, actions]) => [id, { outcome, actions }]),
);

export type BuffShareRow = Readonly<{
  // Actor id as 8 uppercase hex digits: a player credited with damage, or a buff's source.
  actor: string;
  // Damage of this player's hits that other actors' buffs added.
  external: number;
  // Damage this actor's buffs added to other players' hits.
  given: number;
  // The part of external from single-target buffs.
  single: number;
}>;
export type BuffShareWindow = ClosedRange &
  Readonly<{
    // Sorted by actor id; only actors with a nonzero figure.
    rows: readonly BuffShareRow[];
    // Per player with credited damage (sorted by id): its own critical and direct hit rates estimated from its hits.
    rates: readonly BuffRate[];
  }>;
export type BuffRate = Readonly<{
  actor: string;
  critical: number;
  direct: number;
}>;

type Active = { source: number; start: number; end: number; damage: number };
// What one source's buffs add to an outcome of a hit.
type Part = readonly [source: number, increase: number, single: boolean];
type HitFigure = {
  timeMs: number;
  actor: number;
  amount: number;
  flags: number;
  // Outcomes this hit was guaranteed (CRITICAL, DIRECT bits), only those it shows.
  sure: number;
  // The buffs active at the hit.
  damage: Part[];
  crit: Part[];
  direct: Part[];
};

const sumOf = (parts: readonly Part[]) =>
  parts.reduce((sum, part) => sum + part[1], 0);

// A player's own rate of an outcome: (outcomes - the rate its buffs added, summed over its hits) / hits, as the
// expected outcome of a hit is the own rate plus the buffs'; hits guaranteed that outcome are left out.
// With no random hits the base rate is used.
function ownRate(
  hits: readonly HitFigure[],
  bit: number,
  key: "crit" | "direct",
  base: number,
) {
  let n = 0;
  let outcomes = 0;
  let added = 0;
  for (const h of hits) {
    if (h.sure & bit) continue;
    n++;
    if (h.flags & bit) outcomes++;
    for (const part of h[key]) added += part[1];
  }
  return n === 0
    ? base
    : Math.min(MAX_RATE, Math.max(base, (outcomes - added) / n));
}

// Tracks the party buffs on each player from 26/30 lines and, at a window's close, splits every credited damage row
// among the sources of the buffs active at its stamp. Each buff gets a weight in log space: ln(1 + increase) for a
// percentage. On a critical hit the crit buffs, adding X to the own rate p, own X / (p + X) of the extra
// (multiplier - 1), so together they weigh ln(g), g = m / (1 + p / (p + X) * (m - 1)), split by increase; direct
// hits likewise with DIRECT_MULTIPLIER. A hit without that outcome gives rate buffs nothing. On a hit guaranteed
// that outcome the rate becomes damage (the tooltips' "damage dealt is increased"): weight ln(1 + X * (m - 1)).
// The hit's added part, amount - amount / exp(sum of weights), is shared by weight, so shares do not depend on
// order; a buff the attacker gave itself stays its own.
// One buff id counts once: a newer 26 from another source replaces the older one.
export function buffShareTracker() {
  // The buffs on each player and enemy.
  const buffed = new Map<number, Map<number, Active>>();
  const jobs = new Map<number, number>();
  const figures = windowList<HitFigure>();
  return {
    // The 03 line of a player gives the job, for card values.
    job(event: AddCombatant) {
      if (event.jobId !== 0)
        jobs.set(Number.parseInt(event.id, 16), event.jobId);
    },
    status(line) {
      const { add, timeMs, source, target, effectId } = line;
      const buff = buffTable.get(effectId);
      if (!buff && !sureStatuses.has(effectId)) return;
      if (enemyBuffs.has(effectId) === isPlayer(target)) return;
      if (add) {
        entry(buffed, target, () => new Map()).set(effectId, {
          source,
          start: timeMs,
          end: expiryOf(line),
          damage: buff ? damageIncrease(buff, jobs.get(target)) : 0,
        });
        return;
      }
      // A 30 line ends the buff only when it is from the source that applied it.
      const active = buffed.get(target)?.get(effectId);
      if (active?.source === source) active.end = Math.min(active.end, timeMs);
    },
    hit({ timeMs, caster, target, actionId, figures: all }, open) {
      if (!open || caster === 0 || isPlayer(target)) return;
      for (let i = 0; i < all.length; i += 2) {
        const flags = all[i] as number;
        const amount = all[i + 1] as number;
        if (amount === 0) continue;
        let sure = sureActions.get(actionId) ?? 0;
        const damage: Part[] = [];
        const crit: Part[] = [];
        const direct: Part[] = [];
        for (const on of [caster, target])
          for (const [effectId, b] of buffed.get(on) ?? []) {
            if (timeMs < b.start || timeMs >= b.end) continue;
            const buff = buffTable.get(effectId);
            if (buff?.magicOnly && !isMagicFlag(flags)) continue;
            const gate = sureStatuses.get(effectId);
            if (
              gate &&
              (gate.actions?.includes(actionId) ??
                actionKind(actionId) === "gcd")
            )
              sure |= gate.outcome;
            if (!buff) continue;
            const single = buff.single === true;
            if (b.damage) damage.push([b.source, b.damage, single]);
            if (buff.crit) crit.push([b.source, buff.crit, single]);
            if (buff.direct) direct.push([b.source, buff.direct, single]);
          }
        sure &= flags;
        figures.push({
          timeMs,
          actor: caster,
          amount,
          flags,
          sure,
          damage,
          crit,
          direct,
        });
      }
    },
    close(range): BuffShareWindow | undefined {
      const hits = figures.take(range);
      if (range === undefined || hits === undefined) return undefined;
      const byActor = new Map<number, HitFigure[]>();
      for (const hit of hits) entry(byActor, hit.actor, () => []).push(hit);
      const rows = new Map<
        number,
        { external: number; given: number; single: number }
      >();
      const rowOf = (id: number) =>
        entry(rows, id, () => ({ external: 0, given: 0, single: 0 }));
      const rates = new Map<number, { critical: number; direct: number }>();
      for (const [actor, list] of byActor)
        rates.set(actor, {
          critical: ownRate(list, CRITICAL, "crit", BASE_CRITICAL_RATE),
          direct: ownRate(list, DIRECT, "direct", 0),
        });
      for (const hit of hits) {
        const own = rates.get(hit.actor) as {
          critical: number;
          direct: number;
        };
        const weights: Part[] = hit.damage.map(([s, x, single]) => [
          s,
          Math.log1p(x),
          single,
        ]);
        // The weights of the buffs of one outcome's rate, when the hit shows it.
        const weigh = (
          bit: number,
          live: readonly Part[],
          base: number,
          m: number,
        ) => {
          const added = sumOf(live);
          if (!(hit.flags & bit) || added === 0) return;
          const weight =
            hit.sure & bit
              ? Math.log1p(added * (m - 1))
              : Math.log(m / (1 + (1 - added / (base + added)) * (m - 1)));
          for (const [s, x, single] of live)
            weights.push([s, (weight * x) / added, single]);
        };
        weigh(CRITICAL, hit.crit, own.critical, critMultiplier(own.critical));
        weigh(DIRECT, hit.direct, own.direct, DIRECT_MULTIPLIER);
        const total = sumOf(weights);
        if (total === 0) continue;
        const added = hit.amount - hit.amount / Math.exp(total);
        for (const [source, weight, single] of weights) {
          if (source === hit.actor) continue;
          const part = (added * weight) / total;
          rowOf(hit.actor).external += part;
          if (single) rowOf(hit.actor).single += part;
          rowOf(source).given += part;
        }
      }
      const listed = <T extends object>(map: Map<number, T>) =>
        [...map]
          .sort((a, b) => a[0] - b[0])
          .map(([id, row]) => ({ actor: hex8(id), ...row }));
      return { ...range, rows: listed(rows), rates: listed(rates) };
    },
  } satisfies Tracker<BuffShareWindow> & { job(event: AddCombatant): void };
}
