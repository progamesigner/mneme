import type { JobModule, JobRules } from "./finding";
import { gaugeWaste } from "./tank-common";
import { tinctureGoal } from "./tincture";
import { uptimeAfterOpener } from "./uptime";

// WAR: Surging Tempest (war/modules/SurgingTempest.tsx): uptime target 90%; over active time, not the whole pull.
// Deviation: xivanalysis counts the opener before the first Storm's Eye. The buff cannot exist before the third
// GCD (Heavy Swing, Maim, Storm's Eye), so up to three GCDs before its first appearance are not counted; the
// number over the whole pull is in the finding's uptimeFull.
export const OPENER_GCDS = 3;
export const surgingTempest: JobModule = (input) =>
  uptimeAfterOpener(input, OPENER_GCDS * input.gcdMs, {
    job: "WAR",
    key: "job.WAR.surgingTempest",
    statuses: [2677],
    target: 90,
    source: "war/modules/SurgingTempest.tsx",
  });

// Beast Gauge lost to the cap (war/modules/Gauge.tsx: 20 minor, 50 major); the replay is an estimate.
export const beastGauge: JobModule = (input) =>
  gaugeWaste(input, {
    job: "WAR",
    key: "job.WAR.beastGauge",
    gauge: "beast",
    tiers: [
      [20, "minor"],
      [50, "major"],
    ],
    source: "war/modules/Gauge.tsx",
  });

export const tincture: JobModule = (input) => tinctureGoal(input, "WAR");

export const WAR: JobRules = {
  modules: [surgingTempest, beastGauge, tincture],
  verified: [
    "job.WAR.surgingTempest",
    "job.WAR.beastGauge",
    "job.WAR.tincture",
  ],
  synced: [
    [surgingTempest, 70],
    [beastGauge, 70],
    [tincture, 70],
  ],
};
