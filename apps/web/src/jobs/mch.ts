import { overlap } from "../spans";
import type { JobInput, JobModule } from "./finding";
import {
  castsOf,
  deadIn,
  jobRules,
  NONE,
  petTimesOf,
  type Rule,
  rulesOf,
  statusSpans,
  sum,
  tier,
  timesOf,
  together,
} from "./kit";
import { driftOf } from "./ranged";
import { tinctureOf } from "./tincture";

const r = rulesOf("MCH");

// Drift of Air Anchor (40 s) and Chain Saw (60 s, 7.3 data) (1.5 s buffer, 12.5 s after a downtime over 15 s).
const drifting =
  (id: number, cooldownMs: number): JobModule =>
  (i) =>
    driftOf(i, {
      job: "MCH",
      key: "job.MCH.drift",
      ids: [id],
      cooldownMs,
      bufferMs: 1500,
      reopenerMs: 12500,
      minDowntimeMs: 15000,
      source: "mch/modules/Drift.tsx",
    });
export const drift = together(drifting(16500, 40000), drifting(25788, 60000));

type Filled = Readonly<{ from: number; to: number; n: number; want: number }>;
// A window the rules can judge: not cut by the pull's end, no death and no downtime in it.
const judged = (i: JobInput) => (w: Filled) =>
  w.to <= i.durationMs &&
  !deadIn(i, w.from, w.to) &&
  overlap(i.downtime, w.from, w.to) === 0;
// One finding for the windows with too few hits, at the emptiest one.
const shortest = (
  rule: Rule,
  rows: readonly Filled[],
  worstKey: string,
  sure = true,
) => {
  const short = rows.filter((w) => w.n < w.want);
  const [worst] = short.toSorted((a, b) => a.n - b.n);
  if (!worst) return [];
  const missing = sum(short, (w) => w.want - w.n);
  return [
    rule.finding(
      tier(missing, 2, 3),
      [worst.from, worst.to],
      missing,
      {
        windows: rows.length,
        short: short.length,
        missing,
        [worstKey]: worst.n,
      },
      {
        evidence: short.map((w) => w.from),
        confidence: sure ? "verified" : "estimated",
      },
    ),
  ];
};

const HYPERCHARGE = { action: 17209, durationMs: 10000, gcds: 5 };
const HYPERCHARGE_GCDS = [7410, 36978, 16497];
const heat = r("hypercharge", "Hypercharge.tsx");
// Five Heat Blast, Blazing Shot or Auto Crossbow in the 10 s of Hypercharge.
export const hypercharge: JobModule = (i) => {
  const gcds = timesOf(i, HYPERCHARGE_GCDS);
  const want = HYPERCHARGE.gcds;
  const rows = timesOf(i, [HYPERCHARGE.action])
    .map((from) => {
      const to = from + HYPERCHARGE.durationMs;
      const n = gcds.filter((t) => t >= from && t <= to).length;
      return { from, to, n, want };
    })
    .filter(judged(i));
  if (!rows.length) return NONE;
  return {
    goals: [heat.goal(sum(rows, (w) => w.n) / rows.length, want)],
    findings: shortest(heat, rows, "worstGcds"),
  };
};

const REASSEMBLED = 851;
const REASSEMBLE_GOOD = [25788, 36981, 16500, 16498, 25786];
const REASSEMBLE_OTHER = [16499, 36978, 7410, 16497, 7411, 7412, 7413];
const REASSEMBLE = "Reassemble.tsx";
const reassembled = r("reassemble", REASSEMBLE);
// Reassembled goes on Chain Saw, Excavator, Air Anchor, Drill or Scattergun, and is spent.
// A use is a Reassembled span; the first listed GCD in it (or within 100 ms after it) spends it.
export const reassemble: JobModule = (i) => {
  const gcds = castsOf(i, [...REASSEMBLE_GOOD, ...REASSEMBLE_OTHER]);
  const uses = statusSpans(i, REASSEMBLED)
    // The player died with it up, or the pull ended: not a drop.
    .filter(([a, b]) => !deadIn(i, a, b + 500) && b < i.durationMs - 100)
    .map((span) => ({
      span,
      spent: gcds.find((c) => c.at >= span[0] && c.at <= span[1] + 100),
    }));
  if (!uses.length) return NONE;
  const bad = uses.flatMap(({ spent }) =>
    spent && !REASSEMBLE_GOOD.includes(spent.id) ? [spent.at] : [],
  );
  const dropped = uses.filter((u) => !u.spent).map((u) => u.span);
  return {
    goals: [
      reassembled.percent(
        uses.length - bad.length - dropped.length,
        uses.length,
      ),
    ],
    findings: [
      ...r("reassembleGcd", REASSEMBLE).moments(tier(bad.length, 2, 3), bad, {
        bad: bad.length,
        uses: uses.length,
      }),
      ...r("reassembleDropped", REASSEMBLE).moments(
        tier(dropped.length, 1, 2),
        dropped.map(([a]) => a),
        { dropped: dropped.length, uses: uses.length },
        { toMs: dropped[0]?.[1] ?? 0 },
      ),
    ],
  };
};

