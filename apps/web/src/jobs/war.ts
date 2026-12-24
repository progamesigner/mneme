import { jobRules, rulesOf } from "./kit";
import { gaugeWaste, uptime } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("WAR");

// Surging Tempest: uptime target 90%; over active time, not the whole pull. Deviation: xivanalysis counts the opener
// before the first Storm's Eye. The buff cannot exist before the third GCD (Heavy Swing, Maim, Storm's Eye).
export const surgingTempest = uptime(
  r("surgingTempest", "SurgingTempest.tsx"),
  { up: [2677], target: 90, openerGcds: 3 },
);
// Beast Gauge lost to the cap; the replay is an estimate.
export const beastGauge = gaugeWaste(
  r("beastGauge", "Gauge.tsx", "estimated"),
  "beast",
  [
    [20, "minor"],
    [50, "major"],
  ],
);
export const tincture = tinctureOf("WAR");

export const WAR = jobRules(
  "WAR",
  [
    [surgingTempest, 70],
    [beastGauge, 70],
    [tincture, 70],
  ],
  "surgingTempest beastGauge tincture",
);
