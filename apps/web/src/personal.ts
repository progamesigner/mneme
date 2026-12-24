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
import { once } from "./memo";
import { checksFrom, cyclesKnown, jobKnown } from "./patch";
import { pvpWindow, type WindowReport } from "./report";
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
  const longest = <T extends Readonly<{ fromMs: number; toMs: number }>>(
    items: readonly T[],
  ) => items.toSorted((a, b) => b.toMs - b.fromMs - (a.toMs - a.fromMs))[0];
  const out: Advice[] = [];
  const add = (
    { fromMs, toMs }: Readonly<{ fromMs: number; toMs: number }>,
    rest: Omit<Advice, "fromMs" | "toMs" | "scoreMs">,
  ) => out.push({ ...rest, fromMs, toMs, scoreMs: toMs - fromMs });

  const dead = deadSpans(window, player);
  const deaths = window.deaths.flatMap((d, deathIndex) => {
    if (d.player !== player || d.offsetMs >= end) return [];
    const fromMs = d.offsetMs;
    const span = dead.find(([a, b]) => a <= fromMs && fromMs <= b);
    return [{ deathIndex, fromMs, toMs: span?.[1] ?? end }];
  });
  const death = longest(deaths);
  if (death)
    add(death, {
      kind: "death",
      count: deaths.length,
      deathIndex: death.deathIndex,
    });

  const deathTimes = deaths.map((d) => d.fromMs);
  const gaps = (
    gcdIdle(row.skills, deathTimes, window.downtime)?.gaps ?? []
  ).flatMap(({ offsetMs, idleMs, long }) =>
    long ? [] : [{ fromMs: offsetMs, toMs: offsetMs + idleMs }],
  );
  const gap = longest(gaps);
  const weave =
    gap &&
    badWeaves(row.skills, deathTimes, window.downtime).find(
      (w) => !w.long && w.fromMs <= gap.fromMs && gap.fromMs < w.toMs,
    );
  if (gap)
    add(gap, {
      kind: "idle",
      count: gaps.length,
      ...(weave && { weave }),
    });

  const holds = (
    cooldowns ??
    cooldownUses(row.skills, end, mergeSpans(dead, window.downtime), row.level)
  )
    .filter((u) => u.dealsDamage)
    .flatMap((cooldown) =>
      cooldown.held
        .filter(([a, b]) => b - a >= ADVICE_HOLD_MS)
        .map(([fromMs, toMs]) => ({ cooldown, fromMs, toMs })),
    );
  const hold = longest(holds);
  if (hold)
    add(hold, {
      kind: "cooldown",
      count: new Set(holds.map((h) => h.cooldown)).size,
      cooldown: hold.cooldown,
    });
  return out.slice(0, MAX_ADVICE);
}

export type PersonalAnalysis = NonNullable<ReturnType<typeof analyze>>;

const analyses = once(
  (_: WindowReport) => new Map<number, PersonalAnalysis | undefined>(),
);

// One player's analyses in one window, shared by the personal view and the timeline. Windows are immutable,
// so each result is computed once and kept as long as its window object; undefined for a player not in it.
export function personalAnalysis(
  window: WindowReport,
  player: number,
): PersonalAnalysis | undefined {
  const known = analyses(window);
  if (!known.has(player)) known.set(player, analyze(window, player));
  return known.get(player);
}

const namesOf = once((rows: WindowReport["rows"]) => mitigationNames(rows));

