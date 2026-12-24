import { lastOf } from "../memo";
import { type Cast, ownCasts } from "../own";
import type { OwnStatus, SkillRow } from "../report";
import { overlap, type Span, within } from "../spans";

// BLM fire-phase cycles after xivanalysis 7.3 BLM RotationWatchdog and Gauge (MIT); ids from its ACTIONS data.
export const F1 = 141;
export const F2 = 147;
export const F3 = 152;
export const F4 = 3577;
export const FLARE = 162;
export const DESPAIR = 16505;
export const HIGH_F2 = 25794;
export const FLARE_STAR = 36989;
export const UMBRAL_SOUL = 16506;
export const B1 = 142;
export const B2 = 25793;
export const B3 = 154;
export const B4 = 3576;
export const FREEZE = 159;
export const HIGH_B2 = 25795;
export const TRANSPOSE = 149;
export const PARADOX = 25797;
export const MANAFONT = 158;
const TRIPLECAST = 7421;
export const FIRE = [F1, F2, F3, F4, FLARE, DESPAIR, HIGH_F2, FLARE_STAR];
export const ICE = [UMBRAL_SOUL, B1, B2, B3, B4, FREEZE, HIGH_B2];
const THUNDER = [153, 7420, 36986, 36987];
// The casts that start a new cycle.
export const RESTART = [B3, TRANSPOSE, B2, HIGH_B2];
const NEEDS_FIRE = [F4, DESPAIR, FLARE_STAR];
const ELEMENTAL = [...FIRE, ...ICE, TRANSPOSE, MANAFONT];
// GCDs with a cast time in xivanalysis 7.3 data (the only ones Triplecast makes instant).
const CAST_TIME = [
  B1,
  B2,
  B3,
  B4,
  FREEZE,
  F1,
  F2,
  F3,
  F4,
  FLARE,
  FLARE_STAR,
].concat(HIGH_F2, HIGH_B2);
const FIRESTARTER = 165;
const TRIPLECAST_STATUS = 1211;
const SWIFTCAST_STATUS = 167;

const F4_MP = 800;
const F4_CAST_MS = 2000;
const MAX_MP = 10000;
const SOUL_MAX = 6;
const FLARE_SOUL = 3;
const ELEMENT_MS = 15000;
const MIN_LENGTH = 3;

type State = Readonly<{
  // Astral Fire and Umbral Ice (0 to 3), Umbral Hearts, a Paradox ready, Astral Soul.
  af: number;
  ui: number;
  hearts: number;
  paradox: number;
  soul: number;
}>;
const EMPTY: State = { af: 0, ui: 0, hearts: 0, paradox: 0, soul: 0 };

// What a spell does to the gauge when it hits. swap: it changes the element; without it the other element just ends.
// fresh: the stacks only come when the element is not up yet.
type Landing = Readonly<{
  to: "af" | "ui";
  stacks: number;
  swap?: boolean;
  fresh?: boolean;
  hearts?: number;
  soul?: number;
}>;
const toFire: Landing = { to: "af", stacks: 3, swap: true };
const toIce: Landing = { to: "ui", stacks: 3, swap: true };
const hearts: Landing = {
  to: "ui",
  stacks: 1,
  swap: true,
  fresh: true,
  hearts: 3,
};
const LANDINGS: ReadonlyMap<number, Landing> = new Map([
  [F1, { to: "af", stacks: 1 }],
  [B1, { to: "ui", stacks: 1 }],
  [F2, toFire],
  [HIGH_F2, toFire],
  [F3, toFire],
  [DESPAIR, toFire],
  [FLARE, { ...toFire, soul: FLARE_SOUL }],
  [F4, { to: "af", stacks: 1, swap: true, fresh: true, soul: 1 }],
  [B2, toIce],
  [HIGH_B2, toIce],
  [B3, toIce],
  [FREEZE, hearts],
  [B4, hearts],
]);
// Umbral Hearts spent when cast under Astral Fire (Fire III: not with Firestarter); Flare spends all.
const HEART_COST: ReadonlyMap<number, number> = new Map([
  [F1, 1],
  [F2, 1],
  [HIGH_F2, 1],
  [F3, 1],
  [F4, 1],
]);

