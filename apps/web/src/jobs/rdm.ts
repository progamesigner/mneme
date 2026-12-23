import { simulateGauges } from "../gauges";
import { JOB_GAUGES } from "../job-gauges";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";
import { tinctureGoal } from "./tincture";

const active = (i: JobInput, t: number) =>
  i.active.some(([a, b]) => a <= t && t < b);
const casts = (i: JobInput) =>
  i.row.skills
    .filter((s) => !s.pet)
    .flatMap((s) =>
      s.times.map((at) => ({ at, id: s.actionId, gcd: s.kind === "gcd" })),
    )
    .sort((a, b) => a.at - b.at);
const find = (rule: string, a: number, b: number, source: string): Finding => ({
  job: "RDM",
  key: `job.RDM.${rule}`,
  severity: "minor",
  confidence: "verified",
  fromMs: a,
  toMs: b,
  evidence: [a, b],
  impact: 1,
  params: { count: 1 },
  source: `rdm/modules/${source}.tsx`,
});
const goal = (rule: string, n: number, source: string): Goal => ({
  job: "RDM",
  key: `job.RDM.${rule}`,
  actual: n,
  target: 0,
  unit: "count",
  higherIsBetter: false,
  confidence: "verified",
  source: `rdm/modules/${source}.tsx`,
});
const SHORT = [7503, 7524, 37004, 16524, 16525, 7510, 7511, 7514];
const LONG = [7505, 7507, 25855, 25856, 7509, 16526, 7523];
export const dualcast: JobModule = (i) => {
  const findings: Finding[] = [];
  for (const [a, b] of i.row.effects
    .filter((e) => e.effectId === 1249)
    .flatMap((e) => e.spans)) {
    const c = casts(i).find(
      (c) => c.at > a && c.at <= b && [...SHORT, ...LONG].includes(c.id),
    );
    if (c) {
      if (SHORT.includes(c.id) && active(i, c.at))
        findings.push({
          ...find("dualcastWasted", c.at, c.at, "Dualcast"),
          evidence: [c.at],
        });
    } else if (
      b < i.durationMs &&
      i.active.some(([x, y]) => x <= a && b < y) &&
      !i.deaths.some((d) => a <= d && d <= b)
    )
      findings.push(find("dualcastExpired", a, b, "Dualcast"));
  }
  const wasted = findings.filter((f) => f.key.endsWith("Wasted")).length,
    expired = findings.length - wasted;
  return {
    goals: [
      goal("dualcastWasted", wasted, "Dualcast"),
      goal("dualcastExpired", expired, "Dualcast"),
    ],
    findings: findings.map((f) => ({
      ...f,
      severity: f.key.endsWith("Expired")
        ? expired >= 2
          ? "major"
          : "medium"
        : wasted >= 5
          ? "major"
          : wasted >= 3
            ? "medium"
            : "minor",
    })),
  };
};

const NEXT: Readonly<Record<number, readonly number[]>> = {
  7527: [7528, 45961],
  45960: [7528, 45961],
  7528: [7529, 45962],
  45961: [7529, 45962],
  7530: [37002],
  37002: [37003],
  7529: [7525, 7526],
  45962: [7525, 7526],
  37003: [7525, 7526],
  7525: [16530],
  7526: [16530],
  16530: [25858],
};
export const meleeCombos: JobModule = (i) => {
  const tracks = simulateGauges(
    JOB_GAUGES[i.row.abbreviation]?.gauges ?? [],
    i.row.skills,
    i.row.effects,
    i.deaths,
    i.durationMs,
  );
  const mana = (key: string, t: number) =>
    tracks
      .find((g) => g.key === key)
      ?.steps.filter(([at]) => at < t)
      .at(-1)?.[1] ?? 0;
  const has = (id: number, t: number) =>
    i.row.effects.some(
      (e) => e.effectId === id && e.spans.some(([a, b]) => a <= t && t <= b),
    );
  const cs = casts(i),
    findings: Finding[] = [];
  let start: number | undefined;
  let finisher: (typeof cs)[number] | undefined;
  let next: readonly number[] = [];
  for (const c of cs) {
    if ([7527, 45960, 7530].includes(c.id)) {
      start = c.at;
      finisher = undefined;
    }
    if (start === undefined) continue;
    if (i.deaths.some((d) => start !== undefined && start <= d && d <= c.at)) {
      start = undefined;
      continue;
    }
    if (c.gcd && c.at !== start && !next.includes(c.id)) {
      start = undefined;
      finisher = undefined;
      continue;
    }
    if (c.gcd) next = NEXT[c.id] ?? [];
    if ([7525, 7526].includes(c.id)) finisher = c;
    if (c.id !== 25858 || !finisher) continue;
    const white = mana("white", start),
      black = mana("black", start);
    const stone = has(1235, start),
      fire = has(1234, start);
    // xivanalysis disables delay-combo advice; only recommend a different finisher.
    const low = Math.min(white, black),
      high = Math.max(white, black);
    const lowReady = white < black ? stone : fire,
      highReady = white < black ? fire : stone;
    const lowFinisher = white < black ? 7526 : 7525,
      highFinisher = white < black ? 7525 : 7526;
    const after = (l: number, h: number) => ({
      low: Math.min(100, l),
      high: Math.min(100, h),
      waste: Math.max(0, l - 100) + Math.max(0, h - 100),
    });
    const first = after(low + 5, high + 6),
      second = after(low + 11, high);
    const canDelay =
      (first.low < first.high && first.waste <= 4) ||
      (!highReady &&
        second.waste <= 4 &&
        (second.high < second.low || second.high + 11 - second.low <= 30));
    let want: number | undefined;
    if (white === black) {
      if (stone !== fire) want = stone ? 7525 : 7526;
    } else if (!lowReady) want = lowFinisher;
    else if (!highReady && !canDelay)
      want = high - low + 11 > 30 ? lowFinisher : highFinisher;
    if (want !== undefined && want !== finisher.id && active(i, finisher.at))
      findings.push({
        ...find("meleeFinisher", start, c.at, "MeleeCombos"),
        confidence: "estimated",
        evidence: [start, finisher.at, c.at],
      });
    start = undefined;
    finisher = undefined;
  }
  return {
    goals: [
      {
        ...goal("meleeFinisher", findings.length, "MeleeCombos"),
        confidence: "estimated",
      },
    ],
    findings: findings.map((f) => ({
      ...f,
      severity:
        findings.length >= 3
          ? "major"
          : findings.length >= 2
            ? "medium"
            : "minor",
    })),
  };
};
export const tincture: JobModule = (input) => tinctureGoal(input, "RDM");
export const RDM: JobRules = {
  modules: [dualcast, meleeCombos, tincture],
  verified: [
    "job.RDM.dualcastWasted",
    "job.RDM.dualcastExpired",
    "job.RDM.meleeFinisher",
    "job.RDM.tincture",
  ],
  synced: [
    [dualcast, 70],
    [meleeCombos, 90],
    [tincture, 70],
  ],
};
