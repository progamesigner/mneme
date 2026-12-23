import type { JobRules } from "./finding";
import { driftOf } from "./ranged";

// BRD: Empyreal Arrow drift (brd/modules/DriftingEa.tsx: 15 s cooldown, 2 s buffer, 4 s after a downtime over 15 s).
// Not ported: Coda, Repertoire, SoulVoice (random or log-hidden gauge), the burst windows (rotation/jobs.ts) and the
// Tincture table (rotation/jobs.ts).
export const driftingEa = (input: Parameters<typeof driftOf>[0]) =>
  driftOf(input, {
    job: "BRD",
    key: "job.BRD.driftingEa",
    ids: [3558],
    cooldownMs: 15000,
    bufferMs: 2000,
    reopenerMs: 4000,
    minDowntimeMs: 15000,
    source: "brd/modules/DriftingEa.tsx",
  });

export const BRD: JobRules = {
  modules: [driftingEa],
  verified: [],
  synced: [[driftingEa, 70]],
};
