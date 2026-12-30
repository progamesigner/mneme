import { MIN_LEVEL } from "../level";
import { lengthOf, outside, within } from "../spans";
import type { Finding } from "./finding";
import {
  activeAll,
  activeIn,
  castsOf,
  diedIn,
  fromLevel,
  type Ids,
  jobRules,
  NONE,
  rulesOf,
  sum,
  tier,
  timesOf,
} from "./kit";

const r = rulesOf("RPR");

const DEATHS_DESIGN = 2586;
const DESIGN_MS = 30000;
// Shadow and Whorl of Death put Death's Design on, so they need none.
const APPLIERS = [24378, 24379];
const design = r("deathsDesign", "DeathsDesign.tsx");
const noDesign = r("deathsDesignMissing", "DeathsDesign.tsx", "missing");
// Check enemy-hit casts, rather than union uptime across foes with different lifetimes.
export const rprDesign = fromLevel(MIN_LEVEL, (i) => {
  const events = i.row.statusEvents.filter(
    (e) => e.effectId === DEATHS_DESIGN && !e.self,
  );
  const hits = castsOf(i).filter(
    (c) =>
      !APPLIERS.includes(c.id) &&
      c.hit &&
      c.enemies.length > 0 &&
      within(i.active, c.at),
  );
  if (!hits.length) return NONE;
  if (!events.length)
    return {
      goals: [],
      findings: [
        noDesign.finding(
          "minor",
          [0, i.durationMs],
          0,
          { missing: "Death's Design 26/30" },
          { evidence: [] },
        ),
      ],
    };
  const until = new Map<string, number>();
  let next = 0;
  const bare = hits.filter((c) => {
    for (let e = events[next]; e && e.at <= c.at; e = events[++next])
      until.set(
        e.targetId,
        e.kind === "remove" ? -Infinity : e.at + (e.durationMs ?? DESIGN_MS),
      );
    return c.enemies.some((id) => c.at > (until.get(id) ?? -Infinity));
  });
  return {
    goals: [
      design.goal((100 * (hits.length - bare.length)) / hits.length, 100, {
        unit: "percent",
      }),
    ],
    findings: design.moments(
      tier(bare.length, 1, 5),
      bare.map((c) => c.at),
      { unbuffed: bare.length, total: hits.length },
    ),
  };
});

// GCDs that drop Executioner and Soul Reaver stacks.
const DROPPERS = [
  24373, 24374, 24375, 24378, 24379, 24380, 24381, 24387, 24388, 24386, 24377,
  24376, 24385,
];
// Stacks the builders give, lost to a dropper or to another builder before the consumers spend them.
const stacks = (
  module: string,
  builders: Ids,
  consumers: Ids,
  gain: number,
) => {
  const rule = r(module.toLowerCase(), `${module}.tsx`, "estimated");
  return fromLevel(MIN_LEVEL, (i) => {
    const findings: Finding[] = [];
    let count = 0;
    let from = 0;
    let used = 0;
    let built = false;
    let deaths = 0;
    for (const { id, at } of castsOf(i)) {
      for (; (i.deaths[deaths] ?? Infinity) <= at; deaths++) count = 0;
      if (consumers.includes(id)) {
        if (count === 0) continue;
        count--;
        used++;
      } else if (builders.includes(id) || DROPPERS.includes(id)) {
        if (count > 0 && activeAll(i, from, at))
          findings.push(
            rule.finding(
              tier(count, 1, 2),
              [from, at],
              count,
              { lost: count },
              { evidence: [from, at] },
            ),
          );
        count = builders.includes(id) ? gain : 0;
        if (count) {
          from = at;
          built = true;
        }
      }
    }
    // Unspent stacks at death, downtime or pull end have no proven avoidable loss.
    const target = used + sum(findings, (f) => f.impact);
    return { goals: built ? [rule.goal(used, target)] : [], findings };
  });
};
const GLUTTONY = 24393;
export const rprExecutioner = stacks(
  "Executioner",
  [GLUTTONY],
  [36970, 36971, 36972],
  2,
);
export const rprReaver = stacks(
  "Reaver",
  [24389, 24390, 24391, 24392],
  [24382, 24383, 24384],
  1,
);

const HARVEST_MOON = 24388;
// Downtime long enough to cast Soulsow for another Harvest Moon.
const SOULSOW_MS = 6000;
const moon = r("harvestMoon", "HarvestMoon.tsx", "estimated");
export const rprHarvestMoon = fromLevel(MIN_LEVEL, (i) => {
  if (i.activeMs < i.gcdMs) return NONE;
  const chances = [
    0,
    ...i.downtime
      .filter(
        ([a, b]) =>
          outside(a, b, i.dead).some((s) => lengthOf([s]) >= SOULSOW_MS) &&
          i.active.some(([x, y]) => x >= b && y - x >= i.gcdMs),
      )
      .map(([, b]) => b),
  ];
  const casts = timesOf(i, [HARVEST_MOON]);
  const expected = chances.length;
  const actual = Math.min(casts.length, expected);
  return {
    goals: [moon.goal(actual, expected)],
    findings:
      actual < expected
        ? [
            moon.finding(
              "medium",
              [chances[actual] ?? 0, i.durationMs],
              expected - actual,
              { actual, expected },
              { evidence: casts },
            ),
          ]
        : [],
  };
});

const GLUTTONY_MS = 60000;
// Gluttony can follow the two-minute burst; skip the opener and allow up to 20 s there.
const allowanceAt = (ready: number) => {
  const phase = ready % 120000;
  const inBurst = ready >= 120000 && (phase <= 20000 || phase >= 117000);
  return inBurst ? 20000 : 3000;
};
const gluttony = r("gluttonyDrift", "Drift.tsx", "estimated");
export const rprDrift = fromLevel(MIN_LEVEL, (i) => {
  const casts = timesOf(i, [GLUTTONY]);
  const pairs = casts
    .slice(1)
    .map((at, n) => ({ from: casts[n] ?? 0, at }))
    .filter(({ from, at }) => !diedIn(i, from + 1, at));
  const findings = pairs.flatMap(({ from, at }) => {
    const ready = from + GLUTTONY_MS;
    const delayMs = activeIn(i, ready, at);
    const allowanceMs = allowanceAt(ready);
    return delayMs > allowanceMs
      ? gluttony.finding(
          "minor",
          [ready, at],
          delayMs,
          { delayMs, allowanceMs },
          { evidence: [from, at] },
        )
      : [];
  });
  return {
    goals: pairs.length
      ? [gluttony.goal(pairs.length - findings.length, pairs.length)]
      : [],
    findings,
  };
});

export const RPR = jobRules(
  "RPR",
  [
    [rprDesign, 70],
    [rprDrift, 76],
    [rprExecutioner, 96],
    [rprHarvestMoon, 82],
    [rprReaver, 70],
  ],
  "deathsDesign deathsDesignMissing gluttonyDrift executioner harvestMoon reaver",
);