const land = (g: State, l: Landing): State => {
  const other = l.to === "af" ? "ui" : "af";
  if (!l.swap && g[other] > 0) return { ...EMPTY, paradox: g.paradox };
  const next =
    l.fresh && g[l.to] > 0
      ? g
      : {
          ...g,
          [other]: 0,
          [l.to]: Math.min(3, g[l.to] + l.stacks),
          soul: l.to === "ui" ? 0 : g.soul,
        };
  return {
    ...next,
    hearts: l.hearts ?? next.hearts,
    soul: Math.min(SOUL_MAX, next.soul + (l.soul ?? 0)),
  };
};
const transposed = (g: State): State =>
  g.af > 0
    ? land(g, { to: "ui", stacks: 1, swap: true })
    : g.ui > 0
      ? land(g, { to: "af", stacks: 1, swap: true })
      : g;
// The gauge once a cast goes off, before it hits.
function spent(g: State, id: number, firestarter: boolean): State {
  switch (id) {
    case UMBRAL_SOUL: {
      const next = land(g, { to: "ui", stacks: 1 });
      return next.ui > 0
        ? { ...next, hearts: Math.min(3, next.hearts + 1) }
        : next;
    }
    case FLARE:
      return { ...g, hearts: 0 };
    case TRANSPOSE:
      return transposed(g);
    case PARADOX:
      return { ...g, paradox: 0 };
    case FLARE_STAR:
      return { ...g, soul: 0 };
    case MANAFONT:
      return { ...g, ui: 0, af: 3, hearts: 3, paradox: 1 };
    default: {
      const cost = id === F3 && firestarter ? 0 : (HEART_COST.get(id) ?? 0);
      return cost && g.af > 0
        ? { ...g, hearts: Math.max(0, g.hearts - cost) }
        : g;
    }
  }
}
const elementChanged = (a: State, b: State) =>
  a.af !== b.af ||
  a.ui !== b.ui ||
  a.hearts !== b.hearts ||
  a.paradox !== b.paradox;

type Moment = Readonly<{
  at: number;
  // undefined: the player died.
  cast: Cast | undefined;
  // The gauge as shown before it, and each change it made, in order.
  before: State;
  after: readonly State[];
  // Whether it gave a Paradox.
  grants: boolean;
}>;

// Replays the gauge. Steps at the same ms: Firestarter applies, then casts, then deaths, then removals (as procCheck).
export const blmReplay = lastOf(
  (
    skills: readonly SkillRow[],
    statuses: readonly OwnStatus[],
    deaths: readonly number[],
    durationMs: number,
    // Whether a window that opens on a spell needing Astral Fire starts in Astral Fire III.
    precast: boolean,
  ): Readonly<{ opening: State; moments: readonly Moment[] }> => {
    const casts = ownCasts(skills);
    // The precast Fire III lands before ACT's in-game combat line, so a window can open on a spell that needs
    // Astral Fire; xivanalysis sees that Fire III, so the cycle starts in Astral Fire III.
    const first = casts.find((c) => ELEMENTAL.includes(c.id));
    const opening =
      precast && first && NEEDS_FIRE.includes(first.id)
        ? { ...EMPTY, af: 3 }
        : EMPTY;
    type Step = Readonly<{ at: number; order: number; cast?: Cast }>;
    const steps: Step[] = [
      ...casts.map((cast) => ({ at: cast.at, order: 1, cast })),
      ...deaths
        .filter((at) => at >= 0 && at <= durationMs)
        .map((at) => ({ at, order: 2 })),
      ...statuses
        .filter((s) => s.self && s.effectId === FIRESTARTER)
        .map((s) => ({ at: s.at, order: s.kind === "add" ? 0 : 3 })),
    ].sort((a, b) => a.at - b.at || a.order - b.order);
    let gauge: State = opening;
    let shown: State = opening;
    let firestarter = false;
    const moments: Moment[] = [];
    for (const { at, order, cast } of steps) {
      if (order === 0 || order === 3) {
        firestarter = order === 0;
        continue;
      }
      const before = shown;
      const after: State[] = [];
      let grants = cast?.id === MANAFONT;
      // Gauge.addEvent: a change in elements, hearts or Paradox may grant Paradox, then reaches the watchdog.
      const show = (next: State) => {
        gauge = next;
        if (!elementChanged(shown, next)) return;
        if (
          (shown.ui === 3 && next.af > 0 && next.hearts === 3) ||
          (shown.af === 3 && next.ui > 0)
        ) {
          grants = true;
          gauge = { ...next, paradox: 1 };
        }
        shown = gauge;
        after.push(gauge);
      };
      if (cast) {
        show(spent(gauge, cast.id, firestarter));
        const landing = cast.hit ? LANDINGS.get(cast.id) : undefined;
        if (landing) show(land(gauge, landing));
      } else show(EMPTY);
      moments.push({ at, cast, before, after, grants });
    }
    return { opening, moments };
  },
);

