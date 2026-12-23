import { actionInfo } from "@review/source-act";
import { outside } from "../../cooldowns";
import { timingBefore } from "../../patch";
import type {
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobRules,
  Span,
} from "../finding";

// xivanalysis core Utilities (UtilityActions.tsx: extra uses a cooldown allowed without delaying the next one) and
// DisengageGcds (a ranged GCD used instead of the job's own); job lists from each job's Utilities and its
// LightningShot / Tomahawk module.
const UTILITIES_SOURCE = "core/modules/UtilityActions.tsx";
const DISENGAGE_SOURCE = "core/modules/DisengageGcds.tsx";
const SWIFTCAST = 7561;
const LUCID_DREAMING = 7562;
const LIGHTSPEED = 3606;
const TRIPLECAST = 7421;
const CASTER_TRACKED = [SWIFTCAST, LUCID_DREAMING];
export const TRACKED: Readonly<Record<string, readonly number[]>> = {
  AST: [LIGHTSPEED, SWIFTCAST, LUCID_DREAMING],
  BLM: [SWIFTCAST, TRIPLECAST],
  PCT: CASTER_TRACKED,
  RDM: CASTER_TRACKED,
  SCH: CASTER_TRACKED,
  SGE: CASTER_TRACKED,
  SMN: CASTER_TRACKED,
  WHM: CASTER_TRACKED,
};
// Lightning Shot, Tomahawk; Shield Lob and Unmend are the same pattern for PLD and DRK, which xivanalysis lacks.
export const DISENGAGE: Readonly<Record<string, number>> = {
  GNB: 16143,
  WAR: 46,
  PLD: 24,
  DRK: 3624,
};
// A spare use needs this much room before the next use or the end of the pull (Utilities.forgiveness_ms).
const FORGIVENESS_MS = 800;

export type SpareUse = Readonly<{ from: number; to: number; extra: number }>;

// Where the cooldown could have been used once more without delaying a use that happened (xivanalysis
// getAdditionalUsageData): full charges at the pull start, one charge back per recast; after each use the spare
// charges are available from then (or from the next charge) until the next use minus one recast. Dead time does not
// count as room; downtime does, since utilities are best used there.
export function spareUses(
  times: readonly number[],
  recastMs: number,
  maxCharges: number,
  durationMs: number,
  dead: readonly Span[],
): readonly SpareUse[] {
  const out: SpareUse[] = [];
  const room = (from: number, to: number, current: number) => {
    if (to <= from) return;
    const ms = outside(from, to, dead).reduce((s, [a, b]) => s + b - a, 0);
    if (ms >= FORGIVENESS_MS)
      out.push({ from, to, extra: current + Math.floor(ms / recastMs) });
  };
  let charges = maxCharges;
  let next = Number.POSITIVE_INFINITY;
  let from = 0;
  let current = maxCharges;
  for (const t of [...times].sort((a, b) => a - b)) {
    room(from, t - recastMs, current);
    while (charges < maxCharges && next <= t) {
      charges++;
      next = charges < maxCharges ? next + recastMs : Number.POSITIVE_INFINITY;
    }
    if (charges === maxCharges || charges === 0) next = t + recastMs;
    if (charges > 0) charges--;
    [from, current] = charges > 0 ? [t, charges] : [next, 1];
  }
  room(from, durationMs, current);
  return out;
}

function spare(input: JobInput, job: string): readonly Finding[] {
  return (TRACKED[job] ?? []).flatMap((actionId) => {
    const read = actionInfo(actionId, input.row.level);
    const info =
      read &&
      timingBefore(actionId, read, input.window.patch, input.row.level ?? 100);
    if (info === undefined || info.recastMs <= 0) return [];
    const times =
      input.row.skills.find((s) => !s.pet && s.actionId === actionId)?.times ??
      [];
    const rooms = spareUses(
      times,
      info.recastMs,
      Math.max(1, info.charges),
      input.durationMs,
      input.dead,
    );
    const extra = rooms.reduce((s, r) => s + r.extra, 0);
    const [first] = rooms;
    if (first === undefined) return [];
    return [
      {
        job,
        key: "common.utilities.unused",
        severity: "minor",
        confidence: "estimated",
        fromMs: first.from,
        toMs: first.to,
        evidence: rooms.map((r) => r.from),
        impact: extra,
        params: { actionId, extra, uses: times.length },
        source: UTILITIES_SOURCE,
      } satisfies Finding,
    ];
  });
}

// Deviation: only casts over active time count; a ranged GCD in downtime or after death is what to do there.
function disengage(input: JobInput, job: string) {
  const actionId = DISENGAGE[job];
  if (actionId === undefined) return NONE;
  const times = (
    input.row.skills.find((s) => !s.pet && s.actionId === actionId)?.times ?? []
  )
    .filter((t) => input.active.some(([a, b]) => a <= t && t < b))
    .toSorted((a, b) => a - b);
  const goal: Goal = {
    job,
    key: "common.utilities.disengage",
    actual: times.length,
    target: 0,
    unit: "count",
    higherIsBetter: false,
    confidence: "estimated",
    source: DISENGAGE_SOURCE,
  };
  const [first] = times;
  const last = times.at(-1);
  if (first === undefined || last === undefined)
    return { goals: [goal], findings: [] };
  return {
    goals: [goal],
    findings: [
      {
        job,
        key: "common.utilities.disengage",
        severity: "minor",
        confidence: "estimated",
        fromMs: first,
        toMs: last,
        evidence: times,
        impact: times.length,
        params: { actionId, count: times.length },
        source: DISENGAGE_SOURCE,
      } satisfies Finding,
    ],
  };
}

const NONE = {
  goals: [] as readonly Goal[],
  findings: [] as readonly Finding[],
};

export const utilitiesUse: JobModule = (input) => {
  const job = input.row.abbreviation;
  const ranged = disengage(input, job);
  return {
    goals: ranged.goals,
    findings: [...spare(input, job), ...ranged.findings],
  };
};

export const utilities: JobRules = {
  modules: [utilitiesUse],
  verified: ["common.utilities.unused", "common.utilities.disengage"],
};
