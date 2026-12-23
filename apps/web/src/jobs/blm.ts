import { mergeSpans } from "../cooldowns";
import { blmCycles } from "../rotation/blm";
import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";
import { tinctureGoal } from "./tincture";

const active = (i: JobInput, t: number) =>
  i.active.some(([a, b]) => a <= t && t < b);
const casts = (i: JobInput) =>
  i.row.skills
    .filter((s) => !s.pet)
    .flatMap((s) =>
      s.times.map((at, n) => ({
        at,
        id: s.actionId,
        hit: s.hit[n],
        start: s.starts[n] ?? at,
        kind: s.kind,
      })),
    )
    .sort((a, b) => a.at - b.at);
const finding = (
  rule: string,
  fromMs: number,
  toMs = fromMs,
  count = 1,
  source = "RotationWatchdog.tsx",
): Finding => ({
  job: "BLM",
  key: `job.BLM.${rule}`,
  severity: "medium",
  confidence: "estimated",
  fromMs,
  toMs,
  evidence: [fromMs],
  impact: count,
  params: { count },
  source: `blm/modules/${source}`,
});
const goal = (
  rule: string,
  actual: number,
  target: number,
  source: string,
): Goal => ({
  job: "BLM",
  key: `job.BLM.${rule}`,
  actual,
  target,
  unit: "count",
  higherIsBetter: false,
  confidence: "estimated",
  source: `blm/modules/${source}`,
});

// Report every measurable loss, not only the highest-priority cycle error, which would hide the others.
export const rotation: JobModule = (i) => {
  const cycles = blmCycles(
    i.row.skills,
    i.row.statusEvents,
    i.deaths,
    i.downtime,
    i.durationMs,
  );
  const findings: Finding[] = [];
  const goals: Goal[] = [];
  for (const [rule, field] of [
    ["fire4", "fire4"],
    ["despair", "despair"],
    ["flareStar", "flareStar"],
  ] as const) {
    let actual = 0,
      target = 0;
    for (const c of cycles) {
      const n = c[field];
      if (
        n.expected === undefined ||
        !active(i, c.end) ||
        i.deaths.some((d) => c.start <= d && d <= c.end)
      )
        continue;
      actual += n.actual;
      target += n.expected;
      if (n.actual < n.expected)
        findings.push(finding(rule, c.start, c.end, n.expected - n.actual));
    }
    if (target)
      goals.push({
        ...goal(rule, actual, target, "RotationWatchdog.tsx"),
        higherIsBetter: true,
      });
  }
  return { goals, findings };
};

// Replay elemental transitions because the existing cycle result retains only its highest error.
export const paradox: JobModule = (i) => {
  let af = 0,
    ui = 0,
    hearts = 0,
    ready = false;
  let death = 0;
  let readyAt = 0;
  const findings: Finding[] = [];
  const own = casts(i);
  const transition = own.findIndex((c) =>
    [154, 149, 25793, 25795].includes(c.id),
  );
  const opening = own.slice(0, transition);
  const font = opening.findIndex((c) => c.id === 158);
  const openerEnd = own[transition]?.at;
  const fiveSeven =
    font >= 0 &&
    (own[0]?.at ?? Infinity) <= i.gcdMs &&
    opening.slice(0, font).filter((c) => c.id === 3577).length === 5 &&
    opening.slice(font + 1).filter((c) => c.id === 3577).length === 7 &&
    opening.filter((c) => c.id === 36989).length === 2 &&
    !opening.slice(font + 1).some((c) => c.id === 25797) &&
    !i.deaths.some((d) => d <= (openerEnd ?? 0)) &&
    i.active.some(([a, b]) => a === 0 && (openerEnd ?? Infinity) < b);
  for (const c of own) {
    while (death < i.deaths.length && (i.deaths[death] ?? Infinity) <= c.at) {
      af = ui = hearts = 0;
      ready = false;
      death++;
    }
    const oldAf = af,
      oldUi = ui;
    if (c.id === 25797) {
      ready = false;
    }
    if (c.id === 149) {
      if (af) {
        af = 0;
        ui = 1;
      } else if (ui) {
        ui = 0;
        af = 1;
      }
    } else if (c.id === 16506) {
      if (af) {
        af = ui = hearts = 0;
      } else {
        ui = Math.min(3, ui + 1);
        hearts = Math.min(3, hearts + 1);
      }
    } else if (c.hit) {
      if ([152, 147, 25794, 16505, 162].includes(c.id)) {
        af = 3;
        ui = 0;
      } else if (c.id === 141) {
        if (ui) {
          af = ui = hearts = 0;
        } else af = Math.min(3, af + 1);
      } else if ([154, 25793, 25795].includes(c.id)) {
        ui = 3;
        af = 0;
      } else if (c.id === 142) {
        if (af) {
          af = ui = hearts = 0;
        } else ui = Math.min(3, ui + 1);
      } else if ([3576, 159].includes(c.id)) {
        if (!ui) {
          ui = 1;
          af = 0;
        }
        hearts = 3;
      } else if (c.id === 3577 && !af) {
        af = 1;
        ui = 0;
      }
    }
    const grants =
      (oldAf === 3 && ui > 0) ||
      (oldUi === 3 && af > 0 && hearts === 3) ||
      c.id === 158;
    if (grants) {
      // Unlike xivanalysis, exempt the first overwrite only for an observed 5+7 opener.
      if (
        ready &&
        active(i, c.at) &&
        i.active.reduce(
          (sum, [a, b]) =>
            sum + Math.max(0, Math.min(b, c.at) - Math.max(a, readyAt)),
          0,
        ) >= i.gcdMs &&
        !(fiveSeven && c.at === openerEnd)
      )
        findings.push({
          ...finding("paradox", c.at),
          severity: "major",
          source: "blm/modules/Gauge.tsx",
        });
      ready = true;
      readyAt = c.at;
    }
    if (c.id === 158) {
      af = 3;
      ui = 0;
      hearts = 3;
    }
    if ([141, 147, 25794, 3577].includes(c.id) && af > 0)
      hearts = Math.max(0, hearts - 1);
    if (
      c.id === 152 &&
      oldAf > 0 &&
      !i.row.effects.some(
        (e) =>
          e.effectId === 165 &&
          e.spans.some(([a, b]) => a <= c.at && c.at <= b),
      )
    )
      hearts = Math.max(0, hearts - 1);
    if (c.id === 162) hearts = 0;
  }
  return {
    goals: [goal("paradox", findings.length, 0, "Gauge.tsx")],
    findings,
  };
};