// Highest priority wins; at or below "short" the cycle is hidden (WatchdogConstants).
export const BLM_ERRORS = {
  none: 0,
  finalOrDowntime: 1,
  short: 2,
  skipThunder: 8,
  coldF3: 9,
  missingFire4: 10,
  missedIceParadox: 15,
  missingDespair: 20,
  missingFlareStar: 30,
  lukewarmF4: 35,
  manafontBeforeDespair: 40,
  extraF1: 60,
  noFireSpells: 80,
  droppedElement: 100,
  died: 101,
} as const;
export type BlmError = keyof typeof BLM_ERRORS;

export type BlmCount = Readonly<{
  actual: number;
  expected: number | undefined;
}>;
export type BlmCycle = Readonly<{
  // From the window start; the last cycle ends at the window end.
  start: number;
  end: number;
  actions: number;
  error: BlmError;
  fire4: BlmCount;
  despair: BlmCount;
  flareStar: BlmCount;
  // Umbral Soul casts outside downtime (UptimeSoulsEvaluator).
  uptimeSouls: number;
  // Thunder casts in the fire phase of a cycle cut by downtime that missed fire spells (SkipThunderEvaluator).
  skippableThunders: number;
}>;

// The spells a cycle is asked for, in xivanalysis order, with the error for too few.
const ASKED = [
  ["fire4", F4, "missingFire4"],
  ["despair", DESPAIR, "missingDespair"],
  ["flareStar", FLARE_STAR, "missingFlareStar"],
] as const;
type Asked = (typeof ASKED)[number][0];

type CycleCast = Cast & Readonly<{ before: State }>;
class Cycle {
  end: number;
  casts: CycleCast[] = [];
  error: BlmError = "none";
  // Cut by the pull's end or a downtime, so it is not asked for everything.
  final = false;
  missed = false;
  fireStart = Number.NEGATIVE_INFINITY;
  fullAt = Number.NEGATIVE_INFINITY;
  beforeFire = EMPTY;
  fireEntry = EMPTY;
  // Expected casts worked out so far; undefined when the log cannot give a number.
  known = new Map<Asked, number | undefined>();
  constructor(
    readonly start: number,
    durationMs: number,
  ) {
    this.end = durationMs;
  }
  assign(error: BlmError) {
    if (BLM_ERRORS[this.error] < BLM_ERRORS[error]) this.error = error;
  }
  count(id: number) {
    return this.casts.filter((c) => c.id === id).length;
  }
  saw(prev: State, next: State, at: number) {
    if (prev.af === 0 && next.af > 0) {
      this.fireStart = at;
      this.beforeFire = prev;
      this.fireEntry = next;
    }
    if (prev.af < 3 && next.af === 3) this.fullAt = at;
    if ((prev.af > 0 || prev.ui > 0) && next.af === 0 && next.ui === 0)
      this.assign("droppedElement");
  }
  close(at: number, downtime: readonly Span[]) {
    this.end = at;
    if (within(downtime, at)) {
      this.final = true;
      this.assign("finalOrDowntime");
    }
    if (this.casts.length <= MIN_LENGTH) this.assign("short");
  }

