import type { BurstCheck } from "./burst";
import type { GcdIdle } from "./gcd";
import type { RaidwideReport } from "./raidwides";
import type { DeathReport, FileWindow, ReportRow, SkillRow } from "./report";
import type { FightTrend } from "./trends";

// Members below this GCD uptime are flagged in the table and may become a finding.
export const GCD_UPTIME_WARN = 0.95;
export const MAX_FINDINGS = 4;

// Share of the active time between a player's first and last GCD (no downtime, no pairs around a death) that a GCD
// was rolling; undefined without two GCDs.
export const gcdUptime = (idle: GcdIdle | undefined) =>
  idle && idle.activeMs > 0
    ? Math.max(0, 1 - idle.idleMs / idle.activeMs)
    : undefined;

// Party buff windows a player's burst statuses missed, summed over statuses.
export const missedBursts = (burst: BurstCheck | undefined) =>
  burst?.statuses.reduce((sum, s) => sum + s.missed.length, 0) ?? 0;

export type MemberCheck = Readonly<{
  player: number;
  uptime: number | undefined;
  idleMs: number;
  missed: number;
}>;

export type Finding = Readonly<
  | { kind: "death"; death: DeathReport; deathIndex: number }
  | { kind: "raidwide"; count: number; offsetMs: number }
  | { kind: "burst"; player: number; missed: number }
  | { kind: "gcd"; player: number; uptime: number; idleMs: number }
>;

// The team page's headline problems, most certain first: the first death, raidwides taken with no
// mitigation, the member who missed the most party burst windows and the member with the lowest GCD uptime.
export function teamFindings(
  window: {
    deaths: readonly DeathReport[];
    raidwides: readonly RaidwideReport[];
  },
  members: readonly MemberCheck[],
): readonly Finding[] {
  const out: Finding[] = [];
  const death = window.deaths.findIndex((d) => !d.afterEnd);
  const first = window.deaths[death];
  if (first) out.push({ kind: "death", death: first, deathIndex: death });
  const bare = window.raidwides.filter((r) => r.unmitigated);
  if (bare[0])
    out.push({
      kind: "raidwide",
      count: bare.length,
      offsetMs: bare[0].offsetMs,
    });
  const burst = members.reduce<MemberCheck | undefined>(
    (a, m) => (m.missed > (a?.missed ?? 0) ? m : a),
    undefined,
  );
  if (burst)
    out.push({ kind: "burst", player: burst.player, missed: burst.missed });
  const slow = members.reduce<MemberCheck | undefined>(
    (a, m) =>
      m.uptime !== undefined &&
      m.uptime < GCD_UPTIME_WARN &&
      m.uptime < (a?.uptime ?? 1)
        ? m
        : a,
    undefined,
  );
  if (slow?.uptime !== undefined)
    out.push({
      kind: "gcd",
      player: slow.player,
      uptime: slow.uptime,
      idleMs: slow.idleMs,
    });
  return out.slice(0, MAX_FINDINGS);
}

// A player's DPS in each pull of the fight (undefined where the player was not there), and which pull is shown.
export function pullDps(
  fight: FightTrend<FileWindow> | undefined,
  player: number,
): readonly (number | undefined)[] {
  return (fight?.pulls ?? []).map(
    (p) => p.window.rows.find((r) => r.player === player)?.dps,
  );
}

export type SortKey =
  | "player"
  | "dps"
  | "adps"
  | "ndps"
  | "rdps"
  | "gcd"
  | "deaths"
  | "taken"
  | "healing";

// The member table's rows in a column's order; ties keep the report order (Array.sort is stable).
export function sortMembers<R extends Pick<ReportRow, "player">>(
  rows: readonly R[],
  value: (row: R) => number | undefined,
  direction: "ascending" | "descending",
): R[] {
  const factor = direction === "ascending" ? 1 : -1;
  // Missing values sort last either way.
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === undefined || y === undefined)
      return (x === undefined ? 1 : 0) - (y === undefined ? 1 : 0);
    return factor * (x - y);
  });
}

// Party buff windows a player's burst statuses overlapped, out of all counted, summed over statuses.
export const burstAligned = (burst: BurstCheck | undefined) => {
  const total = burst?.statuses.reduce((sum, s) => sum + s.windows, 0) ?? 0;
  return { hit: total - missedBursts(burst), total };
};

// The skills that dealt the most damage, largest first, and the rest summed into one entry.
export function damageSources(skills: readonly SkillRow[], top: number) {
  const dealt = skills
    .filter((k) => k.damage > 0)
    .sort((a, b) => b.damage - a.damage);
  const rest = dealt.slice(top);
  return {
    top: dealt.slice(0, top),
    rest: {
      count: rest.length,
      damage: rest.reduce((sum, k) => sum + k.damage, 0),
      casts: rest.reduce((sum, k) => sum + k.casts, 0),
    },
  };
}
