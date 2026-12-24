import type { JobModule } from "./finding";
import { castsOf, has, jobRules, rulesOf, tier } from "./kit";
import { uptime } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("DRG");

// Buffs.tsx checklist: Power Surge uptime, from the second GCD of the opener. xivanalysis leaves the Rule target at the
// default 95%; we measure over active time.
export const powerSurge = uptime(r("powerSurge", "Buffs.tsx"), {
  up: [2720],
  target: 95,
  openerGcds: 2,
});

const LIFE_SURGE = 116;
const COERTHAN_TORMENT = 16477;
const MIN_COT_HITS = 3;
// xivanalysis drg/modules/Buffs.tsx BAD_LIFE_SURGE_CONSUMERS: True Thrust, Raiden Thrust, Vorpal Thrust, Lance Barrage,
// Disembowel, Spiral Blow, Piercing Talon, Doom Spike, Sonic Thrust.
const BAD_CONSUMERS = [75, 16479, 78, 36954, 87, 36955, 90, 86, 7397];

// Buffs.tsx Life Surge suggestion: a GCD under Life Surge that is on the bad list, or Coerthan Torment with fewer than
// three targets hit. The count tiers (1 minor, 2 medium, 4 major) are xivanalysis's.
const surge = r("lifeSurge", "Buffs.tsx");
export const lifeSurge: JobModule = (i) => {
  const bad = castsOf(i, [...BAD_CONSUMERS, COERTHAN_TORMENT])
    .filter(
      (c) =>
        c.gcd &&
        has(i, LIFE_SURGE, c.at) &&
        (c.id !== COERTHAN_TORMENT ||
          (c.enemies.length > 0 && c.enemies.length < MIN_COT_HITS)),
    )
    .map((c) => c.at);
  return {
    goals: [surge.limit(bad.length)],
    findings: surge.moments(tier(bad.length, 2, 4), bad, { bad: bad.length }),
  };
};
export const tincture = tinctureOf("DRG");

export const DRG = jobRules(
  "DRG",
  [
    [powerSurge, 70],
    // Sonic Thrust, a bad use at level 100, is the best area skill until Coerthan Torment.
    [lifeSurge, 72],
    [tincture, 70],
  ],
  "powerSurge lifeSurge tincture",
);
