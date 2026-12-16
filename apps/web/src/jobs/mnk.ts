import type { JobModule, JobRules, Severity, Span } from "./finding";

// Ids are xivanalysis ACTIONS and STATUSES ids (mnk/modules/constants.ts).
const RIDDLE_OF_FIRE = 1181;
const RIDDLE_OF_WIND = 2687;
const BROTHERHOOD = 1185;
const PERFECT_BALANCE = 69;
const AUTO_ATTACK = 7;
const BLITZ = [36948, 3545, 25765, 25882, 25768, 25769, 3543];
const OPO = [53, 74, 25767, 36945];
const RAPTOR = [54, 61, 16473, 36946];
const COEURL = [56, 66, 70, 36947];
const FORMS = [...OPO, ...RAPTOR, ...COEURL];

const PB_MAX_CHARGES = 2;
const PB_RECAST_MS = 40000;
const PB_STATUS_MS = 30000;
// BlitzEvaluator: leave about four GCDs at the window's end (3 form GCDs and the blitz).
const END_TOLERANCE_MS = 8000;
const MAX_EXPECTED = 2;
const MAX_POSSIBLE = 3;
const BEASTS_TO_BLITZ = 3;
// A window is judged only when this much of it was active (alive, boss targetable).
const MIN_ACTIVE_MS = 8000;

const overlap = ([a, b]: Span, spans: readonly Span[]) =>
  spans.reduce(
    (sum, [x, y]) => sum + Math.max(0, Math.min(b, y) - Math.max(a, x)),
    0,
  );
const spansOf = (input: Parameters<JobModule>[0], status: number): Span[] =>
  input.row.effects
    .filter((e) => e.effectId === status)
    .flatMap((e) => e.spans)
    .sort((x, y) => x[0] - y[0]);
const castsOf = (input: Parameters<JobModule>[0], ids: readonly number[]) =>
  input.row.skills
    .filter((s) => !s.pet && ids.includes(s.actionId))
    .flatMap((s) => s.times)
    .sort((a, b) => a - b);
const activeIn = (input: Parameters<JobModule>[0], w: Span) =>
  overlap(w, input.active);

// Perfect Balance charges over time: each change with the charges after it (delta +1 when one came back).
function chargeHistory(casts: readonly number[], endMs: number) {
  const history: { t: number; current: number; delta: number }[] = [];
  let current = PB_MAX_CHARGES;
  let next: number | undefined;
  const regen = (until: number) => {
    while (next !== undefined && next <= until) {
      current++;
      history.push({ t: next, current, delta: 1 });
      next = current < PB_MAX_CHARGES ? next + PB_RECAST_MS : undefined;
    }
  };
  for (const t of casts) {
    regen(t);
    if (current > 0) current--;
    history.push({ t, current, delta: -1 });
    if (next === undefined) next = t + PB_RECAST_MS;
  }
  regen(endMs);
  return history;
}

// Beast Chakra after Perfect Balance (PerfectBalance.tsx beastChakraGauge): form GCDs while a Perfect Balance cast
// is under 30 s old fill up to three, a blitz empties them. Returns the count at a time.
function beastsAt(input: Parameters<JobModule>[0], at: number): number {
  const events = [
    ...castsOf(input, [PERFECT_BALANCE]).map((t) => ({ t, k: "pb" })),
    ...castsOf(input, FORMS).map((t) => ({ t, k: "form" })),
    ...castsOf(input, BLITZ).map((t) => ({ t, k: "blitz" })),
  ].sort((a, b) => a.t - b.t);
  let count = 0;
  let pbAt = -Infinity;
  for (const e of events) {
    if (e.t >= at) break;
    if (e.k === "pb") {
      pbAt = e.t;
      count = 0;
    } else if (e.k === "form") {
      if (e.t - pbAt < PB_STATUS_MS && count < BEASTS_TO_BLITZ) count++;
    } else count = 0;
  }
  return count;
}

const blitzSeverity = (missed: number): Severity =>
  missed >= 6 ? "major" : missed >= 3 ? "medium" : "minor";

