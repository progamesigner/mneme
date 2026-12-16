import type {
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobRules,
  Span,
} from "../finding";
import { CAST_TIME_ACTIONS } from "./swiftcast-data";

// xivanalysis core Swiftcast (BuffWindow over the Swiftcast status, SAME-TIMESTAMP end) with the job overrides of
// AST BLM PCT RDM SCH SGE SMN WHM. Every status window should hold at least one spell that has a cast time.
const SOURCE = "core/modules/Swiftcast.tsx";
const JOBS = new Set(["AST", "BLM", "PCT", "RDM", "SCH", "SGE", "SMN", "WHM"]);
const SWIFTCAST = 167;
const DUALCAST = 1249;
const ACCELERATION = 1238;
const RAINBOW_BRIGHT = 3679;
const RAINBOW_DRIP = 34688;
// RDM (rdm/modules/Swiftcast.tsx): Acceleration only makes these instant; Swiftcast on the short spells wastes it.
const ACCELERATED = new Set([25855, 25856, 16526]);
const SHORT_SPELLS = new Set([7503, 7524, 37004, 16524, 16525, 7510, 7511]);

const NONE = { goals: [], findings: [] };

// The player has the status just before t: it began earlier and ends at or after t (removals are stamped at the
// consuming cast's own ms, after the cast line).
const hasBefore = (input: JobInput, id: number, t: number) =>
  input.row.effects.some(
    (e) => e.effectId === id && e.spans.some(([a, b]) => a < t && t <= b),
  );

// Spells under the status that the job's override leaves out because something else made them instant.
function considered(input: JobInput, job: string, id: number, t: number) {
  if (job === "RDM")
    return !(
      hasBefore(input, DUALCAST, t) ||
      (ACCELERATED.has(id) && hasBefore(input, ACCELERATION, t))
    );
  if (job === "PCT" && id === RAINBOW_DRIP)
    return !hasBefore(input, RAINBOW_BRIGHT, t);
  return true;
}

const overlap = (spans: readonly Span[], from: number, to: number) =>
  spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
    0,
  );

// Deviation from xivanalysis: an unused Swiftcast is also excused when the player could not act for a GCD inside it
// (dead, or the whole window in downtime), not only at the end of the pull.
export const swiftcastUse: JobModule = (input) => {
  const job = input.row.abbreviation;
  if (!JOBS.has(job)) return NONE;
  const windows = input.row.effects
    .filter((e) => e.effectId === SWIFTCAST)
    .flatMap((e) => e.spans)
    .toSorted((a, b) => a[0] - b[0]);
  if (windows.length === 0) return NONE;
  const casts = input.row.skills
    .filter((s) => !s.pet && CAST_TIME_ACTIONS.has(s.actionId))
    .flatMap((s) => s.times.map((t) => ({ t, id: s.actionId })))
    .toSorted((a, b) => a.t - b.t);
  const findings: Finding[] = [];
  let good = 0;
  for (const [from, end] of windows) {
    const used = casts.filter(
      (c) => from <= c.t && c.t <= end && considered(input, job, c.id, c.t),
    );
    const to = Math.min(end, input.durationMs);
    const first = used[0];
    const base = {
      job,
      severity: "major",
      confidence: "verified",
      fromMs: from,
      toMs: to,
      impact: 1,
      source: SOURCE,
    } as const;
    if (first === undefined) {
      const atEnd = input.durationMs - from <= input.gcdMs;
      if (atEnd || overlap(input.active, from, to) < input.gcdMs) good++;
      else
        findings.push({
          ...base,
          key: "common.swiftcast.unused",
          evidence: [from],
          params: {},
        });
    } else if (job === "RDM" && SHORT_SPELLS.has(first.id))
      findings.push({
        ...base,
        key: "common.swiftcast.badSpell",
        severity: "medium",
        evidence: [first.t],
        params: { actionId: first.id },
      });
    else good++;
  }
  const goal: Goal = {
    job,
    key: "common.swiftcast.use",
    actual: (good / windows.length) * 100,
    target: 100,
    unit: "percent",
    higherIsBetter: true,
    confidence: "verified",
    source: SOURCE,
  };
  return { goals: [goal], findings };
};

// badSpell has no case in the three real logs (no RDM Swiftcast on a short spell); synthetic tests only.
export const swiftcast: JobRules = {
  modules: [swiftcastUse],
  verified: ["common.swiftcast.use", "common.swiftcast.unused"],
};