function analyze(window: WindowReport, player: number) {
  const row = window.rows.find((r) => r.player === player);
  if (row === undefined) return undefined;
  const { abbreviation: job, skills, effects, statusEvents, level = 0 } = row;
  const { downtime, patch, durationMs = 0 } = window;
  // Every death of the player, after-end ones included (advice uses only those inside the window).
  const deaths = window.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  const dead = deadSpans(window, player);
  // Pets' skills are "other" and have no cooldown rows.
  const cooldowns =
    window.durationMs === undefined
      ? []
      : cooldownUses(skills, durationMs, mergeSpans(dead, downtime), row.level);
  const pvp = pvpWindow(window);
  const known = jobKnown(job, patch);
  // Black Mage's DoTs and cycles, in versions where the rules hold.
  const cycles = job !== "BLM" || cyclesKnown(patch);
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
  // A check of one job, undefined for the others and where its rules do not hold.
  const only = <T>(name: string, holds: boolean, check: () => T) =>
    job === name && holds ? check() : undefined;
  const full = skip === undefined && cycles;
  const windowRules = jobWindowRules(job, patch) ?? [];
  const jobWindows = windowRules.length
    ? (skip ??
      checkWindows(row, windowRules, {
        durationMs,
        gcdMs: estimateGcdMs(skills, deaths) ?? 2500,
        dead,
        downtime,
      }))
    : undefined;
  const divination =
    typeof jobWindows === "object"
      ? jobWindows.find((r) => r.rule.key === "divination")
      : undefined;
  const gauges = once(() => playerGauges(window, player));
  return {
    row,
    pvp,
    idle: gcdIdle(skills, deaths, downtime),
    weaves: badWeaves(skills, deaths, downtime),
    cooldowns,
    advice: playerAdvice(window, player, cooldowns),
    // Defensives and burst are lists of PvE actions; in PvP they would all read as unused.
    defensives: pvp
      ? []
      : defensiveUses(job, skills, durationMs, row.level, patch),
    burst: pvp ? undefined : burstCheck(row, durationMs, dead, patch),
    burstRows: pvp ? undefined : burstRows(row, durationMs, dead, patch),
    statuses: personalStatuses(row, namesOf(window.rows)),
    // Job buff window checks; undefined without rules for the job, else why they are skipped.
    jobWindows,
    // AST Draw, Divination cards and Lightspeed; undefined for other jobs, below level 100 or in PvP.
    ast: divination && {
      draw: astDraw(
        skills,
        deaths,
        durationMs,
        patch === "7.0" ? DRAW_CYCLE_7_0_MS : undefined,
      ),
      divination: divinationExtras(divination.windows, statusEvents),
    },
    // Combo mistakes; undefined when not judged or when the player cast no combo action.
    combos:
      judged && skills.some((s) => !s.pet && COMBOS.get(s.actionId)?.combo)
        ? comboIssues(job, skills, effects, deaths, downtime, level)
        : undefined,
    // Proc use; undefined when not judged or for jobs without tracked procs.
    procs: judged
      ? procCheck(job, skills, statusEvents, deaths, dead, downtime, durationMs)
      : undefined,
    // DoT uptime and clipping; undefined when not judged or for jobs without tracked DoTs.
    dots:
      judged && cycles
        ? dotCheck(job, statusEvents, durationMs, level)
        : undefined,
    // BLM fire-phase cycles (level-cap MP and gauge) and Triplecast windows, at level 100.
    blm: only("BLM", full, () =>
      blmCycles(skills, statusEvents, deaths, downtime, durationMs),
    ),
    triplecast: only("BLM", full, () =>
      blmTriplecast(skills, statusEvents, deaths, durationMs),
    ),
    // MNK forms, Perfect Balance, nadi, bookending, at level 100.
    mnk: only("MNK", full, () =>
      mnkCheck(skills, statusEvents, deaths, downtime, durationMs),
    ),
    // DNC dances (both are learned by MIN_LEVEL).
    dances: only("DNC", judged, () =>
      dncDances(skills, deaths, downtime, durationMs),
    ),
    // DRK Esteem windows, at level 100.
    esteem: only("DRK", full, () =>
      esteemWindows(skills, statusEvents, durationMs),
    ),
    // Job goals and findings (jobs/); undefined without rules for the job, when not judged or in PvP.
    job: pvp ? undefined : jobResult(window, row),
    // Which checks are left out: those that need level 100, or those of a version from which the job's checks start.
    partial: pvp ? undefined : (skip ?? (cycles ? undefined : "version")),
    checksFrom: checksFrom(job),
    // Keys of the job's rules matched against real logs, all at level 100; the others only on synthetic cases.
    jobVerified: level < MAX_LEVEL ? [] : verifiedKeys(job),
    // The gauge replay is the costliest part, so it runs only when a view reads it.
    get gauges() {
      return gauges(window);
    },
  };
}
