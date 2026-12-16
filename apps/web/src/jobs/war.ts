import type { JobModule, JobRules } from "./finding";
import { buffUptime } from "./uptime";

// WAR: Surging Tempest (war/modules/SurgingTempest.tsx): uptime target 90%; over active time, not the whole pull.
export const surgingTempest: JobModule = (input) =>
  buffUptime(input, {
    job: "WAR",
    key: "job.WAR.surgingTempest",
    statuses: [2677],
    target: 90,
    source: "war/modules/SurgingTempest.tsx",
  });

export const WAR: JobRules = { modules: [surgingTempest], verified: [] };
