import type { BurstCheck } from "./burst";
import type { GcdIdle } from "./gcd";
import {
  countedRaidwides,
  type RaidwideReport,
  type RaidwideTarget,
  wipeTaken,
} from "./raidwides";
import type {
  DeathReport,
  FileWindow,
  ReportRow,
  SkillRow,
  WindowReport,
} from "./report";
import { rangeStats } from "./timeline";

// Members below this GCD uptime are flagged in the table and may become a finding.
export const GCD_UPTIME_WARN = 0.95;
// One row of key cards; the rest show in the events list and on the member pages.
export const MAX_FINDINGS = 3;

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
  const bare = countedRaidwides(window.raidwides).filter((r) => r.unmitigated);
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

export type MemberMetric = "dps" | "taken" | "heal";

// What the raidwides did to one member: their summed damage, the biggest one and how many found them mitigated.
export type MemberRaidwides = Readonly<{
  hits: number;
  damage: number;
  biggest:
    | Readonly<{ damage: number; actionId: number; action: string }>
    | undefined;
  mitigated: number;
}>;

// One member on the members table's scale: the number shown and sorted by, and the parts of its bar.
export type MemberScale = Readonly<{
  player: number;
  value: number;
  // dps: [own, added by others' buffs, added to others by own buffs] per second, or [range DPS] over a range;
  // taken: [raidwides, the rest]; heal: [healing past overheal, overheal].
  parts: readonly number[];
  // rDPS over the whole pull; undefined over a range, which has no buff split, and on the other scales.
  rdps: number | undefined;
  // undefined when the report predates per-member raidwide figures.
  raidwides: MemberRaidwides | undefined;
}>;

// A debuff on the enemy (Reprisal, Feint) lowers the hit on everyone, though no one hit carries it.
export const hitMitigated = (
  r: Pick<RaidwideReport, "coverage">,
  target: Pick<RaidwideTarget, "mitigation">,
) => r.coverage.some((c) => c.kind === "d") || target.mitigation.length > 0;

// Each member's raidwide figures past wipe attacks, or undefined for all when a raidwide lacks its targets.
export function memberRaidwides(
  raidwides: readonly RaidwideReport[],
): ReadonlyMap<number, MemberRaidwides> | undefined {
  if (raidwides.some((r) => r.targets === undefined)) return undefined;
  const out = new Map<number, MemberRaidwides>();
  for (const r of countedRaidwides(raidwides)) {
    for (const t of r.targets ?? []) {
      const was = out.get(t.player);
      const bigger = !was?.biggest || t.damage > was.biggest.damage;
      out.set(t.player, {
        hits: (was?.hits ?? 0) + 1,
        damage: (was?.damage ?? 0) + t.damage,
        biggest: bigger
          ? { damage: t.damage, actionId: r.actionId, action: r.action }
          : was?.biggest,
        mitigated: (was?.mitigated ?? 0) + (hitMitigated(r, t) ? 1 : 0),
      });
    }
  }
  return out;
}

// The members table on one scale, largest first (ties keep the report order). DPS inside a range is the range's,
// as rangeStats counts it; damage taken and healing are always the whole pull's, as the log has no per-time split.
export function memberScale(
  window: Pick<WindowReport, "rows" | "series" | "durationMs" | "raidwides">,
  metric: MemberMetric,
  range?: readonly [number, number] | undefined,
): readonly MemberScale[] {
  const ranged =
    metric === "dps" && range && window.series
      ? new Map(
          rangeStats(
            window.series,
            window.durationMs ??
              window.series.total.length * window.series.bucketMs,
            range[0],
            range[1],
          ).rows.map((r) => [r.player, r.dps]),
        )
      : undefined;
  const raid = memberRaidwides(window.raidwides);
  const seconds = (window.durationMs ?? 0) / 1000;
  const perSecond = (damage: number) => (seconds ? damage / seconds : 0);
  const scale = (
    row: ReportRow,
    raidDamage: number | undefined,
  ): Pick<MemberScale, "value" | "parts" | "rdps"> => {
    if (ranged) {
      const value = ranged.get(row.player) ?? 0;
      return { value, parts: [value], rdps: undefined };
    }
    if (metric === "dps") {
      const gained = Math.min(row.dps, perSecond(row.external));
      return {
        value: row.dps,
        parts: [row.dps - gained, gained, perSecond(row.given)],
        rdps: perSecond(row.damage - row.external + row.given),
      };
    }
    if (metric === "taken") {
      // row.taken is the log's total; wipe attacks come off it here, from the raidwides' targets.
      const value = Math.max(
        0,
        row.taken - wipeTaken(window.raidwides, row.player),
      );
      const from = Math.min(value, raidDamage ?? 0);
      return {
        value,
        parts: raidDamage === undefined ? [value] : [from, value - from],
        rdps: undefined,
      };
    }
    const over = Math.min(row.overheal, row.healing);
    return {
      value: row.healing,
      parts: [row.healing - over, over],
      rdps: undefined,
    };
  };
  return window.rows
    .map((row) => {
      const raidwides = raid && (raid.get(row.player) ?? none);
      return {
        player: row.player,
        ...scale(row, raidwides?.damage),
        raidwides,
      };
    })
    .sort((a, b) => b.value - a.value);
}
const none: MemberRaidwides = {
  hits: 0,
  damage: 0,
  biggest: undefined,
  mitigated: 0,
};

