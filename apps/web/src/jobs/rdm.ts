import type { Finding, JobInput, JobModule } from "./finding";
import {
  activeAll,
  activeAt,
  type Cast,
  castsOf,
  diedIn,
  has,
  type Ids,
  jobRules,
  rulesOf,
  statusSpans,
  tier,
} from "./kit";
import { gaugeTrack } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("RDM");

const DUALCAST = 1249;
// Spells with a short cast time, which Dualcast is wasted on, and those it is for.
const SHORT = [7503, 7524, 37004, 16524, 16525, 7510, 7511, 7514];
const LONG = [7505, 7507, 25855, 25856, 7509, 16526, 7523];
const wastedRule = r("dualcastWasted", "Dualcast.tsx");
const expiredRule = r("dualcastExpired", "Dualcast.tsx");
export const dualcast: JobModule = (i) => {
  const spells = castsOf(i, [...SHORT, ...LONG]);
  const wasted: number[] = [];
  const expired: (readonly [number, number])[] = [];
  for (const span of statusSpans(i, DUALCAST)) {
    const [a, b] = span;
    const c = spells.find((c) => c.at > a && c.at <= b);
    if (c && SHORT.includes(c.id) && activeAt(i, c.at)) wasted.push(c.at);
    if (!c && b < i.durationMs && activeAll(i, a, b) && !diedIn(i, a, b))
      expired.push(span);
  }
  return {
    goals: [wastedRule.limit(wasted.length), expiredRule.limit(expired.length)],
    findings: [
      ...wasted.map((at) =>
        wastedRule.finding(tier(wasted.length, 3, 5), [at, at], 1, {
          count: 1,
        }),
      ),
      ...expired.map((span) =>
        expiredRule.finding(
          tier(expired.length, 1, 2),
          span,
          1,
          { count: 1 },
          { evidence: span },
        ),
      ),
    ],
  };
};

const VERFLARE = 7525;
const VERHOLY = 7526;
const FINISHERS = [VERFLARE, VERHOLY];
const SCORCH = 16530;
const RESOLUTION = 25858;
const STARTERS = [7527, 45960, 7530];
// The GCDs that may follow each GCD of the melee combo.
const NEXT: ReadonlyMap<number, Ids> = new Map([
  [7527, [7528, 45961]],
  [45960, [7528, 45961]],
  [7528, [7529, 45962]],
  [45961, [7529, 45962]],
  [7530, [37002]],
  [37002, [37003]],
  [7529, FINISHERS],
  [45962, FINISHERS],
  [37003, FINISHERS],
  [VERFLARE, [SCORCH]],
  [VERHOLY, [SCORCH]],
  [SCORCH, [RESOLUTION]],
]);

// Mana: the finisher raises its own color by 11 and Scorch and Resolution both by some; the model of xivanalysis.
const MAX_MANA = 100;
const MAX_WASTE = 4;
const IMBALANCE = 30;
const VERFIRE_READY = 1234;
const VERSTONE_READY = 1235;

// The finisher that would have been better at the combo's start, if any. xivanalysis disables delay-combo advice; only
// recommend a different finisher.
function betterFinisher(i: JobInput, start: number): number | undefined {
  const mana = (key: string) =>
    gaugeTrack(i, key)?.steps.findLast(([at]) => at < start)?.[1] ?? 0;
  const [white, black] = [mana("white"), mana("black")];
  const colors = [
    { mana: white, ready: has(i, VERSTONE_READY, start), finisher: VERHOLY },
    { mana: black, ready: has(i, VERFIRE_READY, start), finisher: VERFLARE },
  ] as const;
  const [low, high] = white < black ? colors : [colors[1], colors[0]];
  if (white === black)
    return low.ready === high.ready
      ? undefined
      : (low.ready ? high : low).finisher;
  if (!low.ready) return low.finisher;
  if (high.ready) return undefined;
  const after = (addLow: number, addHigh: number) => {
    const [l, h] = [low.mana + addLow, high.mana + addHigh];
    return {
      low: Math.min(MAX_MANA, l),
      high: Math.min(MAX_MANA, h),
      waste: Math.max(0, l - MAX_MANA) + Math.max(0, h - MAX_MANA),
    };
  };
  const first = after(5, 6);
  const second = after(11, 0);
  const canDelay =
    (first.low < first.high && first.waste <= MAX_WASTE) ||
    (second.waste <= MAX_WASTE &&
      (second.high < second.low || second.high + 11 - second.low <= IMBALANCE));
  if (canDelay) return undefined;
  return high.mana - low.mana + 11 > IMBALANCE ? low.finisher : high.finisher;
}

const melee = r("meleeFinisher", "MeleeCombos.tsx", "estimated");
export const meleeCombos: JobModule = (i) => {
  const bad: number[][] = [];
  let start: number | undefined;
  let finisher: Cast | undefined;
  let next: Ids = [];
  for (const c of castsOf(i)) {
    if (STARTERS.includes(c.id)) {
      start = c.at;
      finisher = undefined;
    }
    if (start === undefined) continue;
    if (
      diedIn(i, start, c.at) ||
      (c.gcd && c.at !== start && !next.includes(c.id))
    ) {
      start = undefined;
      continue;
    }
    if (c.gcd) next = NEXT.get(c.id) ?? [];
    if (FINISHERS.includes(c.id)) finisher = c;
    if (c.id !== RESOLUTION || !finisher) continue;
    const want = betterFinisher(i, start);
    if (want && want !== finisher.id && activeAt(i, finisher.at))
      bad.push([start, finisher.at, c.at]);
    start = undefined;
  }
  return {
    goals: [melee.limit(bad.length)],
    findings: bad.flatMap((evidence): Finding[] =>
      melee.moments(
        tier(bad.length, 2, 3),
        evidence,
        { count: 1 },
        { impact: 1 },
      ),
    ),
  };
};
export const tincture = tinctureOf("RDM");

export const RDM = jobRules(
  "RDM",
  [
    [dualcast, 70],
    [meleeCombos, 90],
    [tincture, 70],
  ],
  "dualcastWasted dualcastExpired meleeFinisher tincture",
);
