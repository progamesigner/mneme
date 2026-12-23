import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";
import { tinctureGoal } from "./tincture";

const active = (i: JobInput, t: number) =>
  i.active.some(([a, b]) => a <= t && t < b);
const casts = (i: JobInput) =>
  i.row.skills
    .filter((s) => !s.pet)
    .flatMap((s) => s.times.map((at) => ({ at, id: s.actionId })))
    .sort((a, b) => a.at - b.at);
const find = (
  rule: string,
  a: number,
  b: number,
  n: number,
  source: string,
): Finding => ({
  job: "SMN",
  key: `job.SMN.${rule}`,
  severity: "major",
  confidence: "verified",
  fromMs: a,
  toMs: b,
  evidence: [a, b],
  impact: n,
  params: { count: n },
  source: `smn/modules/${source}.tsx`,
});
const goal = (rule: string, n: number, source: string): Goal => ({
  job: "SMN",
  key: `job.SMN.${rule}`,
  actual: n,
  target: 0,
  unit: "count",
  higherIsBetter: false,
  confidence: "verified",
  source: `smn/modules/${source}.tsx`,
});
export const aetherflow: JobModule = (i) => {
  const cs = casts(i),
    gens = cs.filter((c) => [16508, 16510].includes(c.id)),
    findings: Finding[] = [];
  for (let k = 0; k + 1 < gens.length; k++) {
    const a = gens[k]?.at ?? 0,
      b = gens[k + 1]?.at ?? 0;
    // A refill proves the preceding opportunity ended; a pull-end stack can still be useful later.
    if (
      i.deaths.some((t) => a <= t && t <= b) ||
      !i.active.some(([x, y]) => x <= a && b < y)
    )
      continue;
    const used = cs.filter((c) => a < c.at && c.at < b);
    const left = Math.max(
      0,
      2 - used.filter((c) => [181, 36990, 3578].includes(c.id)).length,
    );
    const filler = used.filter((c) => [3579, 25826].includes(c.id));
    if (left) findings.push(find("aetherflow", a, b, left, "Aetherflow"));
    if (filler.length && !used.some((c) => c.id === 7426))
      findings.push(find("ruin4", a, b, 1, "Aetherflow"));
    if (filler.length > 2)
      findings.push(find("filler", a, b, filler.length - 2, "Aetherflow"));
  }
  return {
    goals: ["aetherflow", "ruin4", "filler"].map((r) =>
      goal(
        r,
        findings
          .filter((f) => f.key === `job.SMN.${r}`)
          .reduce((s, f) => s + f.impact, 0),
        "Aetherflow",
      ),
    ),
    findings,
  };
};
export const physick: JobModule = (i) => {
  const findings = casts(i)
    .filter((c) => c.id === 16230 && active(i, c.at))
    .map((c) => ({
      ...find("physick", c.at, c.at, 1, "Physick"),
      evidence: [c.at],
    }));
  return { goals: [goal("physick", findings.length, "Physick")], findings };
};
const DEMI = [7427, 25831, 36992];
const DEMI_GCD = [25820, 25821, 16514, 16515, 36994, 36995];
export const summons: JobModule = (i) => {
  const cs = casts(i),
    demis = cs.filter((c) => DEMI.includes(c.id)),
    findings: Finding[] = [];
  const emit = (r: string, a: number, b: number, n: number) => {
    if (n > 0) findings.push(find(r, a, b, n, "Summons"));
  };
  for (let k = 0; k < demis.length; k++) {
    const d = demis[k];
    if (!d) continue;
    const end = Math.min(i.durationMs, demis[k + 1]?.at ?? i.durationMs),
      stop = d.at + 15000;
    const used = cs.filter((c) => d.at <= c.at && c.at < end);
    if (stop <= end && i.active.some(([a, b]) => a <= d.at && stop <= b)) {
      emit(
        "demiGcds",
        d.at,
        stop,
        Math.max(
          0,
          6 - used.filter((c) => c.at < stop && DEMI_GCD.includes(c.id)).length,
        ),
      );
      const flow = d.id === 7427 ? 3582 : d.id === 25831 ? 25830 : 36996;
      const enkindle = d.id === 7427 ? 7429 : d.id === 25831 ? 16516 : 36998;
      emit(
        "demiFlow",
        d.at,
        stop,
        used.some((c) => c.id === flow && c.at < stop) ? 0 : 1,
      );
      if (flow === 25830 && findings.at(-1)?.key === "job.SMN.demiFlow")
        findings[findings.length - 1] = {
          ...(findings.at(-1) as Finding),
          severity: "minor",
        };
      emit(
        "enkindle",
        d.at,
        stop,
        used.some((c) => c.id === enkindle && c.at < stop) ? 0 : 1,
      );
    }
    for (const c of used.filter(
      (c) => c.id === 7426 && c.at < stop && active(i, c.at),
    ))
      emit("ruin4Demi", c.at, c.at, 1);
    const rites = used.filter((c) =>
      [25818, 25815, 25824, 25833].includes(c.id),
    );
    for (const c of rites) {
      const next = rites.find((n) => n.at > c.at)?.at ?? end;
      if (
        next - c.at < i.gcdMs ||
        !i.active.some(([a, b]) => a <= c.at && c.at + i.gcdMs <= b)
      )
        continue;
      if (!used.some((n) => n.id === 25836 && c.at <= n.at && n.at < next))
        emit("mountainBuster", c.at, next, 1);
    }
  }
  return {
    goals: [
      "demiGcds",
      "demiFlow",
      "enkindle",
      "mountainBuster",
      "ruin4Demi",
    ].map((r) =>
      goal(
        r,
        findings
          .filter((f) => f.key === `job.SMN.${r}`)
          .reduce((s, f) => s + f.impact, 0),
        "Summons",
      ),
    ),
    findings: findings.map((f) =>
      ["demiGcds", "mountainBuster"].some((r) => f.key.endsWith(r))
        ? {
            ...f,
            severity:
              f.impact >= 4 ? "major" : f.impact >= 2 ? "medium" : "minor",
          }
        : f,
    ),
  };
};
// ACT 24 sums periodic effects per target, so individual Slipstream ticks cannot be recovered.
export const slipstream: JobModule = (i) => {
  const c = casts(i).find((c) => c.id === 25837);
  return {
    goals: [],
    findings: c
      ? [
          {
            ...find(
              "slipstream",
              c.at,
              Math.min(c.at + 15000, i.durationMs),
              0,
              "Slipstream",
            ),
            severity: "minor",
            confidence: "missing",
            params: { missing: "逐來源的 Slipstream tick" },
            evidence: [c.at],
          },
        ]
      : [],
  };
};
export const tincture: JobModule = (input) => tinctureGoal(input, "SMN");
export const SMN: JobRules = {
  modules: [summons, aetherflow, physick, slipstream, tincture],
  verified: [],
  synced: [
    [physick, 70],
    [tincture, 70],
  ],
};
