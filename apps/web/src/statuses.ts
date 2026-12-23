import { defensiveUses } from "./cooldowns";
import type { EffectUptime, ReportRow } from "./report";

// Statuses held for at least this share of the window (food, stances) are left out of the personal views.
export const WHOLE_SHARE = 0.95;

export const MAX_STATUSES = 8;

export type PersonalStatus = EffectUptime & Readonly<{ mitigation: boolean }>;

// Logged names of the tracked defensives any of rows used; a status with one of these names counts as mitigation.
export function mitigationNames(
  rows: readonly (Pick<ReportRow, "abbreviation" | "skills"> &
    Partial<Pick<ReportRow, "level">>)[],
): ReadonlySet<string> {
  return new Set(
    rows.flatMap((row) =>
      defensiveUses(row.abbreviation, row.skills, 0, row.level)
        .filter((d) => d.uses > 0)
        .map((d) => d.name),
    ),
  );
}

export const byMitigationShare = (a: PersonalStatus, b: PersonalStatus) =>
  Number(b.mitigation) - Number(a.mitigation) ||
  b.share - a.share ||
  a.effectId - b.effectId;

// The player's statuses for the personal track: no party buffs (the team rows show them) and no
// whole-window ones; mitigation first, then by share; past max they are counted in hidden.
export function personalStatuses(
  row: Pick<ReportRow, "effects">,
  names: ReadonlySet<string>,
  max = MAX_STATUSES,
) {
  const list = row.effects
    .filter((e) => !e.party && e.share < WHOLE_SHARE)
    .map((e) => Object.freeze({ ...e, mitigation: names.has(e.name) }))
    .sort(byMitigationShare);
  return { list: list.slice(0, max), hidden: Math.max(0, list.length - max) };
}
