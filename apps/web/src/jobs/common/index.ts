import type { JobRules } from "../finding";
import { aoe } from "./aoe";
import { interrupts } from "./interrupts";
import { overheal } from "./overheal";
import { positionals } from "./positionals";
import { swiftcast } from "./swiftcast";
import { utilities } from "./utilities";

// Rules shared by every job, run after the job's own modules.
export const COMMON_RULES: readonly JobRules[] = [
  aoe,
  swiftcast,
  utilities,
  interrupts,
  positionals,
  overheal,
];