// RiddleOfFire.tsx + BlitzEvaluator: expected blitzes per Riddle of Fire window from the Perfect Balance charges
// (2 charges, 40 s) at its start, one that returns before the last 8 s, a Perfect Balance still active, and at most 2
// (3 when a blitz is ready on entering). Estimated: the charge and Beast Chakra counts are simulated from casts
// (a Perfect Balance used before the pull is not seen).
export const blitzUse: JobModule = (input) => {
  const history = chargeHistory(
    castsOf(input, [PERFECT_BALANCE]),
    input.durationMs,
  );
  const pbCasts = castsOf(input, [PERFECT_BALANCE]);
  const blitzes = castsOf(input, BLITZ);
  let expected = 0;
  let actual = 0;
  let judged = 0;
  const bad: { from: number; to: number; missed: number }[] = [];
  for (const [start, end] of spansOf(input, RIDDLE_OF_FIRE)) {
    if (activeIn(input, [start, end]) < MIN_ACTIVE_MS) continue;
    const before =
      [...history].reverse().find((h) => h.t < start)?.current ??
      PB_MAX_CHARGES;
    const inWindow = history.some(
      (h) => h.delta > 0 && h.t > start && h.t <= end - END_TOLERANCE_MS,
    )
      ? 1
      : 0;
    const beasts = beastsAt(input, start);
    const inBalance =
      beasts > 0 || pbCasts.some((t) => t <= start && t + PB_STATUS_MS > start);
    const pbActive = inBalance && start + END_TOLERANCE_MS < end;
    const available = before + inWindow + (pbActive ? 1 : 0);
    const want =
      beasts >= BEASTS_TO_BLITZ
        ? Math.max(Math.min(available, MAX_POSSIBLE), 1)
        : Math.min(available, MAX_EXPECTED);
    const got = blitzes.filter((t) => t >= start && t <= end).length;
    judged++;
    expected += want;
    actual += got;
    if (got < want) bad.push({ from: start, to: end, missed: want - got });
  }
  if (judged === 0) return { goals: [], findings: [] };
  const goals = [
    {
      job: "MNK",
      key: "job.MNK.blitz",
      actual,
      target: expected,
      unit: "count" as const,
      higherIsBetter: true,
      confidence: "estimated" as const,
      source: "mnk/modules/evaluators/BlitzEvaluator.tsx",
    },
  ];
  if (bad.length === 0) return { goals, findings: [] };
  const missed = bad.reduce((s, w) => s + w.missed, 0);
  return {
    goals,
    findings: [
      {
        job: "MNK",
        key: "job.MNK.blitz",
        severity: blitzSeverity(missed),
        confidence: "estimated",
        fromMs: bad[0]?.from ?? 0,
        toMs: bad.at(-1)?.to ?? 0,
        evidence: bad.map((w) => w.from),
        impact: missed,
        params: { missed, windows: bad.length },
        source: "mnk/modules/evaluators/BlitzEvaluator.tsx",
      },
    ],
  };
};

// RiddleOfWind.tsx: 15 auto attacks per Riddle of Wind (16 when the window reached it). xivanalysis only shows a
// statistic; we add a minor finding. Windows cut by the pull's end, a death or downtime are skipped.
export const riddleOfWind: JobModule = (input) => {
  const autos = castsOf(input, [AUTO_ATTACK]);
  let expected = 0;
  let actual = 0;
  const bad: Span[] = [];
  let worst: { span: Span; missed: number } | undefined;
  for (const span of spansOf(input, RIDDLE_OF_WIND)) {
    const [a, b] = span;
    if (b >= input.durationMs) continue;
    if ([...input.dead, ...input.downtime].some(([x, y]) => x <= b && y >= a))
      continue;
    const got = autos.filter((t) => t >= a && t <= b).length;
    const want = got >= 16 ? 16 : 15;
    expected += want;
    actual += got;
    if (got < want) {
      bad.push(span);
      if (!worst || want - got > worst.missed)
        worst = { span, missed: want - got };
    }
  }
  if (expected === 0) return { goals: [], findings: [] };
  const goals = [
    {
      job: "MNK",
      key: "job.MNK.riddleOfWind",
      actual,
      target: expected,
      unit: "count" as const,
      higherIsBetter: true,
      confidence: "verified" as const,
      source: "mnk/modules/RiddleOfWind.tsx",
    },
  ];
  if (!worst) return { goals, findings: [] };
  return {
    goals,
    findings: [
      {
        job: "MNK",
        key: "job.MNK.riddleOfWind",
        severity: "minor",
        confidence: "verified",
        fromMs: worst.span[0],
        toMs: worst.span[1],
        evidence: bad.map(([a]) => a),
        impact: expected - actual,
        params: { actual, expected },
        source: "mnk/modules/RiddleOfWind.tsx",
      },
    ],
  };
};

