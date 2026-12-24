import type { GaugeSpec } from "../gauges";
import { MIN_LEVEL } from "../level";
import { byLength, lengthOf } from "../spans";
import type { Finding, Goal } from "./finding";
import {
  activeAt,
  fromLevel,
  jobRules,
  rulesOf,
  type Span,
  sum,
  tier,
  timesOf,
} from "./kit";
import { gaugeTrack } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("SCH");
const MODULE = "Aetherflow.tsx";

// The common gauge omits Recitation; its free Indomitability/Excogitation must not spend a stack.
const RECITATION = 1896;
const STACKS: readonly GaugeSpec[] = [
  {
    key: "aetherflow",
    max: 3,
    rules: [
      { ids: [166, 3587], on: "cast", delta: 3, refill: true },
      { ids: [167, 189, 188], on: "cast", delta: -1 },
      { ids: [3583, 7434], on: "cast", delta: -1, freeWith: [RECITATION] },
    ],
  },
];
const stacks = r("aetherflow", MODULE, "estimated");
export const aetherflow = fromLevel(
  MIN_LEVEL,
  (i) => {
    const wastes = (gaugeTrack(i, "aetherflow", STACKS)?.wastes ?? []).filter(
      ([at]) => activeAt(i, at),
    );
    return {
      goals: [stacks.limit(sum(wastes, ([, n]) => n))],
      findings: wastes.map(([at, n]) =>
        stacks.finding(tier(n, 1, 3), [at, at], n, { stacks: n }),
      ),
    };
  },
  true,
);

const REFILLS = [
  { rule: r("aetherflowDrift", MODULE, "estimated"), id: 166, ms: 60000 },
  { rule: r("dissipationDrift", MODULE, "estimated"), id: 3587, ms: 180000 },
];
// A cooldown finishing while unable to act allows three GCDs after returning (xivanalysis).
const RETURN_MS = 7500;
export const aetherflowDrift = fromLevel(
  MIN_LEVEL,
  (i) => {
    const goals: Goal[] = [];
    const findings: Finding[] = [];
    for (const { rule, id, ms } of REFILLS) {
      const uses = timesOf(i, [id]);
      if (!uses.length) continue;
      const held = uses.flatMap((at, n) => {
        const ready = at + ms;
        const end = uses[n + 1] ?? i.durationMs;
        return i.active
          .map(
            ([a, b]): Span => [
              Math.max(ready, a + (a > ready ? RETURN_MS : 0)),
              Math.min(b, end),
            ],
          )
          .filter(([a, b]) => b > a);
      });
      const heldMs = lengthOf(held);
      const missed = Math.floor(heldMs / ms);
      goals.push(rule.goal(uses.length, uses.length + missed));
      const [worst] = held.sort(byLength);
      if (missed && worst)
        findings.push(
          rule.finding(
            tier(missed, 1, 2),
            worst,
            heldMs,
            { actionId: id, heldMs, missed },
            { evidence: uses },
          ),
        );
    }
    return { goals, findings };
  },
  true,
);
export const tincture = tinctureOf("SCH");

export const SCH = jobRules(
  "SCH",
  [
    [aetherflow, 70],
    [aetherflowDrift, 70],
    [tincture, 70],
  ],
  "aetherflow aetherflowDrift dissipationDrift tincture",
);
