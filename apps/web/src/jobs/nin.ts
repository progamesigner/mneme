import type { Finding, JobModule, JobRules, Severity, Span } from "./finding";

// Ids are xivanalysis ACTIONS and STATUSES ids (nin/modules).
const KUNAIS_BANE = 36958;
const KUNAIS_BANE_RECAST_MS = 60000;
const KASSATSU = 497;
const RAIJU_READY = 2690;
const FUMA_SHURIKEN = 2265;
const RAITON = 2267;
const HYOTON = [2268, 18878];
const HUTON = 2269;
const DOTON_ID = 2270;
const DOTON = [DOTON_ID, 18880];
const SUITON = 2271;
const RABBIT_MEDIUM = 2272;
const GOKA_MEKKYAKU = 16491;
const HYOSHO_RANRYU = 16492;
// Kassatsu.tsx kassatsuUses: the ninjutsu it tracks (the Ten Chi Jin variants are not).
const KASSATSU_NINJUTSU = [
  FUMA_SHURIKEN,
  GOKA_MEKKYAKU,
  RAITON,
  HYOSHO_RANRYU,
  HUTON,
  DOTON_ID,
  SUITON,
  RABBIT_MEDIUM,
];
// Raiju.tsx breakingGcds: Spinning Edge, Gust Slash, Aeolian Edge, Armor Crush, Death Blossom, Hakke Mujinsatsu.
const RAIJU_BREAKERS = [2240, 2242, 2255, 3563, 2254, 16488];
// A pull shorter than this (active) is too short to expect Kunai's Bane.
const MIN_KB_ACTIVE_MS = 30000;

type Input = Parameters<JobModule>[0];

const overlap = ([a, b]: Span, spans: readonly Span[]) =>
  spans.reduce(
    (sum, [x, y]) => sum + Math.max(0, Math.min(b, y) - Math.max(a, x)),
    0,
  );
const spansOf = (input: Input, status: number): Span[] =>
  input.row.effects
    .filter((e) => e.effectId === status)
    .flatMap((e) => e.spans)
    .sort((x, y) => x[0] - y[0]);
const castsOf = (input: Input, ids: readonly number[]) =>
  input.row.skills
    .filter((s) => !s.pet && ids.includes(s.actionId))
    .flatMap((s) => s.times)
    .sort((a, b) => a - b);
// ms of [a, b] where the player could not act (dead or boss gone).
const inactive = (input: Input, a: number, b: number) =>
  b - a - overlap([a, b], input.active);
const touches = (spans: readonly Span[], [a, b]: Span) =>
  spans.some(([x, y]) => x <= b && y >= a);

// KunaisBaneUsage.tsx: the time Kunai's Bane waited past its recast (minus time the player could not act), plus the time
// after the last cast, in whole recasts. xivanalysis counts only boss downtime; we also leave out the player's death.
// Tiers: 1 lost cast medium, 2 major. A pull without any cast is major (key kunaisBaneNone).
export const kunaisBane: JobModule = (input) => {
  if (input.activeMs < MIN_KB_ACTIVE_MS) return { goals: [], findings: [] };
  const casts = castsOf(input, [KUNAIS_BANE]);
  const source = "nin/modules/KunaisBaneUsage.tsx";
  const goal = (actual: number, target: number) => ({
    job: "NIN",
    key: "job.NIN.kunaisBane",
    actual,
    target,
    unit: "count" as const,
    higherIsBetter: true,
    confidence: "verified" as const,
    source,
  });
  if (casts.length === 0)
    return {
      goals: [goal(0, 1)],
      findings: [
        {
          job: "NIN",
          key: "job.NIN.kunaisBaneNone",
          severity: "major",
          confidence: "verified",
          fromMs: 0,
          toMs: input.durationMs,
          evidence: [],
          impact: 1,
          params: {},
          source,
        },
      ],
    };
  let lost = 0;
  const late: { from: number; to: number; lost: number }[] = [];
  casts.forEach((t, i) => {
    const prev = casts[i - 1];
    if (prev === undefined) return;
    const avail = prev + KUNAIS_BANE_RECAST_MS;
    const held = Math.max(t - avail - inactive(input, avail, t), 0);
    if (held > 0) late.push({ from: avail, to: t, lost: held });
    lost += held;
  });
  const last = casts.at(-1) ?? 0;
  const tail = Math.max(
    input.durationMs - last - inactive(input, last, input.durationMs),
    0,
  );
  const lostCasts = Math.floor((lost + tail) / KUNAIS_BANE_RECAST_MS);
  const g = goal(casts.length, casts.length + lostCasts);
  if (lostCasts < 1) return { goals: [g], findings: [] };
  const worst = [...late].sort((a, b) => b.lost - a.lost)[0];
  const severity: Severity = lostCasts >= 2 ? "major" : "medium";
  const finding: Finding = {
    job: "NIN",
    key: "job.NIN.kunaisBane",
    severity,
    confidence: "verified",
    fromMs: worst?.from ?? last + KUNAIS_BANE_RECAST_MS,
    toMs: worst?.to ?? input.durationMs,
    evidence: late.map((w) => w.to),
    impact: lostCasts,
    params: { lostSeconds: Math.round(lost / 1000), lostCasts },
    source,
  };
  return { goals: [g], findings: [finding] };
};

