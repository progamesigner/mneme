import { actionKind } from "./actions";
import { hex8, isPlayer } from "./actors";
import type { Encounter } from "./encounters";
import { windowLists } from "./windowed";

// Party buffs that raise damage dealt by a percentage: status id to the increase. Values from the game's action
// tooltips (XIVAPI v2 ActionTransient at 7.38, version 3309dd1cf84f989d, retrieved 2026-12-15); action ids noted.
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
  // Embolden on the Red Mage itself raises only its magic damage (patch 7.4 made it 10%).
  [0x4d7, 0.05],
  [0xe65, 0.05], // Starry Muse (34675)
  [0xf09, 0.05], // Dokumori (36957), on the enemy: damage taken
  [0x10cf, 0.05], // Dokumori
  // Single-target: the Balance (37023) and the Spear (37026) give 6% to their roles, else 3% (cardIncrease).
  [0xf2f, 0.06],
  [0xf31, 0.06],
  // Standard Finish (16003) on the dancer and its partner: 2/5% for 1-2 steps; 2 steps is assumed.
  [0x71d, 0.05],
  [0x839, 0.05],
]);

// Party buffs that raise the critical hit or direct hit rate: status id to the added rate (same tooltips).
export const critBuffs: ReadonlyMap<number, number> = new Map([
  [0x312, 0.1], // Battle Litany (3557)
  [0x4c5, 0.1], // Chain Stratagem (7436), on the enemy: critical hits taken
  [0x721, 0.2], // Devilment (16011), on the dancer and its partner
]);
export const directBuffs: ReadonlyMap<number, number> = new Map([
  [0x8d, 0.2], // Battle Voice (118)
  [0x721, 0.2], // Devilment
]);
// Debuffs logged on the enemy that raise the damage it takes from everyone.
export const onEnemies: ReadonlySet<number> = new Set([0xf09, 0x10cf, 0x4c5]);
// Buffs one player gives one other; aDPS leaves out only these (BuffShareRow.single).
export const singleTarget: ReadonlySet<number> = new Set([
  0xf2f, 0xf31, 0x71d, 0x839, 0x721,
]);
// Tanks and melee DPS (ClassJob ids, with base classes) get 6% from the Balance; other roles from the Spear.
const MELEE_OR_TANK = new Set([
  1, 2, 3, 4, 19, 20, 21, 22, 29, 30, 32, 34, 37, 39, 41,
]);
// A card's increase for the target's job; 6% when the job is unknown.
export const cardIncrease = (effectId: number, job: number | undefined) =>
  job === undefined || (effectId === 0xf2f) === MELEE_OR_TANK.has(job)
    ? 0.06
    : 0.03;
// A critical hit deals 1.35 + the player's own critical hit rate times the damage (the same stat sets both:
// 1.4 at the base 5%); a direct hit deals 1.25 times.
export const critMultiplier = (rate: number) => 1.35 + rate;
export const DIRECT_MULTIPLIER = 1.25;

// Buffs that raise only magic damage.
const magicOnly = new Set([0x4d7]);

// The damage type of a damage effect: LogGuide ActionEffect flags bits 16-19, 5 for magic (observed: the Red Mage's
// Fleche logs 72xxxx, piercing, and Enchanted Riposte 75xxxx).
export const isMagicFlag = (flags: number) => ((flags >>> 16) & 0xf) === 5;
const CRITICAL = 0x2000;
const DIRECT = 0x4000;

