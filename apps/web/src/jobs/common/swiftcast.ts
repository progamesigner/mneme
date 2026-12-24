import type { Finding, JobInput, JobModule, JobRules } from "../finding";
import {
  activeIn,
  type Cast,
  castsOf,
  type Ids,
  NONE,
  rule,
  statusSpans,
} from "../kit";
import { CAST_TIME_ACTIONS } from "./swiftcast-data";

// xivanalysis core Swiftcast (BuffWindow over the Swiftcast status, SAME-TIMESTAMP end) with the job overrides of
// AST BLM PCT RDM SCH SGE SMN WHM. Every status window should hold at least one spell that has a cast time.
const SOURCE = "core/modules/Swiftcast.tsx";
const JOBS = ["AST", "BLM", "PCT", "RDM", "SCH", "SGE", "SMN", "WHM"];
const SWIFTCAST = 167;
// Statuses that already made a spell instant, so it did not use Swiftcast: all of the job's spells or only these.
const INSTANT: Readonly<
  Record<string, readonly (readonly [status: number, spells?: Ids])[]>
> = {
  RDM: [[1249], [1238, [25855, 25856, 16526]]], // Dualcast, Acceleration
  PCT: [[3679, [34688]]], // Rainbow Bright: Rainbow Drip
};
// Spells too short to spend Swiftcast on (rdm/modules/Swiftcast.tsx).
const TOO_SHORT: Readonly<Record<string, Ids>> = {
  RDM: [7503, 7524, 37004, 16524, 16525, 7510, 7511],
};

// The player has the status just before the cast: it began earlier and ends at or after it (removals are stamped at the
// consuming cast's own ms, after the cast line).
const alreadyInstant = (i: JobInput, { id, at }: Cast) =>
  INSTANT[i.row.abbreviation]?.some(
    ([status, spells]) =>
      (!spells || spells.includes(id)) &&
      statusSpans(i, status).some(([a, b]) => a < at && at <= b),
  );

// Deviation from xivanalysis: an unused Swiftcast is also excused when the player could not act for a GCD inside it
// (dead, or the whole window in downtime), not only at the end of the pull.
export const swiftcastUse: JobModule = (i) => {
  const job = i.row.abbreviation;
  const windows = statusSpans(i, SWIFTCAST);
  if (!JOBS.includes(job) || !windows.length) return NONE;
  const of = (name: string) => rule(job, `common.swiftcast.${name}`, SOURCE);
  const casts = castsOf(i).filter((c) => CAST_TIME_ACTIONS.has(c.id));
  const findings = windows.flatMap(([from, end]): Finding[] => {
    const span = [from, Math.min(end, i.durationMs)] as const;
    const used = casts.find(
      (c) => from <= c.at && c.at <= end && !alreadyInstant(i, c),
    );
    if (used)
      return TOO_SHORT[job]?.includes(used.id)
        ? [
            of("badSpell").finding(
              "medium",
              span,
              1,
              { actionId: used.id },
              { evidence: [used.at] },
            ),
          ]
        : [];
    const excused =
      i.durationMs - from <= i.gcdMs || activeIn(i, ...span) < i.gcdMs;
    return excused ? [] : [of("unused").finding("major", span, 1, {})];
  });
  return {
    goals: [
      of("use").percent(windows.length - findings.length, windows.length),
    ],
    findings,
  };
};

// badSpell has no case in the three real logs (no RDM Swiftcast on a short spell); synthetic tests only.
export const swiftcast: JobRules = {
  modules: [swiftcastUse],
  verified: ["common.swiftcast.use", "common.swiftcast.unused"],
};