const WILDFIRE = { action: 2878, stacks: 861, durationMs: 10000 };
const OVERHEATED = 2688;
const STACK_LAG_MS = 1000;
// xivanalysis expects 6; of 76 real windows (all under Hypercharge) 0 reached 6, 49 reached 5, so the target is 5.
const WILDFIRE_HYPERCHARGE_TARGET = 5;
const fire = r("wildfire", "Wildfire.tsx");
// Wildfire: 10 s after each own cast. A hit is a weaponskill cast after it that landed on the Wildfire target within
// the 10 s; the 26 stack count (status 861, one more per hit) is the other witness, and the larger of the two counts
// (the log's 26 for the last hit can come after the status ended: 8 of 76 real windows). Without Hypercharge the target is
// what fits in 10 s at the player's GCD, and a finding is only an estimate. A fizzled Wildfire needs the damage row, which the report does not carry: not judged.
export const wildfire: JobModule = (i) => {
  const gcds = castsOf(i).filter((c) => c.gcd);
  const stacks = i.row.statusEvents.filter(
    (e) => e.effectId === WILDFIRE.stacks && e.kind === "add" && !e.self,
  );
  const rows = castsOf(i, [WILDFIRE.action])
    .map(({ at: from, enemies }) => {
      const to = from + WILDFIRE.durationMs;
      const onTarget = (list: readonly string[]) =>
        !enemies.length || list.some((t) => enemies.includes(t));
      const landed = gcds.filter(
        (c) => c.at > from && c.at <= to && onTarget(c.enemies),
      ).length;
      const counted = stacks
        .filter(
          (e) =>
            e.at >= from && e.at <= to + STACK_LAG_MS && onTarget([e.targetId]),
        )
        .map((e) => e.count);
      const heated = overlap(statusSpans(i, OVERHEATED), from, to) > 0;
      const want = heated
        ? WILDFIRE_HYPERCHARGE_TARGET
        : Math.floor(WILDFIRE.durationMs / i.gcdMs);
      return { from, to, n: Math.max(landed, ...counted), want, heated };
    })
    .filter(judged(i));
  if (!rows.length) return NONE;
  const goal = fire.percent(
    sum(rows, (w) => w.n),
    sum(rows, (w) => w.want),
  );
  return {
    goals: [{ ...goal, actual: Math.min(100, goal.actual) }],
    findings: shortest(
      fire,
      rows,
      "worstHits",
      rows.every((w) => w.heated || w.n >= w.want),
    ),
  };
};

const QUEEN = { action: 16501, collider: 25787, spanMs: 17412 };
const summoned = r("queen", "YassQueen.tsx");
// Automaton Queen: each summon should end with Crowned Collider. In 167 real summons the Collider came 14.6 to 16.4 s
// after it, so the window is 16.4 s + 1 s. A summon cut by the pull's end or a death is not judged. Collider counts
// until the next summon.
export const queen: JobModule = (i) => {
  const colliders = petTimesOf(i, [QUEEN.collider]);
  const rows = timesOf(i, [QUEEN.action])
    .map((from, n, all) => ({
      from,
      to: from + QUEEN.spanMs,
      ended: colliders.some((t) => t >= from && t < (all[n + 1] ?? Infinity)),
    }))
    .filter((w) => w.to <= i.durationMs && !deadIn(i, w.from, w.to));
  if (!rows.length) return NONE;
  const missed = rows.filter((w) => !w.ended);
  return {
    goals: [summoned.percent(rows.length - missed.length, rows.length)],
    findings: summoned.moments(
      tier(missed.length, 1, 3),
      missed.map((w) => w.from),
      { missed: missed.length, summons: rows.length },
      { toMs: missed[0]?.to ?? 0 },
    ),
  };
};
export const tincture = tinctureOf("MCH");

export const MCH = jobRules(
  "MCH",
  [
    [drift, 76],
    [hypercharge, 70],
    [reassemble, 82],
    [wildfire, 70],
    [queen, 86],
    [tincture, 70],
  ],
  "drift hypercharge reassemble reassembleGcd reassembleDropped wildfire queen tincture",
);