// Kassatsu.tsx: a Kassatsu that ended with no ninjutsu cast under it, and the casts under it that waste the buff.
// Spans cut by the pull's end or the player's death are not counted as wasted.
export const kassatsu: JobModule = (input) => {
  const source = "nin/modules/Kassatsu.tsx";
  const spans = spansOf(input, KASSATSU);
  const ninjutsu = input.row.skills
    .filter((s) => !s.pet && KASSATSU_NINJUTSU.includes(s.actionId))
    .flatMap((s) => s.times.map((t) => ({ id: s.actionId, t })))
    .sort((a, b) => a.t - b.t);
  const wasted: Span[] = [];
  let judged = 0;
  const by = (ids: readonly number[]) => {
    const out: number[] = [];
    for (const [a, b] of spans)
      for (const c of ninjutsu)
        if (ids.includes(c.id) && c.t >= a && c.t <= b) out.push(c.t);
    return out;
  };
  for (const span of spans) {
    if (span[1] >= input.durationMs || touches(input.dead, span)) continue;
    judged++;
    if (!ninjutsu.some((c) => c.t >= span[0] && c.t <= span[1]))
      wasted.push(span);
  }
  const make = (
    key: string,
    severity: Severity,
    times: readonly number[],
    params: Finding["params"],
  ): Finding => ({
    job: "NIN",
    key: `job.NIN.${key}`,
    severity,
    confidence: "verified",
    fromMs: times[0] ?? 0,
    toMs: times.at(-1) ?? 0,
    evidence: times,
    impact: times.length,
    params,
    source,
  });
  const findings: Finding[] = [];
  if (wasted.length > 0)
    findings.push({
      ...make(
        "kassatsuWaste",
        "major",
        wasted.map(([a]) => a),
        {
          wasted: wasted.length,
        },
      ),
      toMs: wasted.at(-1)?.[1] ?? 0,
    });
  const kinds: [string, Severity, readonly number[]][] = [
    ["kassatsuHuton", "major", [HUTON]],
    ["kassatsuDamage", "major", [FUMA_SHURIKEN, RAITON, DOTON_ID]],
    ["kassatsuSuiton", "medium", [SUITON]],
    ["kassatsuRabbit", "major", [RABBIT_MEDIUM]],
  ];
  for (const [key, severity, ids] of kinds) {
    const times = by(ids);
    if (times.length > 0)
      findings.push(make(key, severity, times, { count: times.length }));
  }
  if (judged === 0 && findings.length === 0) return { goals: [], findings };
  return {
    goals: [
      {
        job: "NIN",
        key: "job.NIN.kassatsu",
        actual: judged - wasted.length,
        target: judged,
        unit: "count",
        higherIsBetter: true,
        confidence: "verified",
        source,
      },
    ],
    findings,
  };
};

// Ninjutsu.tsx: Hyoton (1 minor, 2 medium) and Rabbit Medium (1 medium, 3 major) casts. Doton's tick-count rules need
// the ground damage ticks, which the report does not carry: reported as missing data, no advice.
export const ninjutsu: JobModule = (input) => {
  const source = "nin/modules/Ninjutsu.tsx";
  const findings: Finding[] = [];
  const add = (
    key: string,
    severity: Severity,
    times: readonly number[],
    confidence: Finding["confidence"] = "verified",
    params: Finding["params"] = { count: times.length },
    impact = times.length,
  ) =>
    findings.push({
      job: "NIN",
      key: `job.NIN.${key}`,
      severity,
      confidence,
      fromMs: times[0] ?? 0,
      toMs: times.at(-1) ?? 0,
      evidence: times,
      impact,
      params,
      source,
    });
  const hyoton = castsOf(input, HYOTON);
  if (hyoton.length > 0)
    add("hyoton", hyoton.length >= 2 ? "medium" : "minor", hyoton);
  const rabbit = castsOf(input, [RABBIT_MEDIUM]);
  if (rabbit.length > 0)
    add("rabbit", rabbit.length >= 3 ? "major" : "medium", rabbit);
  const doton = castsOf(input, DOTON);
  if (doton.length > 0)
    add(
      "doton",
      "minor",
      doton,
      "missing",
      {
        casts: doton.length,
        missing: "dotonTicks",
      },
      0,
    );
  return { goals: [], findings };
};

// Raiju.tsx: stacks of Raiju Ready still up when a non-Raiju melee GCD is used are dropped. Casts go before status lines
// of the same ms (the status change comes from the cast).
export const raiju: JobModule = (input) => {
  const breakers = castsOf(input, RAIJU_BREAKERS).map((t) => ({ t, add: -1 }));
  const statuses = input.row.statusEvents
    .filter((e) => e.self && e.effectId === RAIJU_READY)
    .map((e) => ({ t: e.at, add: e.kind === "add" ? e.count || 1 : 0 }));
  const events = [
    ...breakers.map((e) => ({ ...e, order: 0 })),
    ...statuses.map((e) => ({ ...e, order: 1 })),
  ].sort((a, b) => a.t - b.t || a.order - b.order);
  let stacks = 0;
  let dropped = 0;
  const at: number[] = [];
  for (const e of events) {
    if (e.order === 1) stacks = e.add;
    else if (stacks > 0) {
      dropped += stacks;
      at.push(e.t);
      stacks = 0;
    }
  }
  if (dropped === 0) return { goals: [], findings: [] };
  return {
    goals: [],
    findings: [
      {
        job: "NIN",
        key: "job.NIN.raiju",
        severity: "major",
        confidence: "verified",
        fromMs: at[0] ?? 0,
        toMs: at.at(-1) ?? 0,
        evidence: at,
        impact: dropped,
        params: { dropped },
        source: "nin/modules/Raiju.tsx",
      },
    ],
  };
};

export const NIN: JobRules = {
  modules: [kunaisBane, kassatsu, ninjutsu, raiju],
  verified: [],
};
