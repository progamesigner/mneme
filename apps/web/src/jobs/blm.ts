import {
  B1,
  B2,
  B3,
  B4,
  blmCycles,
  blmReplay,
  F4,
  FIRE,
  FLARE_STAR,
  FREEZE,
  HIGH_B2,
  MANAFONT,
  PARADOX,
  RESTART,
  TRANSPOSE,
  UMBRAL_SOUL,
} from "../rotation/blm";
import type { Finding, JobInput, JobModule } from "./finding";
import {
  activeAll,
  activeAt,
  activeIn,
  type Cast,
  castsOf,
  diedIn,
  has,
  jobRules,
  NONE,
  rulesOf,
} from "./kit";
import { misuse } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("BLM");
const watchdog = (name: string) => r(name, "RotationWatchdog.tsx", "estimated");

const ASKED = ["fire4", "despair", "flareStar"] as const;
// Report every measurable loss, not only the highest-priority cycle error, which would hide the others.
export const rotation: JobModule = (i) => {
  const { skills, statusEvents } = i.row;
  const judged = blmCycles(
    skills,
    statusEvents,
    i.deaths,
    i.downtime,
    i.durationMs,
  ).filter((c) => activeAt(i, c.end) && !diedIn(i, c.start, c.end));
  const findings: Finding[] = [];
  const goals = ASKED.flatMap((name) => {
    const rule = watchdog(name);
    let actual = 0;
    let target = 0;
    for (const { start, end, [name]: n } of judged) {
      if (n.expected === undefined) continue;
      actual += n.actual;
      target += n.expected;
      const count = n.expected - n.actual;
      if (count > 0)
        findings.push(rule.finding("medium", [start, end], count, { count }));
    }
    return target ? [rule.goal(actual, target)] : [];
  });
  return { goals, findings };
};

// A 5+7 opener: five Fire IV, Manafont, seven more with both Flare Stars and no Paradox, without a stop until the first
// cast that leaves the fire phase; returns that cast.
function fiveSevenEnd(i: JobInput): Cast | undefined {
  const own = castsOf(i);
  const end = own.find((c) => RESTART.includes(c.id));
  if (!end) return undefined;
  const opening = own.slice(0, own.indexOf(end));
  const font = opening.findIndex((c) => c.id === MANAFONT);
  const count = (list: readonly Cast[], id: number) =>
    list.filter((c) => c.id === id).length;
  const before = opening.slice(0, Math.max(0, font));
  const after = opening.slice(font + 1);
  return font >= 0 &&
    (own[0]?.at ?? Infinity) <= i.gcdMs &&
    count(before, F4) === 5 &&
    count(after, F4) === 7 &&
    count(opening, FLARE_STAR) === 2 &&
    count(after, PARADOX) === 0 &&
    !diedIn(i, -Infinity, end.at) &&
    activeAll(i, 0, end.at) &&
    activeAt(i, end.at)
    ? end
    : undefined;
}

const over = r("paradox", "Gauge.tsx", "estimated");
// A Paradox given while the last one was still unused, with a GCD of time to use it.
export const paradox: JobModule = (i) => {
  const { skills, statusEvents } = i.row;
  // Unlike xivanalysis, exempt the first overwrite only for an observed 5+7 opener.
  const exempt = fiveSevenEnd(i)?.at;
  const findings: Finding[] = [];
  let readyAt: number | undefined;
  for (const { at, cast, grants } of blmReplay(
    skills,
    statusEvents,
    i.deaths,
    i.durationMs,
    false,
  ).moments) {
    if (!cast || cast.id === PARADOX) readyAt = undefined;
    if (!grants) continue;
    if (
      readyAt !== undefined &&
      activeAt(i, at) &&
      activeIn(i, readyAt, at) >= i.gcdMs &&
      at !== exempt
    )
      findings.push(over.finding("major", [at, at], 1, { count: 1 }));
    readyAt = at;
  }
  return { goals: [over.limit(findings.length)], findings };
};

export const umbralSoul = misuse(
  r("umbralSoul", "RotationWatchdog/UptimeSoulsEvaluator.tsx", "estimated"),
  [UMBRAL_SOUL],
  "medium",
);

const LEY_LINES = 737;
const CIRCLE_OF_POWER = 738;
const lines = r("leylines", "Leylines.tsx");
export const leylines: JobModule = (i) => {
  const all = castsOf(i).filter(
    (c) => c.gcd && activeAt(i, c.start) && has(i, LEY_LINES, c.start),
  );
  if (!all.length) return NONE;
  const lost = all.filter((c) => !has(i, CIRCLE_OF_POWER, c.start));
  return {
    goals: [lines.percent(all.length - lost.length, all.length)],
    findings: lost.map((c) =>
      lines.finding("medium", [c.start, c.at], 1, { count: 1 }),
    ),
  };
};

const TO_ICE = [B1, B3, B4, FREEZE, B2, HIGH_B2, UMBRAL_SOUL];
const hot = r("hotBlizzard3", "HotBlizzard3Info.tsx", "estimated");
// Thunder's bespoke suggestions are disabled in 7.2+; shared DoT analysis owns its coverage.
export const hotBlizzard3: JobModule = (i) => {
  let fire = false;
  let count = 0;
  for (const { id, at } of castsOf(i)) {
    if (id === B3 && fire && activeAt(i, at)) count++;
    if (FIRE.includes(id) || id === MANAFONT) fire = true;
    else if (TO_ICE.includes(id)) fire = false;
    else if (id === TRANSPOSE) fire = !fire;
  }
  return { goals: [hot.limit(count, count)], findings: [] };
};
export const tincture = tinctureOf("BLM");

export const BLM = jobRules(
  "BLM",
  [
    [rotation],
    [paradox],
    [umbralSoul],
    [leylines],
    [hotBlizzard3],
    [tincture, 70],
  ],
  "fire4 despair flareStar paradox umbralSoul leylines hotBlizzard3 tincture",
);