export const umbralSoul: JobModule = (i) => {
  const findings = casts(i)
    .filter((c) => c.id === 16506 && active(i, c.at))
    .map((c) =>
      finding(
        "umbralSoul",
        c.at,
        c.at,
        1,
        "RotationWatchdog/UptimeSoulsEvaluator.tsx",
      ),
    );
  return {
    goals: [
      goal(
        "umbralSoul",
        findings.length,
        0,
        "RotationWatchdog/UptimeSoulsEvaluator.tsx",
      ),
    ],
    findings,
  };
};

export const leylines: JobModule = (i) => {
  const spans = (id: number) =>
    mergeSpans(
      [],
      i.row.effects.filter((e) => e.effectId === id).flatMap((e) => e.spans),
    );
  const lines = spans(737),
    power = spans(738);
  const has = (sp: readonly (readonly [number, number])[], t: number) =>
    sp.some(([a, b]) => a <= t && t <= b);
  const all = casts(i).filter(
    (c) => c.kind === "gcd" && active(i, c.start) && has(lines, c.start),
  );
  if (!all.length) return { goals: [], findings: [] };
  const lost = all.filter((c) => !has(power, c.start));
  return {
    goals: [
      {
        ...goal(
          "leylines",
          ((all.length - lost.length) / all.length) * 100,
          100,
          "Leylines.tsx",
        ),
        unit: "percent",
        higherIsBetter: true,
        confidence: "verified",
      },
    ],
    findings: lost.map((c) => ({
      ...finding("leylines", c.start, c.at, 1, "Leylines.tsx"),
      confidence: "verified",
    })),
  };
};

// Thunder's bespoke suggestions are disabled in 7.2+; shared DoT analysis owns its coverage.
export const hotBlizzard3: JobModule = (i) => {
  let fire = false;
  let count = 0;
  for (const c of casts(i)) {
    if (c.id === 154 && fire && active(i, c.at)) count++;
    if ([141, 147, 152, 3577, 162, 16505, 25794, 36989, 158].includes(c.id))
      fire = true;
    if ([142, 154, 3576, 159, 25793, 25795, 16506].includes(c.id)) fire = false;
    if (c.id === 149) fire = !fire;
  }
  return {
    goals: [goal("hotBlizzard3", count, count, "HotBlizzard3Info.tsx")],
    findings: [],
  };
};

export const tincture: JobModule = (input) => tinctureGoal(input, "BLM");
export const BLM: JobRules = {
  modules: [rotation, paradox, umbralSoul, leylines, hotBlizzard3, tincture],
  verified: [
    "job.BLM.fire4",
    "job.BLM.despair",
    "job.BLM.flareStar",
    "job.BLM.paradox",
    "job.BLM.umbralSoul",
    "job.BLM.leylines",
    "job.BLM.hotBlizzard3",
    "job.BLM.tincture",
  ],
  synced: [[tincture, 70]],
};
