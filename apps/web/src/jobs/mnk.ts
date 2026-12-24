import type { JobInput, JobModule } from "./finding";
import {
  activeIn,
  jobRules,
  NONE,
  ownStatusSpans,
  rulesOf,
  type Span,
  statusSpans,
  sum,
  tier,
  timesOf,
  touches,
} from "./kit";

const r = rulesOf("MNK");
const RIDDLE_OF_FIRE = 1181;
const RIDDLE_OF_WIND = 2687;
const BROTHERHOOD = 1185;
const AUTO_ATTACK = 7;
export const BLITZES = [36948, 3545, 25765, 25882, 25768, 25769, 3543];
// The GCDs of each form: Opo-opo, Raptor, Coeurl.
export const OPO = [53, 74, 25767, 36945];
export const FORM_GCDS = [
  ...OPO,
  ...[54, 61, 16473, 36946],
  ...[56, 66, 70, 36947],
];
const BALANCE = {
  action: 69,
  charges: 2,
  recastMs: 40000,
  durationMs: 30000,
  beasts: 3,
};

// BlitzEvaluator: leave about four GCDs at the window's end (3 form GCDs and the blitz).
const END_TOLERANCE_MS = 8000;
const MAX_EXPECTED = 2;
const MAX_POSSIBLE = 3;
// A window is judged only when this much of it was active (alive, boss targetable).
const MIN_ACTIVE_MS = 8000;

// Perfect Balance charges over time: each change with the charges after it.
function chargeHistory(casts: readonly number[], endMs: number) {
  const history: { at: number; charges: number; back: boolean }[] = [];
  let charges = BALANCE.charges;
  let next = Infinity;
  const regain = (until: number) => {
    while (next <= until) {
      history.push({ at: next, charges: ++charges, back: true });
      next = charges < BALANCE.charges ? next + BALANCE.recastMs : Infinity;
    }
  };
  for (const at of casts) {
    regain(at);
    charges = Math.max(0, charges - 1);
    history.push({ at, charges, back: false });
    if (next === Infinity) next = at + BALANCE.recastMs;
  }
  regain(endMs);
  return history;
}

// Beast Chakra after Perfect Balance (PerfectBalance.tsx beastChakraGauge): form GCDs while the Perfect Balance is
// under 30 s old fill up to three, a blitz empties them.
function beastsAt(i: JobInput, at: number, balances: readonly number[]) {
  const before = (times: readonly number[]) => times.filter((t) => t < at);
  const from = Math.max(-Infinity, ...before(balances));
  const spent = Math.max(-Infinity, ...before(timesOf(i, BLITZES)));
  const forms = before(timesOf(i, FORM_GCDS)).filter(
    (t) => t >= from && t < from + BALANCE.durationMs && t > spent,
  );
  return Math.min(BALANCE.beasts, forms.length);
}

const blitz = r("blitz", "evaluators/BlitzEvaluator.tsx", "estimated");
// RiddleOfFire.tsx + BlitzEvaluator: expected blitzes per Riddle of Fire window from the Perfect Balance charges
// (2 charges, 40 s) at its start, one that returns before the last 8 s, a Perfect Balance still active, and at most 2
// (3 when a blitz is ready on entering). Estimated: the charge and Beast Chakra counts are simulated from casts
// (a Perfect Balance used before the pull is not seen).
export const blitzUse: JobModule = (i) => {
  const balances = timesOf(i, [BALANCE.action]);
  const history = chargeHistory(balances, i.durationMs);
  const rows = statusSpans(i, RIDDLE_OF_FIRE)
    .filter(([from, to]) => activeIn(i, from, to) >= MIN_ACTIVE_MS)
    .map(([from, to]) => {
      const last = to - END_TOLERANCE_MS;
      const beasts = beastsAt(i, from, balances);
      const inBalance =
        beasts > 0 ||
        balances.some((t) => t <= from && t + BALANCE.durationMs > from);
      const available =
        (history.findLast((h) => h.at < from)?.charges ?? BALANCE.charges) +
        Number(history.some((h) => h.back && h.at > from && h.at <= last)) +
        Number(inBalance && from < last);
      const expected =
        beasts >= BALANCE.beasts
          ? Math.max(Math.min(available, MAX_POSSIBLE), 1)
          : Math.min(available, MAX_EXPECTED);
      const actual = timesOf(i, BLITZES).filter(
        (t) => t >= from && t <= to,
      ).length;
      return { from, to, expected, actual };
    });
  if (!rows.length) return NONE;
  const bad = rows.filter((w) => w.actual < w.expected);
  const missed = sum(bad, (w) => w.expected - w.actual);
  return {
    goals: [
      blitz.goal(
        sum(rows, (w) => w.actual),
        sum(rows, (w) => w.expected),
      ),
    ],
    findings: blitz.moments(
      tier(missed, 3, 6),
      bad.map((w) => w.from),
      { missed, windows: bad.length },
      { toMs: bad.at(-1)?.to ?? 0, impact: missed },
    ),
  };
};

