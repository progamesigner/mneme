import { deepFreeze } from "@review/source-act";
import { lastOf } from "./memo";
import { ownCasts, petCasts, spansOf } from "./own";
import type { EffectUptime, SkillRow } from "./report";
import { within } from "./spans";

// What triggers a rule: the player's own cast, a cast that landed a combo step, a cast that dealt damage,
// a pet's cast, or a pet's cast that dealt damage (empty ids match every pet action).
export type Trigger = "cast" | "combo" | "hit" | "pet-cast" | "pet-hit";
export type GaugeValues = Readonly<Record<string, number>>;
export type GaugeRule = Readonly<{
  ids: readonly number[];
  on: Trigger;
  // Added to the gauge; negative spends.
  delta: number;
  // A spend costs nothing while the player has one of these statuses (Inner Release, Delirium).
  freeWith?: readonly number[];
  // The rule does nothing while the player has one of these statuses (Hypercharge under Hypercharged).
  skipWith?: readonly number[];
  // The rule works only while the player has one of these statuses (Dragon Kick's Opo-opo Fury).
  onlyWith?: readonly number[];
  // Spends only what is there, without counting a shortfall (an optional cost, as Aeolian Edge's Kazematoi).
  ifAny?: boolean;
  // Spends everything, at least -delta (Automaton Queen).
  all?: boolean;
  // Sets the gauge to delta; what was left is lost and counts as waste (Aetherflow, a new card draw).
  refill?: boolean;
  // A gain is halved (rounded down) when this holds for the values before it (Red Mage imbalance).
  halveIf?: (values: GaugeValues) => boolean;
}>;
export type GaugeGain = Readonly<{ at: number; key: string; delta: number }>;
export type GaugeSpec = Readonly<{
  // Also the message key of the gauge's name (gauge.<key>).
  key: string;
  max: number;
  initial?: number;
  rules: readonly GaugeRule[];
  // A gain every everyMs from the window start. With pauseAtCap the clock stops at the cap and restarts
  // at the next spend (lilies, Addersgall), and the stopped time counts as waste in units; without it,
  // gains at the cap are waste (Polyglot).
  tick?: Readonly<{ everyMs: number; amount: number; pauseAtCap?: boolean }>;
  // A gain every everyMs while the player has a status, at most max times per stretch (Meditate).
  statusTick?: Readonly<{
    status: number;
    everyMs: number;
    amount: number;
    max: number;
  }>;
  // Each own GCD cast that dealt damage while the player has one of these statuses adds amount (Blood Weapon).
  gcdWhile?: Readonly<{ statuses: readonly number[]; amount: number }>;
  // While the player has a status the cap is max; gaining it adds amount, and what is above the usual cap when it
  // ends is lost (Bloodfest since 7.4).
  raise?: Readonly<{ status: number; max: number; amount: number }>;
  // The value is time left in ms, running down; rules extend it (Darkside).
  timer?: boolean;
}>;
export type GaugeTrack = Readonly<{
  key: string;
  max: number;
  timer: boolean;
  // [ms from the window start, value after the change]; a timer gauge lists [time, ms left] at each change.
  steps: readonly (readonly [number, number])[];
  generated: number;
  spent: number;
  // Gains past the cap or lost to a refill (for a timer, extension time past the cap), and where they happened.
  wasted: number;
  wastes: readonly (readonly [number, number])[];
  // Spends the model could not cover: a missing generator or a value from before the window.
  shortfall: number;
  // For a timer gauge: spans with no time left, from the first extension on.
  down: readonly (readonly [number, number])[];
}>;

// A stretch tolerance for status ticks: the last tick and the status's removal share a stamp.
const STATUS_TICK_SLACK_MS = 500;

// One gauge during the replay.
class Gauge {
  value: number;
  // The cap now (GaugeSpec.raise changes it).
  max: number;
  // When a timer gauge runs out.
  expiry = 0;
  generated = 0;
  spent = 0;
  wasted = 0;
  shortfall = 0;
  wastes: [number, number][] = [];
  steps: [number, number][];
  down: [number, number][] = [];
  // Tick clock: the next gain (Infinity while stopped at the cap, since cappedAt).
  nextAt = Infinity;
  cappedAt = 0;

