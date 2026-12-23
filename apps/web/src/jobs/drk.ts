import { simulateGauges } from "../gauges";
import { JOB_GAUGES } from "../job-gauges";
import type { Finding, Goal, JobModule, JobRules } from "./finding";
import {
  castIn,
  gaugeWaste,
  inSpans,
  instances,
  ownCasts,
  USE_SLACK_MS,
} from "./tank-common";
import { tinctureGoal } from "./tincture";

// DRK: Darkside (drk/modules/Darkside.tsx), Dark Arts (DarkArtsLost.tsx), Salt and Darkness (SaltAndDarkness.tsx),
// Blood Gauge (BloodGauge.tsx), Tincture. Blood Weapon, Delirium and Esteem windows live in rotation/jobs.ts.
// Not ported: MPUsage (MP is read only on casts, so MP lost to the cap cannot be rebuilt).
const DARK_ARTS = 3034;
const SPENDERS = [16469, 16470];
const THE_BLACKEST_NIGHT = 7393;
const SALTED_EARTH = 3639;
const SALT_AND_DARKNESS = 25755;
// Salted Earth's ground effect and the window to use Salt and Darkness.
const SALT_MS = 15000;

// Darkside is not a status in these logs (no 26 line carries it), so the time left is replayed from the player's
// Edge and Flood of Shadow casts (+30 s each, at most 60 s; the timer gauge in job-gauges.ts). The replay starts at the
// first cast, so an opener before it, or Darkside carried in from before the pull, is not counted: that is
// xivanalysis' 2.5 s forgiveness and more. Uptime is over active time, target 99%; the whole-pull number is uptimeFull.
export const darkside: JobModule = (input) => {
  const specs = JOB_GAUGES["DRK"]?.gauges ?? [];
  const track = simulateGauges(
    specs,
    input.row.skills,
    input.row.effects,
    input.deaths,
    input.durationMs,
  ).find((t) => t.key === "darkside");
  if (track === undefined) return { goals: [], findings: [] };
  const overlap = (a: number, b: number, x: number, y: number) =>
    Math.max(0, Math.min(b, y) - Math.max(a, x));
  const gaps = input.active
    .flatMap(([a, b]) =>
      track.down.map(([x, y]) => [Math.max(a, x), Math.min(b, y)] as const),
    )
    .filter(([a, b]) => b - a >= input.gcdMs)
    .sort((x, y) => y[1] - y[0] - (x[1] - x[0]) || x[0] - y[0]);
  const downActive = input.active.reduce(
    (n, [a, b]) =>
      n + track.down.reduce((m, [x, y]) => m + overlap(a, b, x, y), 0),
    0,
  );
  const actual =
    input.activeMs > 0
      ? ((input.activeMs - downActive) / input.activeMs) * 100
      : 0;
  const downAll = track.down.reduce((n, [x, y]) => n + y - x, 0);
  const full = ((input.durationMs - downAll) / input.durationMs) * 100;
  const source = "drk/modules/Darkside.tsx";
  const goal: Goal = {
    job: "DRK",
    key: "job.DRK.darkside",
    actual,
    target: 99,
    unit: "percent",
    higherIsBetter: true,
    confidence: "estimated",
    source,
  };
  const worst = gaps[0];
  if (actual >= 99 || worst === undefined)
    return { goals: [goal], findings: [] };
  return {
    goals: [goal],
    findings: [
      {
        job: "DRK",
        key: "job.DRK.darkside",
        severity: actual < 89 ? "major" : "medium",
        confidence: "estimated",
        fromMs: worst[0],
        toMs: worst[1],
        evidence: [],
        impact: worst[1] - worst[0],
        params: {
          uptime: Math.round(actual * 10) / 10,
          target: 99,
          drops: gaps.length,
          uptimeFull: Math.round(full * 10) / 10,
        },
        source,
      },
    ],
  };
};

