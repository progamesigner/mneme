import type {
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobResult,
  JobRules,
} from "./finding";
import { castTimes, driftOf, overlapMs, petCastTimes, tier } from "./ranged";
import { tinctureGoal } from "./tincture";

const NONE: JobResult = { goals: [], findings: [] };
const goal = (
  key: string,
  actual: number,
  target: number,
  source: string,
  unit: Goal["unit"] = "percent",
): Goal => ({
  job: "MCH",
  key: `job.MCH.${key}`,
  actual,
  target,
  unit,
  higherIsBetter: true,
  confidence: "verified",
  source,
});
const finding = (
  key: string,
  f: Pick<
    Finding,
    "severity" | "fromMs" | "toMs" | "evidence" | "impact" | "params"
  > &
    Partial<Pick<Finding, "confidence">>,
  source: string,
): Finding => ({
  job: "MCH",
  key: `job.MCH.${key}`,
  confidence: "verified",
  source,
  ...f,
});

// Drift of Air Anchor (40 s) and Chain Saw (60 s, 7.3 data) (mch/modules/Drift.tsx: 1.5 s buffer, 12.5 s after a
// downtime over 15 s); driftOf takes one cooldown, so each action has its own call.
const driftAirAnchor: JobModule = (input) =>
  driftOf(input, {
    job: "MCH",
    key: "job.MCH.drift",
    ids: [16500],
    cooldownMs: 40000,
    bufferMs: 1500,
    reopenerMs: 12500,
    minDowntimeMs: 15000,
    source: "mch/modules/Drift.tsx",
  });
const driftChainSaw: JobModule = (input) =>
  driftOf(input, {
    job: "MCH",
    key: "job.MCH.drift",
    ids: [25788],
    cooldownMs: 60000,
    bufferMs: 1500,
    reopenerMs: 12500,
    minDowntimeMs: 15000,
    source: "mch/modules/Drift.tsx",
  });

export const drift: JobModule = (input) => ({
  goals: [],
  findings: [driftAirAnchor(input), driftChainSaw(input)].flatMap(
    (r) => r.findings,
  ),
});

type Win = { from: number; to: number };
// A window the rules can judge: not cut by the pull's end, no death and no downtime in it.
const judged = (input: JobInput, w: Win, nominalEnd = w.to) =>
  nominalEnd <= input.durationMs &&
  overlapMs(w.from, w.to, input.dead) === 0 &&
  overlapMs(w.from, w.to, input.downtime) === 0;

const HYPERCHARGE_GCDS = [7410, 36978, 16497];
// mch/modules/Hypercharge.tsx: five Heat Blast, Blazing Shot or Auto Crossbow in the 10 s of Hypercharge.
export const hypercharge: JobModule = (input) => {
  const casts = castTimes(input, HYPERCHARGE_GCDS);
  const rows = castTimes(input, [17209])
    .map((from) => ({
      from,
      to: from + 10000,
      gcds: casts.filter((t) => t >= from && t <= from + 10000).length,
    }))
    .filter((w) => judged(input, w));
  if (rows.length === 0) return NONE;
  const source = "mch/modules/Hypercharge.tsx";
  const short = rows.filter((w) => w.gcds < 5);
  const missing = short.reduce((s, w) => s + 5 - w.gcds, 0);
  const worst = short.reduce<(typeof short)[number] | undefined>(
    (a, w) => (a === undefined || w.gcds < a.gcds ? w : a),
    undefined,
  );
  return {
    goals: [
      goal(
        "hypercharge",
        rows.reduce((s, w) => s + w.gcds, 0) / rows.length,
        5,
        source,
        "count",
      ),
    ],
    findings:
      worst === undefined
        ? []
        : [
            finding(
              "hypercharge",
              {
                severity: tier(missing, 2, 3),
                fromMs: worst.from,
                toMs: worst.to,
                evidence: short.map((w) => w.from),
                impact: missing,
                params: {
                  windows: rows.length,
                  short: short.length,
                  missing,
                  worstGcds: worst.gcds,
                },
              },
              source,
            ),
          ],
  };
};