const wind = r("riddleOfWind", "RiddleOfWind.tsx");
// 15 auto attacks per Riddle of Wind (16 when the window reached it). xivanalysis only shows a statistic; we add a minor
// finding. Windows cut by the pull's end, a death or downtime are skipped.
export const riddleOfWind: JobModule = (i) => {
  const autos = timesOf(i, [AUTO_ATTACK]);
  const rows = statusSpans(i, RIDDLE_OF_WIND)
    .filter(
      ([a, b]) =>
        b < i.durationMs && !touches([...i.dead, ...i.downtime], a, b),
    )
    .map((span) => {
      const got = autos.filter((t) => t >= span[0] && t <= span[1]).length;
      return { span, got, want: got >= 16 ? 16 : 15 };
    });
  if (!rows.length) return NONE;
  const actual = sum(rows, (w) => w.got);
  const expected = sum(rows, (w) => w.want);
  const bad = rows.filter((w) => w.got < w.want);
  const [worst] = bad.toSorted((a, b) => a.got - b.got);
  return {
    goals: [wind.goal(actual, expected)],
    findings: worst
      ? [
          wind.finding(
            "minor",
            worst.span,
            expected - actual,
            { actual, expected },
            { evidence: bad.map((w) => w.span[0]) },
          ),
        ]
      : [],
  };
};

// Brotherhood.tsx getOverlapStatus: a Brotherhood window against the Riddle of Fire windows, with a 1.5 s start
// tolerance: inside one, partly (started inside but ended after, or the other way round), or with no match.
const DRIFT_TOLERANCE_MS = 1500;
function brotherhoods(i: JobInput) {
  const fires = statusSpans(i, RIDDLE_OF_FIRE);
  const place = ([from, to]: Span) => {
    for (const [a, b] of fires) {
      const starts = a <= from + DRIFT_TOLERANCE_MS && from <= b;
      const ends = a <= to && to <= b;
      if (starts || ends) return starts && ends ? "in" : "partly";
    }
    return "out";
  };
  return ownStatusSpans(i, BROTHERHOOD)
    .filter(([a, b]) => b < i.durationMs && !touches(i.dead, a, b))
    .map((span) => ({ span, place: place(span) }));
}
const BROTHERHOOD_MODULE = "evaluators/BrotherhoodEvaluator.tsx";
const drift = r("brotherhoodDrift", BROTHERHOOD_MODULE);
export const brotherhoodDrift: JobModule = (i) => {
  const spans = brotherhoods(i).filter((w) => w.place === "partly");
  return {
    goals: [],
    findings: drift.moments(
      "minor",
      spans.map((w) => w.span[0]),
      { drifted: spans.length },
      { toMs: spans.at(-1)?.span[1] ?? 0 },
    ),
  };
};
const unmatched = r("brotherhoodMissed", BROTHERHOOD_MODULE);
export const brotherhoodMissed: JobModule = (i) => {
  const all = brotherhoods(i);
  if (!all.length) return NONE;
  const missed = all.filter((w) => w.place === "out");
  return {
    goals: [unmatched.goal(all.length - missed.length, all.length)],
    findings: unmatched.moments(
      tier(missed.length, 1, 2),
      missed.map((w) => w.span[0]),
      { missed: missed.length },
      { toMs: missed.at(-1)?.span[1] ?? 0 },
    ),
  };
};

export const MNK = jobRules(
  "MNK",
  [[blitzUse], [riddleOfWind], [brotherhoodDrift], [brotherhoodMissed]],
  "blitz riddleOfWind brotherhoodDrift brotherhoodMissed",
);
