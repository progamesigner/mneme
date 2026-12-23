import { burstCheck, burstRows } from "./burst";
import {
  type CooldownUse,
  cooldownUses,
  deadSpans,
  defensiveUses,
  mergeSpans,
} from "./cooldowns";
import { type BadWeave, badWeaves, estimateGcdMs, gcdIdle } from "./gcd";
import { playerGauges } from "./job-gauges";
import { jobResult, verifiedKeys } from "./jobs";
import { MAX_LEVEL, MIN_LEVEL } from "./level";
import { checksFrom, cyclesKnown, jobKnown } from "./patch";
import { type DeathReport, pvpWindow, type WindowReport } from "./report";
import { astDraw, DRAW_CYCLE_7_0_MS, divinationExtras } from "./rotation/ast";
import { blmCycles, blmTriplecast } from "./rotation/blm";
import { COMBOS, comboIssues } from "./rotation/combos";
import { dncDances } from "./rotation/dnc";
import { dotCheck } from "./rotation/dots";
import { esteemWindows } from "./rotation/drk";
import { jobWindowRules } from "./rotation/jobs";
import { mnkCheck } from "./rotation/mnk";
import { procCheck } from "./rotation/procs";
import { checkWindows } from "./rotation/windows";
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
    cooldownUses(row.skills, end, mergeSpans(dead, window.downtime), row.level)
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
          row.level,
        );
  const pvp = pvpWindow(window);
  const level = row.level ?? 0;
  const known = jobKnown(row.abbreviation, window.patch);
  // Why the checks that expect every skill of level 100 are skipped: PvP has its own actions, a synced player lacks
  // some skills, and the job worked differently in the game version shown.
  const skip = pvp
    ? ("pvp" as const)
    : level < MAX_LEVEL
      ? ("synced" as const)
      : known
        ? undefined
        : ("version" as const);
  // The checks that go by what the player has learned.
  const judged = !pvp && level >= MIN_LEVEL && known;
  // Black Mage's DoTs and cycles, in versions where the rules hold.
  const cycles = row.abbreviation !== "BLM" || cyclesKnown(window.patch);
  const windowRules = jobWindowRules(row.abbreviation, window.patch);
  const jobWindows =
    windowRules === undefined || windowRules.length === 0
      ? undefined
      : (skip ??
        checkWindows(row, windowRules, {
          durationMs: window.durationMs ?? 0,
          gcdMs: estimateGcdMs(row.skills, deaths) ?? 2500,
          dead: deadSpans(window, player),
          downtime: window.downtime,
        }));
  const divination =
    typeof jobWindows === "object"
      ? jobWindows.find((r) => r.rule.key === "divination")
      : undefined;
  return {
    row,
    pvp,
    idle: gcdIdle(row.skills, deaths, window.downtime),
    weaves: badWeaves(row.skills, deaths, window.downtime),
    cooldowns,
    advice: playerAdvice(window, player, cooldowns),
    // Defensives and burst are lists of PvE actions; in PvP they would all read as unused.
    defensives: pvp
      ? []
      : defensiveUses(
          row.abbreviation,
          row.skills,
          window.durationMs ?? 0,
          row.level,
          window.patch,
        ),
    burst: pvp
      ? undefined
      : burstCheck(
          row,
          window.durationMs ?? 0,
          deadSpans(window, player),
          window.patch,
        ),
    burstRows: pvp
      ? undefined
      : burstRows(
          row,
          window.durationMs ?? 0,
          deadSpans(window, player),
          window.patch,
        ),
    statuses: personalStatuses(row, mitigationNames(window.rows)),
    // Job buff window checks; undefined without rules for the job, else why they are skipped.
    jobWindows,
    // AST Draw, Divination cards and Lightspeed; undefined for other jobs, below level 100 or in PvP.
    ast:
      divination === undefined
        ? undefined
        : {
            draw: astDraw(
              row.skills,
              deaths,
              window.durationMs ?? 0,
              window.patch === "7.0" ? DRAW_CYCLE_7_0_MS : undefined,
            ),
            divination: divinationExtras(divination.windows, row.statusEvents),
          },
    // Combo mistakes; undefined when not judged or when the player cast no combo action.
    combos:
      !judged ||
      !row.skills.some((s) => !s.pet && COMBOS.get(s.actionId)?.combo)
        ? undefined
        : comboIssues(
            row.abbreviation,
            row.skills,
            row.effects,
            deaths,
            window.downtime,
            level,
          ),
    // Proc use; undefined when not judged or for jobs without tracked procs.
    procs: !judged
      ? undefined
      : procCheck(
          row.abbreviation,
          row.skills,
          row.statusEvents,
          deaths,
          deadSpans(window, player),
          window.downtime,
          window.durationMs ?? 0,
        ),
    // DoT uptime and clipping; undefined when not judged or for jobs without tracked DoTs.
    dots:
      !judged || !cycles
        ? undefined
        : dotCheck(
            row.abbreviation,
            row.statusEvents,
            window.durationMs ?? 0,
            level,
          ),
    // BLM fire-phase cycles (level-cap MP and gauge); undefined for other jobs, below level 100, in PvP.
    blm:
      row.abbreviation !== "BLM" || skip !== undefined || !cycles
        ? undefined
        : blmCycles(
            row.skills,
            row.statusEvents,
            deaths,
            window.downtime,
            window.durationMs ?? 0,
          ),
    // BLM Triplecast windows; same condition as blm.
    triplecast:
      row.abbreviation !== "BLM" || skip !== undefined || !cycles
        ? undefined
        : blmTriplecast(
            row.skills,
            row.statusEvents,
            deaths,
            window.durationMs ?? 0,
          ),
    // MNK forms, Perfect Balance, nadi, bookending; undefined for other jobs, below level 100 or in PvP.
    mnk:
      row.abbreviation !== "MNK" || skip !== undefined
        ? undefined
        : mnkCheck(
            row.skills,
            row.statusEvents,
            deaths,
            window.downtime,
            window.durationMs ?? 0,
          ),
    // DNC dances (both are learned by MIN_LEVEL); undefined for other jobs or when not judged.
    dances:
      row.abbreviation !== "DNC" || !judged
        ? undefined
        : dncDances(
            row.skills,
            deaths,
            window.downtime,
            window.durationMs ?? 0,
          ),
    // DRK Esteem windows; undefined for other jobs, below level 100 or in PvP.
    esteem:
      row.abbreviation !== "DRK" || skip !== undefined
        ? undefined
        : esteemWindows(row.skills, row.statusEvents, window.durationMs ?? 0),
    // Job goals and findings (jobs/); undefined without rules for the job, when not judged or in PvP.
    job: pvp ? undefined : jobResult(window, row),
    // Which checks are left out: those that need level 100, or those of a version from which the job's checks start.
    partial: pvp
      ? undefined
      : level < MAX_LEVEL
        ? ("synced" as const)
        : known && cycles
          ? undefined
          : ("version" as const),
    checksFrom: checksFrom(row.abbreviation),
    // Keys of the job's rules matched against real logs, all at level 100; the others only on synthetic cases.
    jobVerified: level < MAX_LEVEL ? [] : verifiedKeys(row.abbreviation),
    // The gauge replay is the costliest part, so it runs only when a view reads it.
    get gauges() {
      gauges ??= { value: playerGauges(window, player) };
      return gauges.value;
    },
  };
}
