import type { JobModule, Severity } from "./finding";
import {
  activeIn,
  type Ids,
  jobRules,
  NONE,
  rulesOf,
  type Span,
  statusSpans,
  sum,
  tier,
  timesOf,
  touches,
} from "./kit";

const r = rulesOf("NIN");

const KUNAIS_BANE = 36958;
const RECAST_MS = 60000;
// A pull shorter than this (active) is too short to expect Kunai's Bane.
const MIN_ACTIVE_MS = 30000;
const bane = r("kunaisBane", "KunaisBaneUsage.tsx");
const noBane = r("kunaisBaneNone", "KunaisBaneUsage.tsx");
// The time Kunai's Bane waited past its recast (minus time the player could not act), plus the time after the last
// cast, in whole recasts. xivanalysis counts only boss downtime; we also leave out the player's death.
export const kunaisBane: JobModule = (i) => {
  if (i.activeMs < MIN_ACTIVE_MS) return NONE;
  const casts = timesOf(i, [KUNAIS_BANE]);
  const last = casts.at(-1);
  if (last === undefined)
    return {
      goals: [bane.goal(0, 1)],
      findings: [
        noBane.finding("major", [0, i.durationMs], 1, {}, { evidence: [] }),
      ],
    };
  const late = casts
    .slice(1)
    .map((at, n) => {
      const ready = (casts[n] ?? 0) + RECAST_MS;
      const lost = at > ready ? activeIn(i, ready, at) : 0;
      return { span: [ready, at] as const, lost };
    })
    .filter((w) => w.lost > 0);
  const lost = sum(late, (w) => w.lost);
  const lostCasts = Math.floor(
    (lost + activeIn(i, last, i.durationMs)) / RECAST_MS,
  );
  const goals = [bane.goal(casts.length, casts.length + lostCasts)];
  if (lostCasts < 1) return { goals, findings: [] };
  const [worst] = late.toSorted((a, b) => b.lost - a.lost);
  return {
    goals,
    findings: [
      bane.finding(
        tier(lostCasts, 1, 2),
        worst?.span ?? [last + RECAST_MS, i.durationMs],
        lostCasts,
        { lostSeconds: Math.round(lost / 1000), lostCasts },
        { evidence: late.map((w) => w.span[1]) },
      ),
    ],
  };
};

const FUMA_SHURIKEN = 2265;
const RAITON = 2267;
const HUTON = 2269;
const DOTON = 2270;
const SUITON = 2271;
const RABBIT_MEDIUM = 2272;
const GOKA_MEKKYAKU = 16491;
const HYOSHO_RANRYU = 16492;

const KASSATSU = 497;
const buff = r("kassatsu", "Kassatsu.tsx");
const waste = r("kassatsuWaste", "Kassatsu.tsx");
// Ninjutsu that waste the buff, by finding.
const KASSATSU_MISUSES: readonly (readonly [string, Severity, Ids])[] = [
  ["kassatsuHuton", "major", [HUTON]],
  ["kassatsuDamage", "major", [FUMA_SHURIKEN, RAITON, DOTON]],
  ["kassatsuSuiton", "medium", [SUITON]],
  ["kassatsuRabbit", "major", [RABBIT_MEDIUM]],
];
// Kassatsu.tsx kassatsuUses: the ninjutsu it tracks (the Ten Chi Jin variants are not).
const KASSATSU_NINJUTSU = [
  GOKA_MEKKYAKU,
  HYOSHO_RANRYU,
  ...KASSATSU_MISUSES.flatMap(([, , ids]) => ids),
];
// A Kassatsu that ended with no ninjutsu cast under it, and the casts under it that waste the buff.
// Spans cut by the pull's end or the player's death are not counted as wasted.
export const kassatsu: JobModule = (i) => {
  const under = (ids: Ids, [a, b]: Span) =>
    timesOf(i, ids).filter((at) => at >= a && at <= b);
  const spans = statusSpans(i, KASSATSU);
  const judged = spans.filter(
    ([a, b]) => b < i.durationMs && !touches(i.dead, a, b),
  );
  const wasted = judged.filter((s) => !under(KASSATSU_NINJUTSU, s).length);
  const findings = [
    ...waste.moments(
      "major",
      wasted.map(([a]) => a),
      { wasted: wasted.length },
      { toMs: wasted.at(-1)?.[1] ?? 0 },
    ),
    ...KASSATSU_MISUSES.flatMap(([key, severity, ids]) => {
      const times = spans.flatMap((s) => under(ids, s));
      return r(key, "Kassatsu.tsx").moments(severity, times, {
        count: times.length,
      });
    }),
  ];
  return {
    goals:
      judged.length || findings.length
        ? [buff.goal(judged.length - wasted.length, judged.length)]
        : [],
    findings,
  };
};

// Ninjutsu.tsx: Hyoton and Rabbit Medium casts. Doton's tick-count rules need the ground damage ticks, which the report
// does not carry: reported as missing data, no advice.
export const ninjutsu: JobModule = (i) => {
  const hyoton = timesOf(i, [2268, 18878]);
  const rabbit = timesOf(i, [RABBIT_MEDIUM]);
  const doton = timesOf(i, [DOTON, 18880]);
  const of = (name: string) => r(name, "Ninjutsu.tsx");
  return {
    goals: [],
    findings: [
      ...of("hyoton").moments(tier(hyoton.length, 2, Infinity), hyoton, {
        count: hyoton.length,
      }),
      ...of("rabbit").moments(tier(rabbit.length, 1, 3), rabbit, {
        count: rabbit.length,
      }),
      ...of("doton").moments(
        "minor",
        doton,
        { casts: doton.length, missing: "dotonTicks" },
        { confidence: "missing", impact: 0 },
      ),
    ],
  };
};

const RAIJU_READY = 2690;
// Raiju.tsx breakingGcds: Spinning Edge, Gust Slash, Aeolian Edge, Armor Crush, Death Blossom, Hakke Mujinsatsu.
const RAIJU_BREAKERS = [2240, 2242, 2255, 3563, 2254, 16488];
// Stacks of Raiju Ready still up when a non-Raiju melee GCD is used are dropped. Casts go before status lines of the
// same ms (the status change comes from the cast).
export const raiju: JobModule = (i) => {
  const statuses = i.row.statusEvents
    .filter((e) => e.self && e.effectId === RAIJU_READY)
    .map((e) => ({ at: e.at, stacks: e.kind === "add" ? e.count || 1 : 0 }));
  const casts = timesOf(i, RAIJU_BREAKERS).map((at) => ({ at, stacks: -1 }));
  let stacks = 0;
  let dropped = 0;
  const times: number[] = [];
  for (const e of [...casts, ...statuses].sort((a, b) => a.at - b.at)) {
    if (e.stacks < 0 && stacks > 0) {
      dropped += stacks;
      times.push(e.at);
    }
    stacks = Math.max(0, e.stacks);
  }
  return {
    goals: [],
    findings: r("raiju", "Raiju.tsx").moments(
      "major",
      times,
      { dropped },
      { impact: dropped },
    ),
  };
};

export const NIN = jobRules(
  "NIN",
  [[kunaisBane], [kassatsu], [ninjutsu], [raiju]],
  "doton kassatsu kassatsuRabbit kunaisBane kunaisBaneNone rabbit raiju",
);