const REASSEMBLE_GOOD = [25788, 36981, 16500, 16498, 25786];
const REASSEMBLE_OTHER = [16499, 36978, 7410, 16497, 7411, 7412, 7413];
// mch/modules/Reassemble.tsx: Reassembled goes on Chain Saw, Excavator, Air Anchor, Drill or Scattergun, and is spent.
// A use is a Reassembled span; the first listed GCD in it (or within 100 ms after it) spends it.
export const reassemble: JobModule = (input) => {
  const source = "mch/modules/Reassemble.tsx";
  const gcds = [
    ...REASSEMBLE_GOOD.map((id) => ({ id, times: castTimes(input, [id]) })),
    ...REASSEMBLE_OTHER.map((id) => ({ id, times: castTimes(input, [id]) })),
  ]
    .flatMap((g) => g.times.map((at) => ({ id: g.id, at })))
    .sort((a, b) => a.at - b.at);
  const spans = input.row.effects.find((e) => e.effectId === 851)?.spans ?? [];
  const uses: {
    from: number;
    to: number;
    at: number | undefined;
    bad: boolean;
  }[] = [];
  for (const [a, b] of spans) {
    // The player died with it up, or the pull ended: not a drop.
    if (overlapMs(a, b + 500, input.dead) > 0 || b >= input.durationMs - 100)
      continue;
    const spent = gcds.find((g) => g.at >= a && g.at <= b + 100);
    uses.push({
      from: a,
      to: b,
      at: spent?.at,
      bad: spent !== undefined && !REASSEMBLE_GOOD.includes(spent.id),
    });
  }
  if (uses.length === 0) return NONE;
  const bad = uses.filter((u) => u.bad);
  const dropped = uses.filter((u) => u.at === undefined);
  const findings: Finding[] = [];
  if (bad.length > 0)
    findings.push(
      finding(
        "reassembleGcd",
        {
          severity: tier(bad.length, 2, 3),
          fromMs: bad[0]?.at ?? 0,
          toMs: bad.at(-1)?.at ?? 0,
          evidence: bad.map((u) => u.at ?? 0),
          impact: bad.length,
          params: { bad: bad.length, uses: uses.length },
        },
        source,
      ),
    );
  if (dropped.length > 0)
    findings.push(
      finding(
        "reassembleDropped",
        {
          severity: dropped.length >= 2 ? "major" : "medium",
          fromMs: dropped[0]?.from ?? 0,
          toMs: dropped[0]?.to ?? 0,
          evidence: dropped.map((u) => u.from),
          impact: dropped.length,
          params: { dropped: dropped.length, uses: uses.length },
        },
        source,
      ),
    );
  return {
    goals: [
      goal(
        "reassemble",
        ((uses.length - bad.length - dropped.length) / uses.length) * 100,
        100,
        source,
      ),
    ],
    findings,
  };
};

