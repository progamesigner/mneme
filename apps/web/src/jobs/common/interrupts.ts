import type { Finding, JobInput, JobResult, JobRules } from "../finding";

// Shared rule for every job (xivanalysis core modules), keys common.interrupts.*; each module returns nothing for jobs it
// does not apply to. See docs/architecture.md "xivanalysis 模組盤點" 共通類別.

const SOURCE = "core/modules/AlwaysBeCasting/Interrupts.tsx";
// xivanalysis severity tiers: 2 cancelled casts are medium, 5 major; one is tolerated.
const MEDIUM_AT = 2;
const MAJOR_AT = 5;
// Jobs whose xivanalysis Interrupts override carries its own advice (WHM, SGE, RDM, SAM); BLU has none here.
const OWN_ADVICE: ReadonlySet<string> = new Set(["WHM", "SGE", "RDM", "SAM"]);

// Cancelled casts (23 lines) of the player inside the active time. Applies to a player who has a cast-time action
// with a logged cast bar or a cancel; a cancel while dead or in downtime is not counted (the player could not act on it).
function cancelledCasts(input: JobInput): JobResult {
  const { row } = input;
  const job = row.abbreviation;
  const cancels = row.cancels.filter((c) =>
    input.active.some(([a, b]) => c.offsetMs >= a && c.offsetMs < b),
  );
  const casts =
    row.cancels.length > 0 ||
    row.skills.some((s) => !s.pet && s.castMs.some((ms) => ms > 0));
  if (!casts) return { goals: [], findings: [] };
  const goals = [
    {
      job,
      key: "common.interrupts.cancels",
      actual: cancels.length,
      // One is tolerated, as in xivanalysis (first tier at 2).
      target: MEDIUM_AT - 1,
      unit: "count" as const,
      higherIsBetter: false,
      confidence: "verified" as const,
      source: SOURCE,
    },
  ];
  if (cancels.length < MEDIUM_AT) return { goals, findings: [] };
  const missedMs = cancels.reduce((sum, c) => sum + c.missedMs, 0);
  const first = cancels[0]?.offsetMs ?? 0;
  const last = cancels.at(-1)?.offsetMs ?? first;
  const finding: Finding = {
    job,
    key: `common.interrupts.cancelled${OWN_ADVICE.has(job) ? job : ""}`,
    severity: cancels.length >= MAJOR_AT ? "major" : "medium",
    confidence: "verified",
    fromMs: first,
    toMs: last,
    evidence: cancels.map((c) => c.offsetMs),
    impact: missedMs,
    params: { count: cancels.length, missedMs },
    source: SOURCE,
  };
  return { goals, findings: [finding] };
}

export const interrupts: JobRules = {
  modules: [cancelledCasts],
  verified: [
    "common.interrupts.cancels",
    "common.interrupts.cancelled",
    "common.interrupts.cancelledWHM",
    "common.interrupts.cancelledSGE",
    "common.interrupts.cancelledRDM",
    "common.interrupts.cancelledSAM",
  ],
};