  // Fire IV the MP and the Umbral Hearts at the start of the fire phase allow.
  private fire4(): number | undefined {
    const { casts } = this;
    const manafont = casts.find((c) => c.id === MANAFONT);
    const full =
      casts.some((c) => ICE.includes(c.id) && c.before.ui === 3) ||
      this.count(UMBRAL_SOUL) === 3;
    let mp = full ? MAX_MP : 0;
    if (!full && !(manafont && manafont.at <= this.fullAt)) {
      const a = casts.find((c) => c.at > this.fireStart && c.gcd);
      const b = casts.find((c) => c.at > this.fullAt && c.gcd);
      if (!a || !b) return undefined;
      mp = Math.max(a.mp ?? 0, b.mp ?? 0);
    }
    let n = 0;
    for (; n < this.fireEntry.hearts && mp > F4_MP * 2; n++) mp -= F4_MP;
    const plain = Math.floor(mp / (F4_MP * 2));
    n += plain - (this.fireEntry.paradox > 0 && plain > 0 ? 1 : 0);
    if (manafont) {
      n += SOUL_MAX;
      if (n === SOUL_MAX * 2 - 1) n++;
    }
    return n - this.count(FLARE) * FLARE_SOUL;
  }
  // One Despair per fire phase, a Manafont starting another; a Flare without Umbral Hearts took its MP.
  private despair(): number | undefined {
    const { casts } = this;
    const manafont = casts.findIndex((c) => c.id === MANAFONT);
    const lastFlare = casts.findLast((c) => c.id === FLARE);
    // xivanalysis reads the gauge before the last Flare for both, not the one before Manafont.
    const dry = lastFlare?.before.hearts === 0;
    const flaredFirst = casts.some((c, i) => c.id === FLARE && i < manafont);
    const n = (dry ? 0 : 1) + (flaredFirst && !dry ? 1 : 0);
    return n === 0 && (manafont < 0 || flaredFirst) ? undefined : n;
  }
  expected(spell: Asked, id: number, downtime: readonly Span[]) {
    if (this.final && spell !== "despair") return undefined;
    if (this.known.has(spell)) return this.known.get(spell);
    const { fireStart, end } = this;
    // The whole fire phase was downtime.
    if (
      Number.isFinite(fireStart) &&
      overlap(downtime, fireStart, Math.max(end, fireStart + 1)) ===
        end - fireStart
    )
      return 0;
    const fire4 = this.known.get("fire4");
    const n =
      spell === "fire4"
        ? this.fire4()
        : spell === "despair"
          ? this.despair()
          : fire4 === undefined
            ? undefined
            : Math.floor(fire4 / SOUL_MAX);
    const least = n === undefined ? n : Math.max(n, this.count(id));
    this.known.set(spell, least);
    return least;
  }
}

// Evaluators in xivanalysis order; each names the error of a cycle that has it.
type Evaluator = (m: Cycle) => BlmError | false;
const EVALUATORS: readonly Evaluator[] = [
  ({ beforeFire: b }) =>
    b.paradox > 0 && b.ui === 3 && b.hearts === 3 && "missedIceParadox",
  (m) => {
    const font = m.casts.find((c) => c.id === MANAFONT);
    if (!font || font === m.casts[0] || font.before.af < 3) return false;
    const before = m.casts.filter((c) => c.at < font.at);
    if (before.some((c) => c.id === DESPAIR)) return false;
    if (before.findLast((c) => c.id === FLARE)?.before.hearts === 0)
      return false;
    if ((font.mp ?? 0) < F4_MP) return false;
    const despair = m.known.get("despair");
    if (despair !== undefined) m.known.set("despair", despair + 1);
    return "manafontBeforeDespair";
  },
  (m) => m.count(F1) > 0 && "extraF1",
  (m) =>
    m.casts.some(
      (c) => c.id === F3 && c.before.ui === 3 && c.before.hearts === 3,
    ) && "coldF3",
  (m) =>
    m.casts.some(
      (c) => c.id === F4 && c.at >= m.fireStart && c.at < m.fullAt,
    ) && "lukewarmF4",
  (m) =>
    !m.final &&
    !m.casts.some((c) => FIRE.includes(c.id)) &&
    m.casts.some((c) => ICE.includes(c.id)) &&
    "noFireSpells",
];

