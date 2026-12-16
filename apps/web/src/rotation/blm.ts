import type { OwnStatus, SkillRow } from "../report";

// BLM fire-phase cycles after xivanalysis 7.3 BLM RotationWatchdog and Gauge (MIT); ids from its ACTIONS data.
type Span = readonly [number, number];

const F1 = 141;
const F2 = 147;
const F3 = 152;
const F4 = 3577;
const FLARE = 162;
const DESPAIR = 16505;
const HIGH_F2 = 25794;
const FLARE_STAR = 36989;
const UMBRAL_SOUL = 16506;
const B1 = 142;
const B2 = 25793;
const B3 = 154;
const B4 = 3576;
const FREEZE = 159;
const HIGH_B2 = 25795;
const TRANSPOSE = 149;
const PARADOX = 25797;
const MANAFONT = 158;
const FIRESTARTER = 165;
const FIRE = new Set([F1, F2, F3, F4, FLARE, DESPAIR, HIGH_F2, FLARE_STAR]);
const ICE = new Set([UMBRAL_SOUL, B1, B2, B3, B4, FREEZE, HIGH_B2]);
const THUNDER = new Set([153, 7420, 36986, 36987]);
const RESTART = new Set([B3, TRANSPOSE, B2, HIGH_B2]);
const NEEDS_FIRE = new Set([F4, DESPAIR, FLARE_STAR]);
const ELEMENTAL = new Set([...FIRE, ...ICE, TRANSPOSE, MANAFONT]);
const ON_DAMAGE = new Set([...FIRE, ...ICE, PARADOX]);
ON_DAMAGE.delete(UMBRAL_SOUL);

const F4_MP = 800;
const F4_CAST_MS = 2000;
const MAX_MP = 10000;
const SOUL_MAX = 6;
const FLARE_SOUL = 3;
const ELEMENT_MS = 15000;
const MIN_LENGTH = 3;
const NO_DENOMINATOR = -2;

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

type Gauge = {
  af: number;
  ui: number;
  hearts: number;
  paradox: number;
  soul: number;
};
type State = Readonly<Gauge>;
type Cast = Readonly<{
  at: number;
  id: number;
  gcd: boolean;
  mp: number;
  before: State;
}>;
type Meta = {
  start: number;
  end: number;
  casts: Cast[];
  error: BlmError;
  final: boolean;
  missing4: boolean;
  missingD: boolean;
  missingFS: boolean;
  exp4: number;
  expD: number;
  expFS: number;
  fireStart: number;
  fullAt: number;
  beforeFire: State;
  fireEntry: State;
};

const EMPTY: State = { af: 0, ui: 0, hearts: 0, paradox: 0, soul: 0 };
const inSpans = (at: number, spans: readonly Span[]) =>
  spans.some(([a, b]) => a <= at && at <= b);
const assign = (m: Meta, e: BlmError) => {
  if (BLM_ERRORS[m.error] < BLM_ERRORS[e]) m.error = e;
};

export const blmCycles = (
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): readonly BlmCycle[] =>
  run(skills, statuses, deaths, downtime, durationMs).cycles;

