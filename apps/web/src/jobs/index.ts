import type { ReportRow, WindowReport } from "../report";
import { AST } from "./ast";
import { BLM } from "./blm";
import { BRD } from "./brd";
import { COMMON_RULES } from "./common";
import { DNC } from "./dnc";
import { DRG } from "./drg";
import { DRK } from "./drk";
import { type JobResult, type JobRules, jobInput, runJob } from "./finding";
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

// One player's job goals and findings in a window; undefined without rules for the job, below level 100
// (rules are level-cap) or for a window without a duration.
export function jobResult(
  window: WindowReport,
  row: ReportRow,
): JobResult | undefined {
  const rules = JOB_RULES[row.abbreviation];
  if (rules === undefined || (row.level ?? 0) < 100) return undefined;
  const input = jobInput(window, row);
  return (
    input &&
    runJob([...rules.modules, ...COMMON_RULES.flatMap((r) => r.modules)], input)
  );
}

// Keys matched against real logs for a job: its own and the shared rules'.
export const verifiedKeys = (abbreviation: string): readonly string[] => [
  ...(JOB_RULES[abbreviation]?.verified ?? []),
  ...COMMON_RULES.flatMap((r) => r.verified),
];
