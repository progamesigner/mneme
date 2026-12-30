import { outside } from "../spans";
import type { JobModule } from "./finding";
import {
  castIn,
  castsOf,
  diedIn,
  jobRules,
  NONE,
  rulesOf,
  tier,
  timesOf,
  USE_SLACK_MS,
} from "./kit";
import { gaugeTrack, gaugeWaste, unspent, uptime } from "./rules";
import { tinctureOf } from "./tincture";

// Blood Weapon, Delirium and Esteem windows live in rotation/jobs.ts. Not ported: MPUsage (MP is read only on casts, so
// MP lost to the cap cannot be rebuilt).
const r = rulesOf("DRK");

// Darkside is not a status in these logs (no 26 line carries it), so the time left is replayed from the player's
// Edge and Flood of Shadow casts (+30 s each, at most 60 s; the timer gauge in job-gauges.ts). The replay starts at the
// first cast, so an opener before it, or Darkside carried in from before the pull, is not counted: that is
// xivanalysis' 2.5 s forgiveness and more.
export const darkside = uptime(r("darkside", "Darkside.tsx", "estimated"), {
  up: (i) => {
    const track = gaugeTrack(i, "darkside");
    return track && outside(0, i.durationMs, track.down);
  },
  target: 99,
  fullOver: "pull",
});

const DARK_ARTS = 3034;
const EDGE_AND_FLOOD = [16469, 16470];
const THE_BLACKEST_NIGHT = 7393;
// A Dark Arts (from The Blackest Night breaking) not spent on Flood or Edge of Shadow: overwritten by another break,
// or timed out. Death and the window's end are not counted. xivanalysis also counts a shield that did not break;
// the log has no remaining shield, so that case is not checked.
// Some logs carry no Dark Arts status at all (the 3.0.3.7 log of a level-100 DRK has none after five Blackest Night
// casts): then there is nothing to check and the finding says what is missing instead of reporting zero.
const arts = r("darkArtsLost", "DarkArtsLost.tsx");
export const darkArtsLost: JobModule = (i) => {
  if (!i.row.statusEvents.some((e) => e.self && e.effectId === DARK_ARTS)) {
    const shields = timesOf(i, [THE_BLACKEST_NIGHT]);
    return {
      goals: [],
      findings: arts.moments(
        "minor",
        shields,
        { blackestNight: shields.length },
        { confidence: "missing", impact: 0 },
      ),
    };
  }
  const lost = unspent(i, DARK_ARTS, EDGE_AND_FLOOD);
  return {
    goals: [arts.limit(lost.length)],
    findings: lost.map(({ from, to, end }) =>
      // One free Edge of Shadow.
      arts.finding("medium", [from, to], 1, {
        overwritten: end === "overwritten" ? 1 : 0,
      }),
    ),
  };
};

const SALTED_EARTH = 3639;
const SALT_AND_DARKNESS = 25755;
// Salted Earth's ground effect and the window to use Salt and Darkness.
const SALT_MS = 15000;
// A Salted Earth with no Salt and Darkness within its 15 s. Not counted when the player died or the window ended
// before the 15 s were over (the chance was cut off). xivanalysis' second check (a use that hit nothing) needs
// the damage lines and is not ported.
const salt = r("saltAndDarkness", "SaltAndDarkness.tsx");
export const saltAndDarkness: JobModule = (i) => {
  const earth = castsOf(i, [SALTED_EARTH]).map((c) => c.at);
  if (!earth.length) return NONE;
  const missed = earth.filter(
    (at) =>
      at + SALT_MS <= i.durationMs &&
      !castIn(i, [SALT_AND_DARKNESS], at, at + SALT_MS + USE_SLACK_MS) &&
      !diedIn(i, at, at + SALT_MS),
  );
  return {
    goals: [salt.limit(missed.length)],
    findings: salt.moments(
      tier(missed.length, 1, 2),
      missed,
      { missed: missed.length, earth: earth.length },
      { toMs: (missed.at(-1) ?? 0) + SALT_MS },
    ),
  };
};

// Blood Gauge lost to the cap; the replay is an estimate.
export const bloodGauge = gaugeWaste(
  r("bloodGauge", "BloodGauge.tsx", "estimated"),
  "blood",
  [
    [50, "minor"],
    [100, "medium"],
    [200, "major"],
  ],
);
export const tincture = tinctureOf("DRK");

export const DRK = jobRules(
  "DRK",
  [
    [darkside, 70],
    [darkArtsLost, 74],
    [saltAndDarkness, 86],
    [bloodGauge, 70],
    [tincture, 70],
  ],
  "darkside darkArtsLost saltAndDarkness bloodGauge tincture",
);
