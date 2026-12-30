import { type Ids, jobRules, rulesOf } from "./kit";
import { chain, gaugeWaste } from "./rules";
import { tinctureOf } from "./tincture";

// No Mercy windows live in rotation/jobs.ts. Not ported: SonicBreak (needs the DoT's damage ticks on the enemy, which
// the log summary does not keep).
const r = rulesOf("GNB");
const COMBO_STARTERS = [16137, 16139, 16145];
const GNASHING_GCDS = [16146, 16147, 16150];
const REIGN = [36937, 36938, 36939];
const chainOf = (own: Ids, gcds: Ids, other: Ids) => ({
  own,
  gcds,
  breakers: [...COMBO_STARTERS, ...other],
});
const GNASHING = [...GNASHING_GCDS, 16156, 16157, 16158];

export const gnashingFang = chain(
  r("gnashingFang", "GnashingFang.tsx"),
  chainOf(GNASHING, GNASHING_GCDS, REIGN),
);
export const lionHeart = chain(
  r("lionHeart", "Lionheart.tsx"),
  chainOf(REIGN, REIGN, GNASHING),
);
// Cartridges lost to the cap; the replay is an estimate.
export const ammo = gaugeWaste(
  r("ammo", "Ammo.tsx", "estimated"),
  "cartridge",
  [
    [1, "medium"],
    [3, "major"],
  ],
);
export const tincture = tinctureOf("GNB");

export const GNB = jobRules(
  "GNB",
  [[gnashingFang, 70], [lionHeart], [ammo, 70], [tincture, 70]],
  "ammo gnashingFang lionHeart tincture",
);
