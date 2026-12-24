import {
  GAUGE_CHANGES,
  GAUGE_LEVELS,
  JOB_GAUGES,
  type JobGauges,
} from "./gauge-data";
import {
  type GaugeGain,
  type GaugeSpec,
  type GaugeTrack,
  simulateGauges,
} from "./gauges";
import { MAX_LEVEL, MIN_LEVEL } from "./level";
import { atPatch, checksFrom, jobKnown, type Patch } from "./patch";
import { type OwnStatus, pvpWindow, type WindowReport } from "./report";

export { JOB_GAUGES, type JobGauges };

const DEATHS_DESIGN = 2586;
// Observed in the TC 7.3 logs: the 25 comes 2.0-4.0 s after the debuff ends early or the enemy's HP hits 0.
export const DESIGN_DEATH_MS = 5000;
// A removal this close to the natural end is the debuff running out, not the enemy dying.
const EXPIRY_SLACK_MS = 1000;

// xivanalysis RPR OtherGauges: +10 Soul when an enemy with the player's Death's Design dies. ACT logs the 25 seconds
// after the debuff is gone, so the gain is placed where the debuff ended early (or at the 25 if it was still on),
// once per enemy, and only with a 25 within DESIGN_DEATH_MS.
export function designSoulGains(
  events: readonly OwnStatus[],
  enemyDeaths: readonly Readonly<{ targetId: string; offsetMs: number }>[],
): GaugeGain[] {
  const out: GaugeGain[] = [];
  const done = new Set<string>();
  for (const death of enemyDeaths) {
    if (done.has(death.targetId)) continue;
    let at: number | undefined;
    let open: OwnStatus | undefined;
    for (const e of events) {
      if (
        e.effectId !== DEATHS_DESIGN ||
        e.self ||
        e.targetId !== death.targetId
      )
        continue;
      if (e.at > death.offsetMs) break;
      if (e.kind === "add") {
        open = e;
        continue;
      }
      if (open === undefined) continue;
      const end =
        open.durationMs === undefined ? undefined : open.at + open.durationMs;
      const early = end === undefined || end - e.at >= EXPIRY_SLACK_MS;
      at = early && death.offsetMs - e.at <= DESIGN_DEATH_MS ? e.at : undefined;
      open = undefined;
    }
    if (
      open !== undefined &&
      (open.durationMs === undefined ||
        open.at + open.durationMs >= death.offsetMs)
    )
      at = death.offsetMs;
    if (at === undefined) continue;
    done.add(death.targetId);
    out.push({ at, key: "soul", delta: 10 });
  }
  return out.sort((a, b) => a.at - b.at);
}

type LevelChange = (typeof GAUGE_LEVELS)[number];
const changed = (g: GaugeSpec, c: LevelChange): GaugeSpec => {
  const { ids = [], delta = 0 } = c.amount ?? {};
  const listed = (id: number) => ids.includes(id);
  return {
    ...g,
    max: c.max ?? g.max,
    // The listed actions leave the rule they share with others and get one of their own.
    rules: g.rules.flatMap((r) =>
      r.ids.some(listed)
        ? [
            { ...r, ids: r.ids.filter((id) => !listed(id)) },
            { ...r, ids: r.ids.filter(listed), delta },
          ]
        : [r],
    ),
    ...(g.raise && { raise: { ...g.raise, ...c.raise } }),
  };
};

// A job's gauges in a game version, at a level from MIN_LEVEL up; undefined for a job without rules.
export function gaugeSpecs(
  job: string,
  patch?: Patch,
  level = MAX_LEVEL,
): readonly GaugeSpec[] | undefined {
  const specs = atPatch(GAUGE_CHANGES, job, patch) ?? JOB_GAUGES[job]?.gauges;
  if (level >= MAX_LEVEL) return specs;
  return specs?.flatMap((g) => {
    const changes = GAUGE_LEVELS.filter(
      (c) => c.job === job && c.gauge === g.key && level < c.below,
    );
    return changes.some((c) => c.absent) ? [] : [changes.reduce(changed, g)];
  });
}

export function playerGauges(
  window: WindowReport,
  player: number,
):
  | Readonly<{
      tracks: readonly GaugeTrack[];
      // Message key (gaugeMissing.<key>) of why gauges are left out; level is the synced level, from the
      // game version the rules start at.
      missing:
        | Readonly<{ key: string; level?: number; from?: Patch }>
        | undefined;
    }>
  | undefined {
  const row = window.rows.find((r) => r.player === player);
  const job = row && JOB_GAUGES[row.abbreviation];
  if (!row || !job || window.durationMs === undefined) return undefined;
  // PvP jobs have their own actions and gauges, which these PvE rules do not describe.
  if (pvpWindow(window)) return { tracks: [], missing: { key: "pvp" } };
  if (!jobKnown(row.abbreviation, window.patch))
    return {
      tracks: [],
      missing: { key: "version", from: checksFrom(row.abbreviation) },
    };
  if (row.level !== undefined && row.level < MIN_LEVEL)
    return {
      tracks: [],
      missing: { key: "synced", level: row.level },
    };
  const deaths = window.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  return {
    tracks: simulateGauges(
      gaugeSpecs(row.abbreviation, window.patch, row.level) ?? [],
      row.skills,
      row.effects,
      deaths,
      window.durationMs,
      row.abbreviation === "RPR"
        ? designSoulGains(row.statusEvents, window.enemyDeaths)
        : [],
    ),
    missing: job.missing === undefined ? undefined : { key: job.missing },
  };
}
