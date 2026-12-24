import { MIN_LEVEL } from "../level";
import { byLength, lengthOf } from "../spans";
import type { Finding, JobInput, JobModule } from "./finding";
import {
  activeAt,
  activeIn,
  castIn,
  castsOf,
  diedIn,
  fromLevel,
  has,
  type Ids,
  jobRules,
  petTimesOf,
  rulesOf,
  type Span,
  statusSpans,
  tier,
  timesOf,
} from "./kit";

const r = rulesOf("AST");

type Support = Readonly<{
  status: number;
  action: number;
  recastMs: number;
  // Heals this support does not help.
  not?: Ids;
}>;
// Healing intent is absent; available support does not prove the heal was unnecessary.
const unsupported = (
  name: string,
  module: string,
  heals: Ids,
  mediumAt: number,
  supports: readonly Support[],
): JobModule => {
  const rule = r(name, module, "estimated");
  return fromLevel(
    MIN_LEVEL,
    (i) => {
      const bad = castsOf(i, heals)
        .filter(
          ({ id, at }) =>
            activeAt(i, at) &&
            !supports.some(
              (s) =>
                !s.not?.includes(id) &&
                (has(i, s.status, at) ||
                  castsOf(i, [s.action]).some(
                    (c) => c.at <= at && at < c.at + s.recastMs,
                  )),
            ),
        )
        .map((c) => c.at);
      return {
        goals: [rule.limit(bad.length)],
        findings: rule.moments(tier(bad.length, mediumAt, Infinity), bad, {
          count: bad.length,
        }),
      };
    },
    true,
  );
};
export const helios = unsupported(
  "helios",
  "Helios.tsx",
  [3600, 3601, 37030],
  5,
  [
    { status: 1890, action: 16557, recastMs: 60000 }, // Horoscope
    { status: 1892, action: 16559, recastMs: 120000, not: [3600] }, // Neutral Sect
  ],
);
export const synastry = unsupported(
  "synastry",
  "Synastry.tsx",
  [3594, 3610],
  10,
  [{ status: 845, action: 3612, recastMs: 120000 }],
);

// Cooldowns run in wall time; only held time while the player could act creates an opportunity.
function opportunities(i: JobInput, id: number, recastMs: number, opener = 0) {
  const uses = timesOf(i, [id]).filter((at) => 0 <= at && at < i.durationMs);
  let ready = 0;
  const held = [...uses, i.durationMs].flatMap((at) => {
    const from = ready === 0 && at <= opener ? at : ready;
    ready = at + recastMs;
    return i.active
      .map(([a, b]): Span => [Math.max(a, from), Math.min(b, at)])
      .filter(([a, b]) => a < b);
  });
  return { uses, heldMs: lengthOf(held), worst: held.sort(byLength)[0] };
}

const early = r("earlyStar", "EarthlyStar.tsx");
const stars = r("starUses", "EarthlyStar.tsx", "estimated");
export const earthlyStar = fromLevel(
  MIN_LEVEL,
  (i) => {
    const { uses, heldMs, worst } = opportunities(i, 7439, 60000, 7500);
    // The star explodes as a pet's action, when detonated early (Stellar Burst).
    const bad = [...timesOf(i, [7440]), ...petTimesOf(i, [7440])]
      .sort((a, b) => a - b)
      .filter((at) => activeAt(i, at));
    const missed = Math.floor(heldMs / 60000);
    return {
      goals: [
        early.limit(bad.length, 0, { confidence: "estimated" }),
        stars.goal(uses.length, uses.length + missed),
      ],
      findings: [
        ...early.moments(tier(bad.length, 1, 2), bad, { count: bad.length }),
        ...(missed && worst
          ? [
              stars.finding(
                tier(missed, 1, 2),
                worst,
                missed,
                { missed, heldMs },
                { evidence: uses },
              ),
            ]
          : []),
      ],
    };
  },
  true,
);

const macro = r("macrocosmos", "Macrocosmos.tsx", "estimated");
export const macrocosmos = fromLevel(
  MIN_LEVEL,
  (i) => {
    const { uses, heldMs, worst } = opportunities(i, 25874, 180000);
    // A final fragment shorter than a GCD cannot establish another opportunity.
    const missed = Math.floor((heldMs + 180000 - i.gcdMs) / 180000);
    const possible = uses.length + missed;
    const lost = possible ? missed / possible : 0;
    return {
      goals: [macro.goal(uses.length, possible)],
      findings:
        lost >= 0.5 && worst
          ? [
              macro.finding(
                tier(lost, 0.75, 0.9),
                worst,
                missed,
                { uses: uses.length, possible },
                { evidence: uses },
              ),
            ]
          : [],
    };
  },
  true,
);

// The defensive cards each draw gives (Astral, Umbral); Sun Sign lasts 30 s under its own status.
const CARDS = new Map([
  [37017, [37024, 37025]],
  [37018, [37027, 37028, 7445]],
]);
const SUN_SIGN = { action: 37031, status: 3895, durationMs: 30000 };
const dropped = r("droppedDefensive", "DroppedDefensives.tsx");
export const droppedDefensives = fromLevel(
  MIN_LEVEL,
  (i) => {
    const findings: Finding[] = [];
    const drop = (actionId: number, from: number, to: number) => {
      if (
        to < i.durationMs &&
        activeIn(i, from, to) >= i.gcdMs &&
        activeAt(i, to) &&
        !diedIn(i, from, to + 2500)
      )
        findings.push(
          dropped.finding(
            "minor",
            [from, to],
            1,
            { actionId },
            { evidence: [from, to] },
          ),
        );
    };
    const open = new Map<number, number>();
    // Unlike xivanalysis, do not invent prepull Arrow/Spire cards or advise on unfinished windows.
    for (const { id, at } of castsOf(i)) {
      const cards = CARDS.get(id);
      if (!cards) {
        open.delete(id);
        continue;
      }
      for (const [card, from] of open) drop(card, from, at);
      open.clear();
      for (const card of cards) open.set(card, at);
    }
    for (const [a, b] of statusSpans(i, SUN_SIGN.status))
      if (b - a >= SUN_SIGN.durationMs && !castIn(i, [SUN_SIGN.action], a, b))
        drop(SUN_SIGN.action, a, b);
    return {
      goals: [dropped.limit(findings.length, 0, { confidence: "estimated" })],
      findings,
    };
  },
  true,
);

export const AST = jobRules("AST", [
  [earthlyStar, 70],
  [helios],
  [synastry],
  [macrocosmos, 90],
  [droppedDefensives, 70],
]);
