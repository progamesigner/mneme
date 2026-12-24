import { actionInfo } from "@review/source-act";
import { timingAt } from "../../patch";
import { lengthOf, outside } from "../../spans";
import type { Finding, JobInput, JobModule, JobRules, Span } from "../finding";
import { activeAt, type Ids, rule, sum, timesOf } from "../kit";

// xivanalysis core Utilities (UtilityActions.tsx: extra uses a cooldown allowed without delaying the next one) and
// DisengageGcds (a ranged GCD used instead of the job's own); job lists from each job's Utilities and its
// LightningShot / Tomahawk module.
const SWIFTCAST = 7561;
const LUCID_DREAMING = 7562;
const LIGHTSPEED = 3606;
const TRIPLECAST = 7421;
const CASTER_TRACKED = [SWIFTCAST, LUCID_DREAMING];
export const TRACKED: Readonly<Record<string, Ids>> = {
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
  let charges = maxCharges;
  let next = Infinity;
  let from = 0;
  let current = maxCharges;
  const room = (to: number) => {
    const ms = lengthOf(outside(from, to, dead));
    if (ms >= FORGIVENESS_MS)
      out.push({ from, to, extra: current + Math.floor(ms / recastMs) });
  };
  for (const t of times.toSorted((a, b) => a - b)) {
    room(t - recastMs);
    for (; charges < maxCharges && next <= t; charges++) next += recastMs;
    if (charges === maxCharges || charges === 0) next = t + recastMs;
    if (charges > 0) charges--;
    [from, current] = charges > 0 ? [t, charges] : [next, 1];
  }
  room(durationMs);
  return out;
}

function spare(i: JobInput, actionId: number): Finding[] {
  const { level = 100, abbreviation: job } = i.row;
  const read = actionInfo(actionId, i.row.level);
  if (!read) return [];
  const info = { ...read, ...timingAt(actionId, i.window.patch, level) };
  if (info.recastMs <= 0) return [];
  const uses = timesOf(i, [actionId]);
  const rooms = spareUses(
    uses,
    info.recastMs,
    Math.max(1, info.charges),
    i.durationMs,
    i.dead,
  );
  const extra = sum(rooms, (r) => r.extra);
  return rule(
    job,
    "common.utilities.unused",
    "core/modules/UtilityActions.tsx",
    "estimated",
  ).moments(
    "minor",
    rooms.map((r) => r.from),
    { actionId, extra, uses: uses.length },
    { toMs: rooms[0]?.to ?? 0, impact: extra },
  );
}

export const utilitiesUse: JobModule = (i) => {
  const job = i.row.abbreviation;
  const findings = (TRACKED[job] ?? []).flatMap((id) => spare(i, id));
  const actionId = DISENGAGE[job];
  if (actionId === undefined) return { goals: [], findings };
  // Deviation: only casts over active time count; a ranged GCD in downtime or after death is what to do there.
  const ranged = timesOf(i, [actionId]).filter((t) => activeAt(i, t));
  const { limit, moments } = rule(
    job,
    "common.utilities.disengage",
    "core/modules/DisengageGcds.tsx",
    "estimated",
  );
  const params = { actionId, count: ranged.length };
  return {
    goals: [limit(ranged.length)],
    findings: [...findings, ...moments("minor", ranged, params)],
  };
};

export const utilities: JobRules = {
  modules: [utilitiesUse],
  verified: ["common.utilities.unused", "common.utilities.disengage"],
};