// Brotherhood.tsx getOverlapStatus: a Brotherhood window against the Riddle of Fire windows, with a 1.5 s start
// tolerance. A window with no match is out; started inside but ended after is "late"; ended inside but started before is "early".
type Overlap = "early" | "in" | "late" | "out";
const DRIFT_TOLERANCE_MS = 1500;
function overlapOf(bh: Span, rof: readonly Span[]): Overlap {
  for (const r of rof) {
    const validStart = r[0] <= bh[0] + DRIFT_TOLERANCE_MS && bh[0] <= r[1];
    const validEnd = r[0] <= bh[1] && bh[1] <= r[1];
    if (validStart && validEnd) return "in";
    if (validStart) return "late";
    if (validEnd) return "early";
  }
  return "out";
}
function brotherhoods(input: Parameters<JobModule>[0]) {
  const rof = spansOf(input, RIDDLE_OF_FIRE);
  return spansOf(input, BROTHERHOOD)
    .filter(
      (s) =>
        s[1] < input.durationMs &&
        !input.dead.some(([a, b]) => a <= s[1] && b >= s[0]),
    )
    .map((span) => ({ span, status: overlapOf(span, rof) }));
}

export const brotherhoodDrift: JobModule = (input) => {
  const drifted = brotherhoods(input).filter(
    (w) => w.status === "early" || w.status === "late",
  );
  if (drifted.length === 0) return { goals: [], findings: [] };
  return {
    goals: [],
    findings: [
      {
        job: "MNK",
        key: "job.MNK.brotherhoodDrift",
        severity: "minor",
        confidence: "verified",
        fromMs: drifted[0]?.span[0] ?? 0,
        toMs: drifted.at(-1)?.span[1] ?? 0,
        evidence: drifted.map((w) => w.span[0]),
        impact: drifted.length,
        params: { drifted: drifted.length },
        source: "mnk/modules/evaluators/BrotherhoodEvaluator.tsx",
      },
    ],
  };
};

export const brotherhoodMissed: JobModule = (input) => {
  const all = brotherhoods(input);
  if (all.length === 0) return { goals: [], findings: [] };
  const missed = all.filter((w) => w.status === "out");
  const goals = [
    {
      job: "MNK",
      key: "job.MNK.brotherhoodMissed",
      actual: all.length - missed.length,
      target: all.length,
      unit: "count" as const,
      higherIsBetter: true,
      confidence: "verified" as const,
      source: "mnk/modules/evaluators/BrotherhoodEvaluator.tsx",
    },
  ];
  if (missed.length === 0) return { goals, findings: [] };
  return {
    goals,
    findings: [
      {
        job: "MNK",
        key: "job.MNK.brotherhoodMissed",
        severity: missed.length >= 2 ? "major" : "medium",
        confidence: "verified",
        fromMs: missed[0]?.span[0] ?? 0,
        toMs: missed.at(-1)?.span[1] ?? 0,
        evidence: missed.map((w) => w.span[0]),
        impact: missed.length,
        params: { missed: missed.length },
        source: "mnk/modules/evaluators/BrotherhoodEvaluator.tsx",
      },
    ],
  };
};

export const MNK: JobRules = {
  modules: [blitzUse, riddleOfWind, brotherhoodDrift, brotherhoodMissed],
  verified: [
    "job.MNK.blitz",
    "job.MNK.riddleOfWind",
    "job.MNK.brotherhoodDrift",
    "job.MNK.brotherhoodMissed",
  ],
};