export function blmCycles(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): readonly BlmCycle[] {
  const { opening, moments } = blmReplay(
    skills,
    statuses,
    deaths,
    durationMs,
    true,
  );
  let last = new Cycle(0, durationMs);
  const cycles = [last];
  if (opening.af > 0) last.saw(EMPTY, opening, 0);
  for (const { at, cast, before, after } of moments) {
    if (!cast) last.error = "died";
    else {
      const inIce = before.ui > 0 && (cast.id === TRANSPOSE || before.ui < 3);
      if (RESTART.includes(cast.id) && last.casts.length && !inIce) {
        last.close(at, downtime);
        last = new Cycle(at, durationMs);
        cycles.push(last);
      }
      last.casts.push({ ...cast, before });
    }
    after.forEach((next, i) => {
      last.saw(after[i - 1] ?? before, next, at);
    });
  }

  // RotationWatchdog.onComplete: the last cycle is final; a drop with a long downtime span is downtime.
  last.final = true;
  for (const m of cycles)
    if (
      m.error === "droppedElement" &&
      downtime.some(([a, b]) => b - a >= ELEMENT_MS && b > m.start && a < m.end)
    )
      m.error = "finalOrDowntime";
  last.close(durationMs, downtime);

  const evaluated = cycles.filter((m) => m.error !== "short");
  for (const m of evaluated)
    for (const [spell, id, error] of ASKED) {
      if (m.count(id) >= (m.expected(spell, id, downtime) ?? 0)) continue;
      m.missed = true;
      m.assign(error);
      if (m.error === "missingFire4" && within(downtime, m.end + F4_CAST_MS)) {
        m.final = true;
        m.error = "none";
      }
    }
  for (const evaluate of EVALUATORS)
    for (const m of evaluated) {
      const error = evaluate(m);
      if (error) m.assign(error);
    }
  return cycles.map((m) => {
    const short = m.error === "short";
    const thunders =
      !short && m.final && m.missed
        ? m.casts.filter((c) => c.at >= m.fireStart && THUNDER.includes(c.id))
            .length
        : 0;
    if (thunders > 0) m.assign("skipThunder");
    const [fire4, despair, flareStar] = ASKED.map(([spell, id]) => ({
      actual: m.count(id),
      expected: short ? undefined : m.expected(spell, id, downtime),
    })) as [BlmCount, BlmCount, BlmCount];
    return Object.freeze({
      start: m.start,
      end: m.end,
      actions: m.casts.length,
      error: m.error,
      fire4,
      despair,
      flareStar,
      uptimeSouls: short
        ? 0
        : m.casts.filter((c) => c.id === UMBRAL_SOUL && !within(downtime, c.at))
            .length,
      skippableThunders: thunders,
    });
  });
}

export type TriplecastWindow = Readonly<{
  start: number;
  end: number;
  // Casts Triplecast made instant, in order.
  actions: readonly number[];
  // InstantCastUsageEvaluator: an instant Blizzard III outside Astral Fire gains, under Astral Fire I-II is
  // neutral, at Astral Fire III (already fast) loses; undefined without one.
  blizzard3: "gain" | "neutral" | "loss" | undefined;
}>;

// xivanalysis BLM Triplecast (BuffWindow, SAME-TIMESTAMP; the status has no duration, so only its removal or the
// pull end closes it). ACT stamps these status lines at the cast's ms after the cast line, so casts go first.
export function blmTriplecast(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  durationMs: number,
): Readonly<{ windows: readonly TriplecastWindow[]; overwritten: number }> {
  const { moments } = blmReplay(skills, statuses, deaths, durationMs, true);
  const watched = [TRIPLECAST_STATUS, SWIFTCAST_STATUS, FIRESTARTER];
  const steps: {
    at: number;
    order: number;
    cast?: Cast;
    status?: OwnStatus;
  }[] = [
    ...ownCasts(skills).map((cast) => ({ at: cast.at, order: 0, cast })),
    ...statuses
      .filter((s) => s.self && watched.includes(s.effectId))
      .map((status) => ({ at: status.at, order: 1, status })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  const has = new Set<number>();
  type Open = { start: number; end: number; actions: number[]; b3?: number };
  const windows: Open[] = [];
  let open: Open | undefined;
  let overwritten = 0;
  for (const { at, cast, status } of steps) {
    if (status) {
      const up = status.kind === "add";
      if (up) has.add(status.effectId);
      else has.delete(status.effectId);
      if (status.effectId !== TRIPLECAST_STATUS) continue;
      if (up && !open) {
        open = { start: at, end: durationMs, actions: [] };
        windows.push(open);
      } else if (!up && open) {
        open.end = at;
        open = undefined;
      }
    }
    if (!cast) continue;
    if (cast.id === TRIPLECAST && has.has(TRIPLECAST_STATUS)) overwritten++;
    if (!open || !CAST_TIME.includes(cast.id) || has.has(SWIFTCAST_STATUS))
      continue;
    if (cast.id === F3 && has.has(FIRESTARTER)) continue;
    open.actions.push(cast.id);
    if (cast.id === B3) open.b3 ??= at;
  }
  const rate = (af: number) =>
    af === 3 ? "loss" : af > 0 ? "neutral" : "gain";
  return {
    windows: windows.map(({ start, end, actions, b3 }) => {
      const blizzard = moments.find((m) => m.cast?.id === B3 && m.at === b3);
      return Object.freeze({
        start,
        end,
        actions: Object.freeze(actions),
        blizzard3: blizzard && rate(blizzard.before.af),
      });
    }),
    overwritten,
  };
}
