import type { JobModule, JobRules } from "./finding";
import { tinctureGoal } from "./tincture";
// Core Tincture only observes uses; it has no potion-usage evaluation.
export const tincture: JobModule = (input) => tinctureGoal(input, "PCT");
export const PCT: JobRules = {
  modules: [tincture],
  verified: ["job.PCT.tincture"],
  synced: [[tincture, 70]],
};
