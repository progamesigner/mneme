import type { EffectUptime, SkillRow } from "./report";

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

// Inclusive end: a status the cast consumes is removed at the cast's own stamp.
const has = (
  effects: readonly EffectUptime[],
  ids: readonly number[] | undefined,
  t: number,
) =>
  ids !== undefined &&
  effects.some(
    (e) =>
      ids.includes(e.effectId) &&
      e.spans.some(([from, to]) => from <= t && t <= to),
  );

type State = {
  spec: GaugeSpec;
  value: number;
  // The cap now (GaugeSpec.raise changes it).
  max: number;
  expiry: number;
  generated: number;
  spent: number;
  wasted: number;
  shortfall: number;
  wastes: [number, number][];
  steps: [number, number][];
  down: [number, number][];
  // Tick clock: the next gain, or null while stopped at the cap (since cappedAt).
  nextAt: number | null;
  cappedAt: number;
};

// Replays one player's casts through a job's gauge specs together, so a rule can read another gauge
// (halveIf). Deaths empty every gauge (as xivanalysis's CoreGauge does).
export function simulateGauges(
  specs: readonly GaugeSpec[],
  skills: readonly SkillRow[],
  effects: readonly EffectUptime[],
  deaths: readonly number[],
  durationMs: number,
  // Gains the casts do not show, by gauge key (RPR Soul from a Death's Design target's death).
  extra: readonly GaugeGain[] = [],
): readonly GaugeTrack[] {
  const states: State[] = specs.map((spec) => {
    const value = spec.initial ?? 0;
    const paused =
      spec.tick?.pauseAtCap === true && value + spec.tick.amount > spec.max;
    return {
      spec,
      value,
      max: spec.max,
      expiry: 0,
      generated: 0,
      spent: 0,
      wasted: 0,
      shortfall: 0,
      wastes: [],
      steps: [[0, value]],
      down: [],
      nextAt: spec.tick && !paused ? spec.tick.everyMs : null,
      cappedAt: 0,
    };
  });
  const values = () =>
    Object.fromEntries(states.map((s) => [s.spec.key, s.value]));
  const resumeTick = (s: State, t: number) => {
    const tick = s.spec.tick;
    if (!tick?.pauseAtCap || s.nextAt !== null) return;
    const lost = ((t - s.cappedAt) / tick.everyMs) * tick.amount;
    if (lost > 0) {
      s.wasted += lost;
      s.wastes.push([s.cappedAt, lost]);
    }
    s.nextAt = t + tick.everyMs;
  };
  const gain = (s: State, t: number, delta: number) => {
    if (s.spec.timer) {
      const left = Math.max(0, s.expiry - t);
      // The open down span either ran (close it here) or has not started yet (drop it).
      const open = s.down.at(-1);
      if (open && open[1] === Number.POSITIVE_INFINITY) {
        if (open[0] < t) open[1] = t;
        else s.down.pop();
      }
      const over = Math.max(0, left + delta - s.spec.max);
      if (over > 0) {
        s.wasted += over;
        s.wastes.push([t, over]);
      }
      s.generated += delta - over;
      s.expiry = t + Math.min(left + delta, s.spec.max);
      s.down.push([s.expiry, Number.POSITIVE_INFINITY]);
      s.steps.push([t, s.expiry - t]);
      return;
    }
    const over = Math.max(0, s.value + delta - s.max);
    if (over > 0) {
      s.wasted += over;
      s.wastes.push([t, over]);
    }
    s.generated += delta - over;
    s.value = Math.min(s.max, s.value + delta);
    s.steps.push([t, s.value]);
  };
  const spend = (s: State, t: number, cost: number, rule: GaugeRule) => {
    const take = rule.all ? Math.max(cost, s.value) : cost;
    if (take > s.value && !rule.ifAny) s.shortfall += take - s.value;
    const paid = Math.min(take, s.value);
    if (paid === 0) return;
    s.spent += paid;
    s.value -= paid;
    s.steps.push([t, s.value]);
    resumeTick(s, t);
  };
  const apply = (s: State, t: number, rule: GaugeRule) => {
    if (has(effects, rule.skipWith, t)) return;
    if (rule.onlyWith && !has(effects, rule.onlyWith, t)) return;
    if (rule.refill) {
      const lost = s.value;
      if (lost > 0) {
        s.wasted += lost;
        s.wastes.push([t, lost]);
      }
      s.generated += rule.delta;
      s.value = Math.min(s.spec.max, rule.delta);
      s.steps.push([t, s.value]);
      return;
    }
    if (rule.delta < 0) {
      if (!s.spec.timer && !has(effects, rule.freeWith, t))
        spend(s, t, -rule.delta, rule);
      return;
    }
    const halved = rule.halveIf?.(values()) === true;
    gain(s, t, halved ? Math.floor(rule.delta / 2) : rule.delta);
  };
  // Runs every tick clock up to t.
  const advance = (t: number) => {
    for (const s of states) {
      const tick = s.spec.tick;
      while (tick && s.nextAt !== null && s.nextAt <= t) {
        const at = s.nextAt;
        gain(s, at, tick.amount);
        if (tick.pauseAtCap && s.value + tick.amount > s.spec.max) {
          s.nextAt = null;
          s.cappedAt = at;
        } else s.nextAt = at + tick.everyMs;
      }
    }
  };
  const events: { t: number; order: number; run: () => void }[] = [];
  const push = (t: number, run: () => void) =>
    events.push({ t, order: events.length, run });
  for (const s of states) {
    for (const rule of s.spec.rules)
      for (const k of skills) {
        const petRule = rule.on === "pet-cast" || rule.on === "pet-hit";
        if (k.pet !== petRule) continue;
        if (!rule.ids.includes(k.actionId) && !(petRule && !rule.ids.length))
          continue;
        k.times.forEach((t, i) => {
          if (rule.on === "combo" && !k.combo[i]) return;
          if ((rule.on === "hit" || rule.on === "pet-hit") && !k.hit[i]) return;
          push(t, () => apply(s, t, rule));
        });
      }
    const gcd = s.spec.gcdWhile;
    if (gcd)
      for (const k of skills) {
        if (k.pet || k.kind !== "gcd") continue;
        k.times.forEach((t, i) => {
          if (k.hit[i] && has(effects, gcd.statuses, t))
            push(t, () => gain(s, t, gcd.amount));
        });
      }
    const st = s.spec.statusTick;
    if (st)
      for (const e of effects) {
        if (e.effectId !== st.status) continue;
        for (const [from, to] of e.spans)
          for (let k = 1; k <= st.max; k++) {
            const at = from + k * st.everyMs;
            if (at > to + STATUS_TICK_SLACK_MS) break;
            push(at, () => gain(s, at, st.amount));
          }
      }
  }
  for (const s of states) {
    const raise = s.spec.raise;
    if (raise === undefined) continue;
    for (const e of effects) {
      if (e.effectId !== raise.status) continue;
      for (const [from, to] of e.spans) {
        push(from, () => {
          s.max = raise.max;
          gain(s, from, raise.amount);
        });
        // A status still up at the end of the pull did not run out there.
        if (to >= durationMs) continue;
        push(to, () => {
          s.max = s.spec.max;
          const over = s.value - s.max;
          if (over <= 0) return;
          s.wasted += over;
          s.wastes.push([to, over]);
          s.value = s.max;
          s.steps.push([to, s.value]);
        });
      }
    }
  }
  for (const g of extra) {
    const s = states.find((x) => x.spec.key === g.key);
    if (s) push(g.at, () => gain(s, g.at, g.delta));
  }
  for (const d of deaths)
    push(d, () => {
      for (const s of states) {
        if (s.spec.timer) {
          if (s.expiry > d) {
            s.expiry = d;
            const last = s.down.at(-1);
            if (last) last[0] = d;
            s.steps.push([d, 0]);
          }
          continue;
        }
        if (s.spec.tick?.pauseAtCap) {
          resumeTick(s, d);
          s.nextAt = d + s.spec.tick.everyMs;
        }
        if (s.value === 0) continue;
        s.value = 0;
        s.steps.push([d, 0]);
      }
    });
  events.sort((a, b) => a.t - b.t || a.order - b.order);
  for (const e of events) {
    advance(e.t);
    e.run();
  }
  advance(durationMs);
  for (const s of states) {
    if (s.spec.tick?.pauseAtCap && s.nextAt === null) resumeTick(s, durationMs);
    for (const d of s.down) d[1] = Math.min(d[1], durationMs);
  }
  return Object.freeze(
    states.map((s) =>
      Object.freeze({
        key: s.spec.key,
        max: s.spec.raise?.max ?? s.spec.max,
        timer: s.spec.timer ?? false,
        steps: Object.freeze(s.steps.map((x) => Object.freeze(x))),
        generated: s.generated,
        spent: s.spent,
        wasted: s.wasted,
        wastes: Object.freeze(s.wastes.map((x) => Object.freeze(x))),
        shortfall: s.shortfall,
        down: Object.freeze(
          s.down.filter(([a, b]) => b > a).map((x) => Object.freeze(x)),
        ),
      }),
    ),
  );
}