  constructor(readonly spec: GaugeSpec) {
    this.value = spec.initial ?? 0;
    this.max = spec.max;
    this.steps = [[0, this.value]];
    if (spec.tick && !this.stopsTick()) this.nextAt = spec.tick.everyMs;
  }
  private stopsTick() {
    const { tick, max } = this.spec;
    return tick?.pauseAtCap === true && this.value + tick.amount > max;
  }
  private waste(t: number, lost: number) {
    if (lost <= 0) return;
    this.wasted += lost;
    this.wastes.push([t, lost]);
  }
  private set(t: number, value: number) {
    this.value = value;
    this.steps.push([t, value]);
  }
  private extend(t: number, ms: number) {
    const left = Math.max(0, this.expiry - t);
    // The open down span either ran (close it here) or has not started yet (drop it).
    const open = this.down.at(-1);
    if (open && open[0] < t) open[1] = t;
    else if (open) this.down.pop();
    const over = Math.max(0, left + ms - this.max);
    this.waste(t, over);
    this.generated += ms - over;
    this.expiry = t + left + ms - over;
    this.down.push([this.expiry, Infinity]);
    this.steps.push([t, this.expiry - t]);
  }
  gain(t: number, delta: number) {
    if (this.spec.timer) return this.extend(t, delta);
    const over = Math.max(0, this.value + delta - this.max);
    this.waste(t, over);
    this.generated += delta - over;
    this.set(t, this.value + delta - over);
  }
  spend(t: number, { delta, all, ifAny }: GaugeRule) {
    const take = all ? Math.max(-delta, this.value) : -delta;
    const paid = Math.min(take, this.value);
    if (!ifAny) this.shortfall += take - paid;
    if (paid === 0) return;
    this.spent += paid;
    this.set(t, this.value - paid);
    this.resumeTick(t);
  }
  refill(t: number, delta: number) {
    this.waste(t, this.value);
    this.generated += delta;
    this.set(t, Math.min(this.spec.max, delta));
  }
  // Restarts a clock that stopped at the cap; the stopped time is waste.
  resumeTick(t: number) {
    const { tick } = this.spec;
    if (!tick?.pauseAtCap || this.nextAt !== Infinity) return;
    this.waste(
      this.cappedAt,
      ((t - this.cappedAt) / tick.everyMs) * tick.amount,
    );
    this.nextAt = t + tick.everyMs;
  }
  // Runs the tick clock up to t.
  advance(t: number) {
    const { tick } = this.spec;
    while (tick && this.nextAt <= t) {
      const at = this.nextAt;
      this.gain(at, tick.amount);
      this.nextAt = at + tick.everyMs;
      if (!this.stopsTick()) continue;
      this.nextAt = Infinity;
      this.cappedAt = at;
    }
  }
  raise(t: number, max: number, amount: number) {
    this.max = max;
    this.gain(t, amount);
  }
  lower(t: number) {
    this.max = this.spec.max;
    const over = this.value - this.max;
    if (over <= 0) return;
    this.waste(t, over);
    this.set(t, this.max);
  }
  // Death empties every gauge (as xivanalysis's CoreGauge does).
  die(t: number) {
    const { timer, tick } = this.spec;
    if (timer) {
      if (this.expiry <= t) return;
      this.expiry = t;
      const last = this.down.at(-1);
      if (last) last[0] = t;
      this.steps.push([t, 0]);
      return;
    }
    if (tick?.pauseAtCap) {
      this.resumeTick(t);
      this.nextAt = t + tick.everyMs;
    }
    if (this.value > 0) this.set(t, 0);
  }
  finish(durationMs: number): GaugeTrack {
    this.advance(durationMs);
    this.resumeTick(durationMs);
    const { key, raise, max, timer = false } = this.spec;
    const { steps, generated, spent, wasted, wastes, shortfall } = this;
    const down = this.down
      .map(([a, b]) => [a, Math.min(b, durationMs)] as const)
      .filter(([a, b]) => b > a);
    return {
      key,
      max: raise?.max ?? max,
      timer,
      steps,
      generated,
      spent,
      wasted,
      wastes,
      shortfall,
      down,
    };
  }
}