// Steps at the same ms: Firestarter applies, then casts, then deaths, then removals (as procCheck).
function run(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): { cycles: readonly BlmCycle[]; casts: readonly Cast[] } {
  type Step =
    | {
        at: number;
        order: number;
        kind: "cast";
        id: number;
        gcd: boolean;
        hit: boolean;
        mp: number;
      }
    | { at: number; order: number; kind: "add" }
    | { at: number; order: number; kind: "remove" }
    | { at: number; order: number; kind: "death" };
  const steps: Step[] = [];
  for (const s of skills)
    if (!s.pet)
      s.times.forEach((at, i) => {
        steps.push({
          at,
          order: 1,
          kind: "cast",
          id: s.actionId,
          gcd: s.kind === "gcd",
          hit: s.hit[i] ?? false,
          mp: s.mp[i] ?? 0,
        });
      });
  for (const s of statuses)
    if (s.self && s.effectId === FIRESTARTER)
      steps.push(
        s.kind === "add"
          ? { at: s.at, order: 0, kind: "add" }
          : { at: s.at, order: 3, kind: "remove" },
      );
  for (const at of deaths)
    if (at >= 0 && at <= durationMs)
      steps.push({ at, order: 2, kind: "death" });
  steps.sort((a, b) => a.at - b.at || a.order - b.order);

  const g: Gauge = { ...EMPTY };
  let shown: State = EMPTY;
  let firestarter = false;
  const open = (start: number): Meta => ({
    start,
    end: durationMs,
    casts: [],
    error: "none",
    final: false,
    missing4: false,
    missingD: false,
    missingFS: false,
    exp4: -1,
    expD: -1,
    expFS: -1,
    fireStart: Number.NEGATIVE_INFINITY,
    fullAt: Number.NEGATIVE_INFINITY,
    beforeFire: EMPTY,
    fireEntry: EMPTY,
  });
  const cycles: Meta[] = [open(0)];
  const current = () => cycles[cycles.length - 1] as Meta;
  const closeAt = (m: Meta, at: number) => {
    m.end = at;
    if (inSpans(at, downtime)) {
      m.final = true;
      assign(m, "finalOrDowntime");
    }
    if (m.casts.length <= MIN_LENGTH) assign(m, "short");
  };

  const endElement = () => {
    g.af = 0;
    g.ui = 0;
    g.hearts = 0;
    g.soul = 0;
  };
  const gainAf = (n: number, drops = true) => {
    if (g.ui > 0 && drops) return endElement();
    g.ui = 0;
    g.af = Math.min(3, g.af + n);
  };
  const gainUi = (n: number, drops = true) => {
    if (g.af > 0 && drops) return endElement();
    g.af = 0;
    g.ui = Math.min(3, g.ui + n);
    g.soul = 0;
  };
  const consume = (n: number, force = false) => {
    if (g.hearts === 0 || (g.af === 0 && !force)) return;
    g.hearts = Math.max(0, g.hearts - n);
  };
  // Gauge.addEvent: a change in elements, hearts or Paradox may grant Paradox, then reaches the watchdog.
  const emit = (at: number) => {
    if (
      g.af === shown.af &&
      g.ui === shown.ui &&
      g.hearts === shown.hearts &&
      g.paradox === shown.paradox
    )
      return;
    if (
      (shown.ui === 3 && g.af > 0 && g.hearts === 3) ||
      (shown.af === 3 && g.ui > 0)
    )
      g.paradox = 1;
    const next: State = { ...g };
    const m = current();
    if (shown.af === 0 && next.af > 0) {
      m.fireStart = at;
      m.beforeFire = shown;
      m.fireEntry = next;
    }
    if (shown.af < 3 && next.af === 3) m.fullAt = at;
    if ((shown.af > 0 || shown.ui > 0) && next.af === 0 && next.ui === 0)
      assign(m, "droppedElement");
    shown = next;
  };

  // The precast Fire III lands before ACT's in-game combat line, so a window can open on a spell that needs
  // Astral Fire; xivanalysis sees that Fire III, so the cycle starts in Astral Fire III.
  const first = steps.find((s) => s.kind === "cast" && ELEMENTAL.has(s.id));
  if (first?.kind === "cast" && NEEDS_FIRE.has(first.id)) {
    g.af = 3;
    emit(0);
  }
  for (const step of steps) {
    if (step.kind === "add" || step.kind === "remove") {
      firestarter = step.kind === "add";
      continue;
    }
    if (step.kind === "death") {
      current().error = "died";
      endElement();
      g.paradox = 0;
      emit(step.at);
      continue;
    }
    const { at, id } = step;
    if (RESTART.has(id)) {
      const m = current();
      const skip =
        m.casts.length === 0 ||
        (id === TRANSPOSE && shown.ui > 0) ||
        (shown.ui > 0 && shown.ui < 3);
      if (!skip) {
        closeAt(m, at);
        cycles.push(open(at));
      }
    }
    current().casts.push({ at, id, gcd: step.gcd, mp: step.mp, before: shown });
    // Gauge.onCast
    if (id === UMBRAL_SOUL) {
      gainUi(1);
      if (g.ui > 0) g.hearts = Math.min(3, g.hearts + 1);
    } else if (id === F1 || id === F2 || id === HIGH_F2 || id === F4)
      consume(1);
    else if (id === F3) {
      if (!firestarter) consume(1);
    } else if (id === FLARE) consume(3, true);
    else if (id === TRANSPOSE) {
      if (g.af > 0) gainUi(1, false);
      else if (g.ui > 0) gainAf(1, false);
    } else if (id === PARADOX) g.paradox = 0;
    else if (id === FLARE_STAR) g.soul = 0;
    else if (id === MANAFONT) {
      gainAf(3, false);
      g.hearts = 3;
      g.paradox = 1;
    }
    emit(at);
    // Gauge.onDamage
    if (!step.hit || !ON_DAMAGE.has(id)) continue;
    if (id === B1) gainUi(1);
    else if (id === B2 || id === HIGH_B2 || id === B3) gainUi(3, false);
    else if (id === FREEZE || id === B4) {
      if (g.ui === 0) gainUi(1, false);
      g.hearts = 3;
    } else if (id === F1) gainAf(1);
    else if (id === F2 || id === HIGH_F2 || id === F3 || id === DESPAIR)
      gainAf(3, false);
    else if (id === F4) {
      if (g.af === 0) gainAf(1, false);
      g.soul = Math.min(SOUL_MAX, g.soul + 1);
    } else if (id === FLARE) {
      gainAf(3, false);
      g.soul = Math.min(SOUL_MAX, g.soul + FLARE_SOUL);
    }
    emit(at);
  }

  // RotationWatchdog.onComplete: the last cycle is final; a drop with a long downtime span is downtime.
  const last = current();
  last.final = true;
  for (const m of cycles) {
    if (m.error !== "droppedElement") continue;
    const end = m === last ? durationMs : m.end;
    if (
      downtime.some(([a, b]) => b - a >= ELEMENT_MS && b > m.start && a < end)
    )
      m.error = "finalOrDowntime";
  }
  closeAt(last, durationMs);

  const count = (m: Meta, id: number) =>
    m.casts.filter((c) => c.id === id).length;
  const overlap = (from: number, to: number) =>
    downtime.reduce(
      (t, [a, b]) => t + Math.max(0, Math.min(b, to) - Math.max(a, from)),
      0,
    );
  const adjust = (m: Meta, id: number): number => {
    if (Number.isFinite(m.fireStart)) {
      const to = Math.max(m.end, m.fireStart + 1);
      if (overlap(m.fireStart, to) === m.end - m.fireStart) return 0;
    }
    const actual = count(m, id);
    let n = 0;
    if (id === F4) {
      if (m.final) return actual;
      const full =
        m.casts.some((c) => ICE.has(c.id) && c.before.ui === 3) ||
        count(m, UMBRAL_SOUL) === 3;
      let mp = full ? MAX_MP : 0;
      if (
        !full &&
        !m.casts.some((c) => c.id === MANAFONT && c.at <= m.fullAt)
      ) {
        const a = m.casts.find((c) => c.at > m.fireStart && c.gcd);
        const b = m.casts.find((c) => c.at > m.fullAt && c.gcd);
        if (a === undefined || b === undefined) {
          m.exp4 = NO_DENOMINATOR;
          return m.exp4;
        }
        mp = Math.max(a.mp, b.mp);
      }
      for (let i = 0; i < m.fireEntry.hearts; i++)
        if (mp > F4_MP * 2) {
          n++;
          mp -= F4_MP;
        }
      let fullCasts = Math.floor(mp / (F4_MP * 2));
      if (m.fireEntry.paradox > 0 && fullCasts > 0) fullCasts--;
      n += fullCasts;
      if (m.casts.some((c) => c.id === MANAFONT)) {
        n += SOUL_MAX;
        if (n === SOUL_MAX * 2 - 1) n++;
      }
      n -= count(m, FLARE) * FLARE_SOUL;
    } else if (id === DESPAIR) {
      const manafont = m.casts.findIndex((c) => c.id === MANAFONT);
      const lastFlare = m.casts.findLastIndex((c) => c.id === FLARE);
      if (lastFlare >= 0) {
        if (m.casts[lastFlare]?.before.hearts === 0) {
          if (manafont < 0) {
            m.expD = NO_DENOMINATOR;
            return m.expD;
          }
        } else n++;
      } else n++;
      if (manafont >= 0) {
        const flareBefore = m.casts.findLastIndex(
          (c, i) => c.id === FLARE && i < manafont,
        );
        if (flareBefore >= 0) {
          // xivanalysis reads the gauge before the last Flare here, not the one before Manafont.
          if (m.casts[lastFlare]?.before.hearts === 0) {
            if (n === 0) {
              m.expD = NO_DENOMINATOR;
              return m.expD;
            }
          } else n++;
        }
      }
    } else {
      if (m.final || m.exp4 < 0) {
        m.expFS = NO_DENOMINATOR;
        return m.expFS;
      }
      n = Math.floor(m.exp4 / SOUL_MAX);
    }
    n = Math.max(n, actual);
    if (id === F4) m.exp4 = n;
    else if (id === DESPAIR) m.expD = n;
    else m.expFS = n;
    return n;
  };
  const expected = (m: Meta, id: number): number | undefined => {
    if (id === F4) {
      if (m.final || m.exp4 === NO_DENOMINATOR) return undefined;
      if (m.exp4 >= 0) return m.exp4;
    } else if (id === DESPAIR) {
      if (m.expD === NO_DENOMINATOR) return undefined;
      if (m.expD >= 0) return m.expD;
    } else {
      if (m.final || m.expFS === NO_DENOMINATOR) return undefined;
      if (m.expFS >= 0) return m.expFS;
    }
    return adjust(m, id);
  };

  // Evaluators in xivanalysis order, over cycles not marked short.
  const evaluated = cycles.filter((m) => m.error !== "short");
  for (const m of evaluated)
    for (const id of [F4, DESPAIR, FLARE_STAR]) {
      if (count(m, id) >= (expected(m, id) ?? 0)) continue;
      if (id === F4) {
        m.missing4 = true;
        assign(m, "missingFire4");
      } else if (id === DESPAIR) {
        m.missingD = true;
        assign(m, "missingDespair");
      } else {
        m.missingFS = true;
        assign(m, "missingFlareStar");
      }
      if (m.error === "missingFire4" && inSpans(m.end + F4_CAST_MS, downtime)) {
        m.final = true;
        m.error = "none";
      }
    }
  for (const m of evaluated) {
    const b = m.beforeFire;
    if (b.paradox > 0 && b.ui === 3 && b.hearts === 3)
      assign(m, "missedIceParadox");
  }
  for (const m of evaluated) {
    const i = m.casts.findIndex((c) => c.id === MANAFONT);
    const font = m.casts[i];
    if (i <= 0 || font === undefined || font.before.af < 3) continue;
    if (m.casts.some((c) => c.id === DESPAIR && c.at < font.at)) continue;
    const flare = m.casts.findLast((c) => c.id === FLARE && c.at < font.at);
    if (flare !== undefined && flare.before.hearts === 0) continue;
    if (font.mp < F4_MP) continue;
    m.expD++;
    assign(m, "manafontBeforeDespair");
  }
  for (const m of evaluated) if (count(m, F1) > 0) assign(m, "extraF1");
  for (const m of evaluated)
    if (
      m.casts.some(
        (c) => c.id === F3 && c.before.ui === 3 && c.before.hearts === 3,
      )
    )
      assign(m, "coldF3");
  for (const m of evaluated)
    if (
      m.casts.some((c) => c.id === F4 && c.at >= m.fireStart && c.at < m.fullAt)
    )
      assign(m, "lukewarmF4");
  for (const m of evaluated) {
    if (m.final) continue;
    if (m.casts.some((c) => FIRE.has(c.id))) continue;
    if (!m.casts.some((c) => ICE.has(c.id))) continue;
    assign(m, "noFireSpells");
  }
  const thunders = new Map<Meta, number>();
  for (const m of evaluated) {
    if (!m.final) continue;
    const n = m.casts.filter(
      (c) => c.at >= m.fireStart && THUNDER.has(c.id),
    ).length;
    if (n > 0 && (m.missing4 || m.missingD || m.missingFS)) {
      assign(m, "skipThunder");
      thunders.set(m, n);
    }
  }

  const out = cycles.map((m) => {
    const shownCount = (id: number): BlmCount => ({
      actual: count(m, id),
      expected: m.error === "short" ? undefined : expected(m, id),
    });
    return Object.freeze({
      start: m.start,
      end: m.end,
      actions: m.casts.length,
      error: m.error,
      fire4: shownCount(F4),
      despair: shownCount(DESPAIR),
      flareStar: shownCount(FLARE_STAR),
      uptimeSouls:
        m.error === "short"
          ? 0
          : m.casts.filter(
              (c) => c.id === UMBRAL_SOUL && !inSpans(c.at, downtime),
            ).length,
      skippableThunders: thunders.get(m) ?? 0,
    });
  });
  return { cycles: out, casts: cycles.flatMap((m) => m.casts) };
}