// The headline numbers of one pull, for its summary cards: team DPS, deaths before the end, and raidwides with no
// mitigation out of all past wipe attacks (the share is undefined without any, so such pulls are not ranked by it).
export function pullSummary(
  window: Pick<WindowReport, "dps" | "deaths" | "raidwides">,
) {
  const counted = countedRaidwides(window.raidwides);
  const bare = counted.filter((r) => r.unmitigated).length;
  const all = counted.length;
  return {
    dps: window.dps,
    deaths: window.deaths.filter((d) => !d.afterEnd).length,
    bare,
    raidwides: all,
    bareShare: all ? bare / all : undefined,
  };
}

// The pull of a fight worth naming, and why: the first clear, else the closest wipe (the least boss HP left among
// wipes whose HP the log shows, the first of ties) when there is more than one pull; undefined otherwise.
export function standout(
  pulls: readonly Pick<FileWindow, "key" | "outcome" | "progress">[],
): Readonly<{ key: string; kind: "firstClear" | "closestWipe" }> | undefined {
  const clear = pulls.find((p) => p.outcome === "clear");
  if (clear) return { key: clear.key, kind: "firstClear" };
  let best: { key: string; left: number } | undefined;
  for (const p of pulls) {
    if (p.outcome !== "wipe" || !p.progress?.maxHp) continue;
    const left = p.progress.hp / p.progress.maxHp;
    if (best === undefined || left < best.left) best = { key: p.key, left };
  }
  return best && pulls.length > 1
    ? { key: best.key, kind: "closestWipe" }
    : undefined;
}

// What the pull with this key is among its fight's pulls, by standout; undefined for any other pull.
export function pullStanding(
  pulls: readonly Pick<FileWindow, "key" | "outcome" | "progress">[],
  key: string,
) {
  const s = standout(pulls);
  return s?.key === key ? s.kind : undefined;
}

// Where a key card points on the timeline: the 10 s before a death, the first raidwide with no mitigation, the
// member's first missed party burst window, or their longest GCD gap; undefined when the analysis has none.
export function findingSpan(
  f: Finding,
  analysis:
    | { burst: BurstCheck | undefined; idle: GcdIdle | undefined }
    | undefined,
): Readonly<{ fromMs: number; toMs: number }> | undefined {
  if (f.kind === "death")
    return {
      fromMs: Math.max(0, f.death.offsetMs - 10000),
      toMs: f.death.offsetMs,
    };
  if (f.kind === "raidwide") return { fromMs: f.offsetMs, toMs: f.offsetMs };
  if (f.kind === "burst") {
    const first = analysis?.burst?.statuses
      .flatMap((s) => s.missed)
      .sort((a, b) => a.fromMs - b.fromMs)[0];
    return first && { fromMs: first.fromMs, toMs: first.toMs };
  }
  const gap = analysis?.idle?.gaps.reduce<GcdIdle["gaps"][number] | undefined>(
    (a, g) => (g.idleMs > (a?.idleMs ?? 0) ? g : a),
    undefined,
  );
  return gap && { fromMs: gap.offsetMs, toMs: gap.offsetMs + gap.idleMs };
}
