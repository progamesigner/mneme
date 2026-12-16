import { burstCheck, burstRows } from "./burst";
import {
  type CooldownUse,
  cooldownUses,
  deadSpans,
  defensiveUses,
  mergeSpans,
} from "./cooldowns";
import { type BadWeave, badWeaves, gcdIdle } from "./gcd";
import { playerGauges } from "./job-gauges";
import type { DeathReport, WindowReport } from "./report";
import { mitigationNames, personalStatuses } from "./statuses";

// A cooldown held for at least this long is worth a look; shorter holds are usually alignment with buffs.
export const ADVICE_HOLD_MS = 10000;

export const MAX_ADVICE = 3;

export type Advice = Readonly<{
  kind: "death" | "idle" | "cooldown";
  // The stretch to look at, from the window start.
  fromMs: number;
  toMs: number;
  // Time affected: dead time, idle time or the held stretch; picks the item within its kind.
  scoreMs: number;
  // Same-kind items in the window: deaths, listed gaps, or cooldowns held past ADVICE_HOLD_MS.
  count: number;
  // Index into window.deaths for a death, the action for a cooldown.
  deathIndex?: number;
  cooldown?: CooldownUse;
  // For a GCD gap: the bad weave (badWeaves) it follows, which explains it.
  weave?: BadWeave;
}>;

// The few stretches most worth reviewing for one player: the longest death, the longest GCD gap that is not
// possibly a mechanic, and the longest hold of a damage cooldown. Ordered by certainty, not length: a hold may be
// deliberate (waiting for buffs), dead and idle time are lost for sure.
// cooldowns: the player's cooldownUses for this window when already computed.
export function playerAdvice(
  window: WindowReport,
  player: number,
  cooldowns?: readonly CooldownUse[],
): readonly Advice[] {
  const row = window.rows.find((r) => r.player === player);
  const end = window.durationMs;
  if (row === undefined || end === undefined) return [];
  const out: Advice[] = [];
  const dead = deadSpans(window, player);
  const deaths = window.deaths.flatMap((d, i) =>
    d.player === player && d.offsetMs < end ? [i] : [],
  );
  const worst = deaths
    .map((i) => {
      const from = (window.deaths[i] as DeathReport).offsetMs;
      const span = dead.find(([a, b]) => a <= from && from <= b);
      return { i, from, to: span?.[1] ?? end };
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (worst)
    out.push({
      kind: "death",
      fromMs: worst.from,
      toMs: worst.to,
      scoreMs: worst.to - worst.from,
      count: deaths.length,
      deathIndex: worst.i,
    });
  const deathTimes = deaths.map(
    (i) => (window.deaths[i] as DeathReport).offsetMs,
  );
  const idle = gcdIdle(row.skills, deathTimes, window.downtime);
  const gaps = idle?.gaps.filter((g) => !g.long) ?? [];
  const gap = [...gaps].sort((a, b) => b.idleMs - a.idleMs)[0];
  const weave = gap
    ? badWeaves(row.skills, deathTimes, window.downtime).find(
        (w) => !w.long && w.fromMs <= gap.offsetMs && gap.offsetMs < w.toMs,
      )
    : undefined;
  if (gap)
    out.push({
      kind: "idle",
      fromMs: gap.offsetMs,
      toMs: gap.offsetMs + gap.idleMs,
      scoreMs: gap.idleMs,
      count: gaps.length,
      ...(weave ? { weave } : {}),
    });
  const holds = (
    cooldowns ??
    cooldownUses(row.skills, end, mergeSpans(dead, window.downtime))
  )
    .filter((u) => u.dealsDamage)
    .flatMap((u) =>
      u.held
        .filter(([a, b]) => b - a >= ADVICE_HOLD_MS)
        .map(([a, b]) => ({ u, a, b })),
    );
  const hold = [...holds].sort((x, y) => y.b - y.a - (x.b - x.a))[0];
  if (hold)
    out.push({
      kind: "cooldown",
      fromMs: hold.a,
      toMs: hold.b,
      scoreMs: hold.b - hold.a,
      count: new Set(holds.map((h) => h.u)).size,
      cooldown: hold.u,
    });
  return out.slice(0, MAX_ADVICE);
}

export type PersonalAnalysis = NonNullable<ReturnType<typeof analyze>>;

const memo = new WeakMap<
  WindowReport,
  Map<number, PersonalAnalysis | undefined>
>();

// One player's analyses in one window, shared by the personal view and the timeline. Windows are immutable,
// so each result is computed once and kept as long as its window object; undefined for a player not in it.
export function personalAnalysis(
  window: WindowReport,
  player: number,
): PersonalAnalysis | undefined {
  let byPlayer = memo.get(window);
  if (byPlayer === undefined) {
    byPlayer = new Map();
    memo.set(window, byPlayer);
  }
  if (!byPlayer.has(player)) byPlayer.set(player, analyze(window, player));
  return byPlayer.get(player);
}

function analyze(window: WindowReport, player: number) {
  const row = window.rows.find((r) => r.player === player);
  if (row === undefined) return undefined;
  // Every death of the player, after-end ones included (advice uses only those inside the window).
  const deaths = window.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  let gauges: { value: ReturnType<typeof playerGauges> } | undefined;
  // Pets' skills are "other" and have no cooldown rows.
  const cooldowns =
    window.durationMs === undefined
      ? []
      : cooldownUses(
          row.skills,
          window.durationMs,
          mergeSpans(deadSpans(window, player), window.downtime),
        );
  return {
    row,
    idle: gcdIdle(row.skills, deaths, window.downtime),
    weaves: badWeaves(row.skills, deaths, window.downtime),
    cooldowns,
    advice: playerAdvice(window, player, cooldowns),
    defensives: defensiveUses(
      row.abbreviation,
      row.skills,
      window.durationMs ?? 0,
    ),
    burst: burstCheck(row, window.durationMs ?? 0, deadSpans(window, player)),
    burstRows: burstRows(
      row,
      window.durationMs ?? 0,
      deadSpans(window, player),
    ),
    statuses: personalStatuses(row, mitigationNames(window.rows)),
    // The gauge replay is the costliest part, so it runs only when a view reads it.
    get gauges() {
      gauges ??= { value: playerGauges(window, player) };
      return gauges.value;
    },
  };
}
