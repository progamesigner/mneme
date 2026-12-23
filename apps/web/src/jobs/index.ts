import { MAX_LEVEL, MIN_LEVEL } from "../level";
import { cyclesKnown, jobKnown } from "../patch";
import type { ReportRow, WindowReport } from "../report";
import { AST } from "./ast";
import { BLM, tincture as blmTincture } from "./blm";
import { BRD } from "./brd";
import { COMMON_RULES } from "./common";
import { interrupts } from "./common/interrupts";
import { swiftcast } from "./common/swiftcast";
import { utilities } from "./common/utilities";
import { DNC } from "./dnc";
import { DRG } from "./drg";
import { DRK } from "./drk";
import {
  type JobModule,
  type JobResult,
  type JobRules,
  jobInput,
  runJob,
} from "./finding";
import { GNB } from "./gnb";
import { MCH } from "./mch";
import { MNK } from "./mnk";
import { NIN } from "./nin";
import { PCT } from "./pct";
import { PLD } from "./pld";
import { RDM } from "./rdm";
import { RPR } from "./rpr";
import { SAM } from "./sam";
import { SCH } from "./sch";
import { SGE } from "./sge";
import { SMN } from "./smn";
import { VPR } from "./vpr";
import { WAR } from "./war";
import { WHM } from "./whm";

// Every combat job's rules, by abbreviation. Each job lives in its own file so jobs can change independently.
export const JOB_RULES: Readonly<Record<string, JobRules>> = {
  PLD,
  WAR,
  DRK,
  GNB,
  WHM,
  SCH,
  AST,
  SGE,
  MNK,
  DRG,
  NIN,
  SAM,
  RPR,
  VPR,
  BRD,
  MCH,
  DNC,
  BLM,
  SMN,
  RDM,
  PCT,
};

// The shared rules that hold at a synced level; the others assume the potencies or skills of level 100.
const SYNCED_COMMON: readonly JobRules[] = [swiftcast, utilities, interrupts];

function modulesFor(
  job: string,
  rules: JobRules,
  window: WindowReport,
  level: number,
): readonly JobModule[] {
  if (level < MAX_LEVEL)
    return [
      ...(rules.synced ?? []).flatMap(([m, from]) =>
        level >= from ? [m] : [],
      ),
      ...SYNCED_COMMON.flatMap((r) => r.modules),
    ];
  const own =
    job === "BLM" && !cyclesKnown(window.patch) ? [blmTincture] : rules.modules;
  return [...own, ...COMMON_RULES.flatMap((r) => r.modules)];
}

// One player's job goals and findings in a window; undefined without rules for the job or for the game version it
// is shown for, below MIN_LEVEL or for a window without a duration.
export function jobResult(
  window: WindowReport,
  row: ReportRow,
): JobResult | undefined {
  const job = row.abbreviation;
  const rules = JOB_RULES[job];
  const level = row.level ?? 0;
  if (rules === undefined || level < MIN_LEVEL || !jobKnown(job, window.patch))
    return undefined;
  const input = jobInput(window, row);
  return input && runJob(modulesFor(job, rules, window, level), input);
}

// Keys matched against real logs for a job: its own and the shared rules'.
export const verifiedKeys = (abbreviation: string): readonly string[] => [
  ...(JOB_RULES[abbreviation]?.verified ?? []),
  ...COMMON_RULES.flatMap((r) => r.verified),
];