// GCDs with a cast time in xivanalysis 7.3 data (the only ones Triplecast makes instant).
const CAST_TIME = new Set([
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
  HIGH_F2,
  HIGH_B2,
]);
const TRIPLECAST = 7421;
const TRIPLECAST_STATUS = 1211;
const SWIFTCAST_STATUS = 167;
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
  const replay = run(skills, statuses, deaths, [], durationMs).casts;
  type Step =
    | { at: number; order: number; kind: "cast"; id: number }
    | { at: number; order: number; kind: "add" | "remove"; status: number };
  const steps: Step[] = [];
  for (const s of skills)
    if (!s.pet)
      for (const at of s.times)
        steps.push({ at, order: 0, kind: "cast", id: s.actionId });
  for (const s of statuses)
    if (
      s.self &&
      [TRIPLECAST_STATUS, SWIFTCAST_STATUS, FIRESTARTER].includes(s.effectId)
    )
      steps.push({ at: s.at, order: 1, kind: s.kind, status: s.effectId });
  steps.sort((a, b) => a.at - b.at || a.order - b.order);
  const has = new Set<number>();
  type Open = { start: number; end: number; actions: number[]; b3?: number };
  const windows: Open[] = [];
  let open: Open | undefined;
  let overwritten = 0;
  for (const step of steps) {
    if (step.kind !== "cast") {
      if (step.kind === "add") has.add(step.status);
      else has.delete(step.status);
      if (step.status !== TRIPLECAST_STATUS) continue;
      if (step.kind === "add" && open === undefined) {
        open = { start: step.at, end: durationMs, actions: [] };
        windows.push(open);
      } else if (step.kind === "remove" && open !== undefined) {
        open.end = step.at;
        open = undefined;
      }
      continue;
    }
    if (step.id === TRIPLECAST && has.has(TRIPLECAST_STATUS)) overwritten++;
    if (open === undefined || !CAST_TIME.has(step.id)) continue;
    if (step.id === F3 && has.has(FIRESTARTER)) continue;
    if (has.has(SWIFTCAST_STATUS)) continue;
    open.actions.push(step.id);
    if (step.id === B3) open.b3 ??= step.at;
  }
  return {
    windows: windows.map((w) => {
      const af = replay.find((c) => c.id === B3 && c.at === w.b3)?.before.af;
      return Object.freeze({
        start: w.start,
        end: w.end,
        actions: Object.freeze(w.actions),
        blizzard3:
          af === undefined
            ? undefined
            : af === 3
              ? "loss"
              : af > 0
                ? "neutral"
                : "gain",
      });
    }),
    overwritten,
  };
}