// Guaranteed outcomes, from the 7.38 tooltips (XIVAPI v2 ActionTransient and Status, version 3309dd1cf84f989d):
// actions that always deliver a critical (direct) hit, by action id.
export const guaranteedActions: ReadonlyMap<number, number> = new Map([
  ...[16463, 16465, 25753, 25792, 34678, 34679, 34680, 36925, 36982].map(
    (id): [number, number] => [id, CRITICAL | DIRECT],
  ),
  ...[7487, 16486, 25781, 25782, 36966, 36968].map((id): [number, number] => [
    id,
    CRITICAL,
  ]),
]);
// Statuses on the attacker that make its weaponskills (or the listed actions) critical (direct) hits. Observed: the hit
// that consumes Reassembled, Life Surge or Inner Release is logged before the status's 30 line.
type Gate = Readonly<{ outcome: number; actions?: ReadonlySet<number> }>;
const OPO_BONUS: Gate = {
  outcome: CRITICAL,
  actions: new Set([53, 25767, 36945]), // Bootshine, Shadow of the Destroyer, Leaping Opo
};
const guaranteeing: ReadonlyMap<number, Gate> = new Map<number, Gate>([
  [0x56, { outcome: CRITICAL | DIRECT }], // Berserk
  [0x353, { outcome: CRITICAL | DIRECT }], // Reassembled
  [0x74, { outcome: CRITICAL }], // Life Surge
  [0xcbb, { outcome: CRITICAL }], // Life Surge
  [0x499, { outcome: CRITICAL | DIRECT, actions: new Set([3549, 3550]) }], // Inner Release: Fell Cleave, Decimate
  [0x6b, OPO_BONUS], // Opo-opo Form
  [0x6e, OPO_BONUS], // Perfect Balance
  [0x9d1, OPO_BONUS], // Formless Fist
]);
const tracked = (id: number) =>
  damageBuffs.has(id) ||
  critBuffs.has(id) ||
  directBuffs.has(id) ||
  guaranteeing.has(id);

export type BuffShareRow = Readonly<{
  // Actor id as 8 uppercase hex digits: a player credited with damage, or a buff's source.
  actor: string;
  // Damage of this player's hits that other actors' buffs added.
  external: number;
  // Damage this actor's buffs added to other players' hits.
  given: number;
  // The part of external from single-target buffs (singleTarget).
  single: number;
}>;
export type BuffShareWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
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

type Active = { source: number; start: number; end: number; value: number };
// [source, increase, single-target] of a buff active at a hit.
type Part = readonly [number, number, boolean];
type Live = readonly Part[];
type Hit = {
  timeMs: number;
  actor: number;
  amount: number;
  flags: number;
  // Outcomes this hit was guaranteed (CRITICAL, DIRECT bits), only those it shows.
  sure: number;
  // [source, increase] of the percentage, critical hit rate and direct hit rate buffs active at the hit.
  damage: Live;
  crit: Live;
  direct: Live;
};
const NONE: Live = Object.freeze([]);