// Wildfire: 10 s after each own cast. A hit is a weaponskill cast after it that landed on the Wildfire target within
// the 10 s; the 26 stack count (status 861, one more per hit) is the other witness, and the larger of the two counts
// (the log's 26 for the last hit can come after the status ended: 8 of 76 real windows). Without Hypercharge the target is
// what fits in 10 s at the player's GCD, and a finding is only an estimate. A fizzled Wildfire needs the damage row, which the report does not carry: not judged.
const WILDFIRE_MS = 10000;
const WILDFIRE_STACK_LAG_MS = 1000;
// xivanalysis expects 6; of 76 real windows (all under Hypercharge) 0 reached 6, 49 reached 5, so the target is 5.
const WILDFIRE_HYPERCHARGE_TARGET = 5;
export const wildfire: JobModule = (input) => {
  const source = "mch/modules/Wildfire.tsx";
  const gcds = input.row.skills.filter((s) => !s.pet && s.kind === "gcd");
  const stacks = input.row.statusEvents.filter(
    (e) => e.effectId === 861 && e.kind === "add" && !e.self,
  );
  const overheated =
    input.row.effects.find((e) => e.effectId === 2688)?.spans ?? [];
  const rows = input.row.skills
    .filter((s) => !s.pet && s.actionId === 2878)
    .flatMap((s) =>
      s.times.map((from, i) => ({ from, targets: s.enemies[i] ?? [] })),
    )
    .sort((a, b) => a.from - b.from)
    .map(({ from, targets }) => {
      const to = from + WILDFIRE_MS;
      const onTarget = (list: readonly string[]) =>
        targets.length === 0 || list.some((t) => targets.includes(t));
      const landed = gcds.reduce(
        (n, s) =>
          n +
          s.times.filter(
            (at, i) => at > from && at <= to && onTarget(s.enemies[i] ?? []),
          ).length,
        0,
      );
      const counted = stacks
        .filter(
          (e) =>
            e.at >= from &&
            e.at <= to + WILDFIRE_STACK_LAG_MS &&
            onTarget([e.targetId]),
        )
        .reduce((m, e) => Math.max(m, e.count), 0);
      const underHypercharge = overlapMs(from, to, overheated) > 0;
      return {
        from,
        to,
        hits: Math.max(landed, counted),
        underHypercharge,
        expected: underHypercharge
          ? WILDFIRE_HYPERCHARGE_TARGET
          : Math.floor(WILDFIRE_MS / input.gcdMs),
      };
    })
    .filter((w) => judged(input, w));
  if (rows.length === 0) return NONE;
  const short = rows.filter((w) => w.hits < w.expected);
  const missing = short.reduce((s, w) => s + w.expected - w.hits, 0);
  const worst = short.reduce<(typeof short)[number] | undefined>(
    (a, w) => (a === undefined || w.hits < a.hits ? w : a),
    undefined,
  );
  const hitsTotal = rows.reduce((s, w) => s + w.hits, 0);
  const expectedTotal = rows.reduce((s, w) => s + w.expected, 0);
  return {
    goals: [
      goal(
        "wildfire",
        Math.min(100, (hitsTotal / expectedTotal) * 100),
        100,
        source,
      ),
    ],
    findings:
      worst === undefined
        ? []
        : [
            finding(
              "wildfire",
              {
                severity: tier(missing, 2, 3),
                confidence: short.every((w) => w.underHypercharge)
                  ? "verified"
                  : "estimated",
                fromMs: worst.from,
                toMs: worst.to,
                evidence: short.map((w) => w.from),
                impact: missing,
                params: {
                  windows: rows.length,
                  short: short.length,
                  missing,
                  worstHits: worst.hits,
                },
              },
              source,
            ),
          ],
  };
};

// Automaton Queen (mch/modules/YassQueen.tsx): each summon should end with Crowned Collider. In 167 real summons the
// Collider came 14.6 to 16.4 s after it, so the window is 16.4 s + 1 s. A summon cut by the pull's end or a death is
// not judged. Collider counts until the next summon.
const QUEEN_SPAN = 17412;
export const queen: JobModule = (input) => {
  const source = "mch/modules/YassQueen.tsx";
  const summons = castTimes(input, [16501]);
  const colliders = petCastTimes(input, [25787]);
  const rows = summons
    .map((from, i) => {
      const next = summons[i + 1] ?? Number.POSITIVE_INFINITY;
      return {
        from,
        to: from + QUEEN_SPAN,
        ended: colliders.some((t) => t >= from && t < next),
      };
    })
    .filter(
      (w) =>
        w.to <= input.durationMs && overlapMs(w.from, w.to, input.dead) === 0,
    );
  if (rows.length === 0) return NONE;
  const missed = rows.filter((w) => !w.ended);
  return {
    goals: [
      goal(
        "queen",
        ((rows.length - missed.length) / rows.length) * 100,
        100,
        source,
      ),
    ],
    findings:
      missed.length === 0
        ? []
        : [
            finding(
              "queen",
              {
                severity: missed.length >= 3 ? "major" : "medium",
                fromMs: missed[0]?.from ?? 0,
                toMs: missed[0]?.to ?? 0,
                evidence: missed.map((w) => w.from),
                impact: missed.length,
                params: { missed: missed.length, summons: rows.length },
              },
              source,
            ),
          ],
  };
};

export const tincture: JobModule = (input) => tinctureGoal(input, "MCH");

export const MCH: JobRules = {
  modules: [drift, hypercharge, reassemble, wildfire, queen, tincture],
  verified: [
    "job.MCH.drift",
    "job.MCH.hypercharge",
    "job.MCH.reassemble",
    "job.MCH.reassembleGcd",
    "job.MCH.reassembleDropped",
    "job.MCH.wildfire",
    "job.MCH.queen",
    "job.MCH.tincture",
  ],
  synced: [
    [drift, 76],
    [hypercharge, 70],
    [reassemble, 82],
    [wildfire, 70],
    [queen, 86],
    [tincture, 70],
  ],
};
