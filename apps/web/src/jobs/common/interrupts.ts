import type { JobModule, JobRules } from "../finding";
import { activeAt, castsOf, NONE, rule, sum, tier } from "../kit";

const SOURCE = "core/modules/AlwaysBeCasting/Interrupts.tsx";
const CANCELS = "common.interrupts.cancels";
const CANCELLED = "common.interrupts.cancelled";
// xivanalysis severity tiers: 2 cancelled casts are medium, 5 major; one is tolerated.
const MEDIUM_AT = 2;
const MAJOR_AT = 5;
// Jobs whose xivanalysis Interrupts override carries its own advice; BLU has none here.
const OWN_ADVICE = ["WHM", "SGE", "RDM", "SAM"];

// Cancelled casts (23 lines) of the player inside the active time. Applies to a player who has a cast-time action
// with a logged cast bar or a cancel; a cancel while dead or in downtime is not counted (the player could not act on it).
const cancelledCasts: JobModule = (i) => {
  const { abbreviation: job, cancels: all } = i.row;
  if (!all.length && !castsOf(i).some((c) => c.castMs > 0)) return NONE;
  const cancels = all.filter((c) => activeAt(i, c.offsetMs));
  const count = cancels.length;
  const missedMs = sum(cancels, (c) => c.missedMs);
  const key = `${CANCELLED}${OWN_ADVICE.includes(job) ? job : ""}`;
  return {
    goals: [rule(job, CANCELS, SOURCE).limit(count, MEDIUM_AT - 1)],
    findings:
      count < MEDIUM_AT
        ? []
        : rule(job, key, SOURCE).moments(
            tier(count, MEDIUM_AT, MAJOR_AT),
            cancels.map((c) => c.offsetMs),
            { count, missedMs },
            { impact: missedMs },
          ),
  };
};

export const interrupts: JobRules = {
  modules: [cancelledCasts],
  verified: [CANCELS, ...["", ...OWN_ADVICE].map((job) => CANCELLED + job)],
};