// A player's own rate of an outcome: (outcomes - the rate its buffs added, summed over its hits) / hits, as the
// expected outcome of a hit is the own rate plus the buffs'; hits guaranteed that outcome are left out.
// Critical hits are at least the base 5%; with no random hits the base rate is used.
const ownRate = (
  hits: readonly Hit[],
  bit: number,
  key: "crit" | "direct",
  floor: number,
) => {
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
    ? floor
    : Math.min(0.95, Math.max(floor, (outcomes - added) / n));
};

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
  const onPlayer = new Map<number, Map<number, Active>>();
  const onEnemy = new Map<number, Map<number, Active>>();
  const jobs = new Map<number, number>();
  const hits = windowLists<Hit>();
  return {
    // A 03 line's job of a player, for card values.
    job(id: number, job: number) {
      if (isPlayer(id) && job !== 0) jobs.set(id, job);
    },
    // A 26 line; duration in seconds, undefined when the line has none.
    add(
      time: number,
      source: number,
      target: number,
      effectId: number,
      duration: number | undefined,
    ) {
      if (!tracked(effectId)) return;
      const enemy = onEnemies.has(effectId);
      if (enemy === isPlayer(target)) return;
      const byTarget = enemy ? onEnemy : onPlayer;
      let buffs = byTarget.get(target);
      if (buffs === undefined) {
        buffs = new Map();
        byTarget.set(target, buffs);
      }
      buffs.set(effectId, {
        source,
        value:
          effectId === 0xf2f || effectId === 0xf31
            ? cardIncrease(effectId, jobs.get(target))
            : 0,
        start: time,
        end:
          duration === undefined
            ? Number.POSITIVE_INFINITY
            : time + Math.round(duration * 1000),
      });
    },
    // A 30 line; it ends the buff only when it is from the source that applied it.
    remove(time: number, source: number, target: number, effectId: number) {
      const active = (onEnemies.has(effectId) ? onEnemy : onPlayer)
        .get(target)
        ?.get(effectId);
      if (active && active.source === source)
        active.end = Math.min(active.end, time);
    },
    // A damage row of the summary, credited to actor (a player), with its effect's flags and the line's action
    // and target ids.
    damage(
      windowId: number,
      actor: number,
      timeMs: number,
      amount: number,
      flags: number,
      actionId: number,
      target: number,
    ) {
      if (amount === 0) return;
      let sure = guaranteedActions.get(actionId) ?? 0;
      const damage: Part[] = [];
      const crit: Part[] = [];
      const direct: Part[] = [];
      const magic = isMagicFlag(flags);
      for (const [effectId, b] of [
        ...(onPlayer.get(actor) ?? []),
        ...(onEnemy.get(target) ?? []),
      ]) {
        if (timeMs < b.start || timeMs >= b.end) continue;
        if (!magic && magicOnly.has(effectId)) continue;
        const gate = guaranteeing.get(effectId);
        if (
          gate &&
          (gate.actions
            ? gate.actions.has(actionId)
            : actionKind(actionId) === "gcd")
        )
          sure |= gate.outcome;
        const single = singleTarget.has(effectId);
        const pct = damageBuffs.get(effectId);
        if (pct !== undefined) damage.push([b.source, b.value || pct, single]);
        const c = critBuffs.get(effectId);
        if (c !== undefined) crit.push([b.source, c, single]);
        const d = directBuffs.get(effectId);
        if (d !== undefined) direct.push([b.source, d, single]);
      }
      hits.push(windowId, {
        timeMs,
        actor,
        amount,
        flags,
        sure: sure & flags,
        damage: damage.length ? damage : NONE,
        crit: crit.length ? crit : NONE,
        direct: direct.length ? direct : NONE,
      });
    },
    close(encounter: Encounter): BuffShareWindow | undefined {
      const taken = hits.take(encounter);
      if (taken === undefined) return undefined;
      const byActor = new Map<number, Hit[]>();
      for (const hit of taken.items) {
        const list = byActor.get(hit.actor);
        if (list === undefined) byActor.set(hit.actor, [hit]);
        else list.push(hit);
      }
      const rates = new Map(
        [...byActor].map(([actor, list]) => [
          actor,
          {
            critical: ownRate(list, CRITICAL, "crit", 0.05),
            direct: ownRate(list, DIRECT, "direct", 0),
          },
        ]),
      );
      const rows = new Map<
        number,
        { external: number; given: number; single: number }
      >();
      const rowOf = (id: number) => {
        let row = rows.get(id);
        if (row === undefined) {
          row = { external: 0, given: 0, single: 0 };
          rows.set(id, row);
        }
        return row;
      };
      for (const hit of taken.items) {
        const own = rates.get(hit.actor) ?? { critical: 0.05, direct: 0 };
        const weights: Part[] = hit.damage.map(([s, b, single]) => [
          s,
          Math.log1p(b),
          single,
        ]);
        const rate = (
          live: Live,
          base: number,
          multiplier: number,
          sure: boolean,
        ) => {
          const added = live.reduce((sum, part) => sum + part[1], 0);
          if (added === 0) return;
          if (sure) {
            const w = Math.log1p(added * (multiplier - 1));
            for (const [s, x, single] of live)
              weights.push([s, (w * x) / added, single]);
            return;
          }
          // The buffs' share of this outcome's extra damage, as one equivalent multiplier.
          const share = added / (base + added);
          const g = multiplier / (1 + (1 - share) * (multiplier - 1));
          for (const [s, x, single] of live)
            weights.push([s, (Math.log(g) * x) / added, single]);
        };
        if (hit.flags & CRITICAL)
          rate(
            hit.crit,
            own.critical,
            critMultiplier(own.critical),
            (hit.sure & CRITICAL) !== 0,
          );
        if (hit.flags & DIRECT)
          rate(
            hit.direct,
            own.direct,
            DIRECT_MULTIPLIER,
            (hit.sure & DIRECT) !== 0,
          );
        const total = weights.reduce((sum, part) => sum + part[1], 0);
        if (total === 0) continue;
        const added = hit.amount - hit.amount / Math.exp(total);
        for (const [source, w, single] of weights) {
          if (source === hit.actor) continue;
          const part = (added * w) / total;
          rowOf(hit.actor).external += part;
          if (single) rowOf(hit.actor).single += part;
          rowOf(source).given += part;
        }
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
        rates: Object.freeze(
          [...rates]
            .sort((a, b) => a[0] - b[0])
            .map(([id, r]) => Object.freeze({ actor: hex8(id), ...r })),
        ),
      });
    },
  };
}