// A Dark Arts (from The Blackest Night breaking) not spent on Flood or Edge of Shadow: overwritten by another break,
// or timed out. Death and the window's end are not counted. xivanalysis also counts a shield that did not break;
// the log has no remaining shield, so that case is not checked.
// Some logs carry no Dark Arts status at all (the 3.0.3.7 log of a level-100 DRK has none after five Blackest Night
// casts): then there is nothing to check and the finding says what is missing instead of reporting zero.
export const darkArtsLost: JobModule = (input) => {
  const casts = ownCasts(input.row);
  const tbn = casts.filter((c) => c.id === THE_BLACKEST_NIGHT);
  if (!input.row.statusEvents.some((e) => e.self && e.effectId === DARK_ARTS))
    return {
      goals: [],
      findings:
        tbn.length === 0
          ? []
          : [
              {
                job: "DRK",
                key: "job.DRK.darkArtsLost",
                severity: "minor",
                confidence: "missing",
                fromMs: tbn[0]?.at ?? 0,
                toMs: tbn[tbn.length - 1]?.at ?? 0,
                evidence: tbn.map((c) => c.at),
                impact: 0,
                params: { blackestNight: tbn.length },
                source: "drk/modules/DarkArtsLost.tsx",
              },
            ],
    };
  const lost = instances(input, DARK_ARTS).filter(
    (i) =>
      i.end !== "open" &&
      castIn(
        casts,
        SPENDERS,
        i.from,
        i.to + (i.end === "overwritten" ? 0 : USE_SLACK_MS),
      ) === undefined &&
      !inSpans(
        input.dead.map(([a, b]) => [a, b + USE_SLACK_MS] as const),
        i.to,
      ),
  );
  const source = "drk/modules/DarkArtsLost.tsx";
  const goal: Goal = {
    job: "DRK",
    key: "job.DRK.darkArtsLost",
    actual: lost.length,
    target: 0,
    unit: "count",
    higherIsBetter: false,
    confidence: "verified",
    source,
  };
  const findings: Finding[] = lost.map((i) => ({
    job: "DRK",
    key: "job.DRK.darkArtsLost",
    severity: "medium",
    confidence: "verified",
    fromMs: i.from,
    toMs: i.to,
    evidence: [i.from],
    // One free Edge of Shadow.
    impact: 1,
    params: { overwritten: i.end === "overwritten" ? 1 : 0 },
    source,
  }));
  return { goals: [goal], findings };
};

// A Salted Earth with no Salt and Darkness within its 15 s. Not counted when the player died or the window ended
// before the 15 s were over (the chance was cut off). xivanalysis' second check (a use that hit nothing) needs
// the damage lines and is not ported. Severity: 1 medium, 2 or more major (xivanalysis tiers).
export const saltAndDarkness: JobModule = (input) => {
  const casts = ownCasts(input.row);
  const earth = casts.filter((c) => c.id === SALTED_EARTH);
  const missed = earth.filter(
    (c) =>
      castIn(
        casts,
        [SALT_AND_DARKNESS],
        c.at,
        c.at + SALT_MS + USE_SLACK_MS,
      ) === undefined &&
      c.at + SALT_MS <= input.durationMs &&
      !input.deaths.some((d) => d >= c.at && d <= c.at + SALT_MS),
  );
  const source = "drk/modules/SaltAndDarkness.tsx";
  if (earth.length === 0) return { goals: [], findings: [] };
  const goal: Goal = {
    job: "DRK",
    key: "job.DRK.saltAndDarkness",
    actual: missed.length,
    target: 0,
    unit: "count",
    higherIsBetter: false,
    confidence: "verified",
    source,
  };
  const first = missed[0];
  const last = missed[missed.length - 1];
  if (first === undefined || last === undefined)
    return { goals: [goal], findings: [] };
  return {
    goals: [goal],
    findings: [
      {
        job: "DRK",
        key: "job.DRK.saltAndDarkness",
        severity: missed.length >= 2 ? "major" : "medium",
        confidence: "verified",
        fromMs: first.at,
        toMs: last.at + SALT_MS,
        evidence: missed.map((c) => c.at),
        impact: missed.length,
        params: { missed: missed.length, earth: earth.length },
        source,
      },
    ],
  };
};

// Blood Gauge lost to the cap (drk/modules/BloodGauge.tsx: 50 minor, 100 medium, 200 major); the replay is an estimate.
export const bloodGauge: JobModule = (input) =>
  gaugeWaste(input, {
    job: "DRK",
    key: "job.DRK.bloodGauge",
    gauge: "blood",
    tiers: [
      [50, "minor"],
      [100, "medium"],
      [200, "major"],
    ],
    source: "drk/modules/BloodGauge.tsx",
  });

export const tincture: JobModule = (input) => tinctureGoal(input, "DRK");

export const DRK: JobRules = {
  modules: [darkside, darkArtsLost, saltAndDarkness, bloodGauge, tincture],
  verified: [
    "job.DRK.darkside",
    "job.DRK.saltAndDarkness",
    "job.DRK.bloodGauge",
    "job.DRK.tincture",
  ],
  synced: [
    [darkside, 70],
    [darkArtsLost, 74],
    [saltAndDarkness, 86],
    [bloodGauge, 70],
    [tincture, 70],
  ],
};