const replay = lastOf(
  (
    skills: readonly SkillRow[],
    specs: readonly GaugeSpec[],
    effects: readonly EffectUptime[],
    deaths: readonly number[],
    durationMs: number,
    extra: readonly GaugeGain[],
  ): readonly GaugeTrack[] => {
    // Inclusive end: a status the cast consumes is removed at the cast's own stamp.
    const has = (ids: readonly number[] | undefined, t: number) =>
      ids?.some((id) => within(spansOf(effects, id), t)) === true;
    const gauges = specs.map((spec) => new Gauge(spec));
    const values = () =>
      Object.fromEntries(gauges.map((g) => [g.spec.key, g.value]));
    const apply = (g: Gauge, t: number, rule: GaugeRule) => {
      if (has(rule.skipWith, t)) return;
      if (rule.onlyWith && !has(rule.onlyWith, t)) return;
      const { delta } = rule;
      if (rule.refill) g.refill(t, delta);
      else if (delta > 0)
        g.gain(t, rule.halveIf?.(values()) ? Math.floor(delta / 2) : delta);
      else if (!g.spec.timer && !has(rule.freeWith, t)) g.spend(t, rule);
    };
    // Events of one ms run in the order they are listed: gauge by gauge, its rules first.
    const events: { t: number; run: () => void }[] = [];
    const on = (t: number, run: () => void) => events.push({ t, run });
    const own = ownCasts(skills);
    for (const g of gauges) {
      const { rules, gcdWhile, statusTick } = g.spec;
      for (const rule of rules) {
        const pet = rule.on === "pet-cast" || rule.on === "pet-hit";
        const lands = rule.on === "hit" || rule.on === "pet-hit";
        const anyPet = pet && rule.ids.length === 0;
        for (const c of pet ? petCasts(skills) : own)
          if (
            (anyPet || rule.ids.includes(c.id)) &&
            (rule.on !== "combo" || c.combo) &&
            (!lands || c.hit)
          )
            on(c.at, () => apply(g, c.at, rule));
      }
      if (gcdWhile)
        for (const c of own)
          if (c.gcd && c.hit && has(gcdWhile.statuses, c.at))
            on(c.at, () => g.gain(c.at, gcdWhile.amount));
      if (statusTick)
        for (const [from, to] of spansOf(effects, statusTick.status))
          for (let k = 1; k <= statusTick.max; k++) {
            const at = from + k * statusTick.everyMs;
            if (at > to + STATUS_TICK_SLACK_MS) break;
            on(at, () => g.gain(at, statusTick.amount));
          }
    }
    for (const g of gauges) {
      const { raise } = g.spec;
      if (!raise) continue;
      for (const [from, to] of spansOf(effects, raise.status)) {
        on(from, () => g.raise(from, raise.max, raise.amount));
        // A status still up at the end of the pull did not run out there.
        if (to < durationMs) on(to, () => g.lower(to));
      }
    }
    for (const { at, key, delta } of extra)
      on(at, () => gauges.find((g) => g.spec.key === key)?.gain(at, delta));
    for (const d of deaths)
      on(d, () => {
        for (const g of gauges) g.die(d);
      });
    events.sort((a, b) => a.t - b.t);
    for (const { t, run } of events) {
      for (const g of gauges) g.advance(t);
      run();
    }
    return deepFreeze(gauges.map((g) => g.finish(durationMs)));
  },
);

// Replays one player's casts through a job's gauge specs together, so a rule can read another gauge (halveIf).
export const simulateGauges = (
  specs: readonly GaugeSpec[],
  skills: readonly SkillRow[],
  effects: readonly EffectUptime[],
  deaths: readonly number[],
  durationMs: number,
  // Gains the casts do not show, by gauge key (RPR Soul from a Death's Design target's death).
  extra: readonly GaugeGain[] = [],
) => replay(skills, specs, effects, deaths, durationMs, extra);
