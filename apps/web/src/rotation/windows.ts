import type { EffectUptime, SkillRow } from "../report";

type Span = readonly [number, number];

// One own cast: its time from the pull start and whether the action table calls it a GCD.
// enemies: distinct non-player targets the cast hit (SkillRow.enemies).
export type Cast = Readonly<{
  actionId: number;
  at: number;
  gcd: boolean;
  enemies?: readonly string[];
}>;

// This many casts of any of the actions per window; with limit, at most this many (LimitedActions), and the
// extra casts are wrong. statusEnds: count the ends of this own status from the window's first GCD (or first
// cast of after) to its end instead of casts (MCH Reassemble, BRD Barrage: the buff spent, not the cast).
export type Group = Readonly<{
  actions: readonly number[];
  per: number;
  limit?: boolean;
  statusEnds?: number;
  after?: readonly number[];
}>;

// What a rule's adjust sees: the window's start, the buff's nominal uptime (duration minus downtime), the casts
// in it and in the previous window of the same rule, and all casts the rule sees.
export type AdjustInput = Readonly<{
  fromMs: number;
  uptimeMs: number;
  gcdMs: number;
  inside: readonly Cast[];
  previous: readonly Cast[] | undefined;
  casts: readonly Cast[];
  inDowntime: (at: number) => boolean;
  spansOf: (status: number) => readonly Span[];
}>;

// A buff window check after xivanalysis BuffWindow and its evaluators (ExpectedGcdCount, ExpectedActions,
// ExpectedActionGroups, AllowedGcdsOnly, LimitedActions, RequiredGcdCount). A window is one span of any listed
// status on the player (with all, of all of them at once), or the durationMs after each own cast of fromCasts.
export type WindowRule = Readonly<{
  // Message key under rotation.window; also the rule's id.
  key: string;
  // The action that grants the buff; names the check in the shown language (0: named by key).
  actionId: number;
  statuses: readonly number[];
  all?: boolean;
  fromCasts?: readonly number[];
  // The longest listed status duration; a window cut short by the pull's end is not counted.
  durationMs: number;
  // Count casts at the window's last ms (consumable stacks); otherwise only casts before the end.
  sameTimestamp?: boolean;
  // Only these actions are seen by the window, or every action but these.
  track?: readonly number[];
  ignore?: readonly number[];
  // Pet actions the window also sees (pet casts are left out otherwise).
  pets?: readonly number[];
  // Leaves out a cast given the player's statuses at that moment.
  skip?: (cast: Cast, has: (status: number) => boolean) => boolean;
  // At most this many GCDs fit; stacked buffs are spent by GCDs, so they get no weave allowance.
  // allowed: the only GCDs the buff is for; the others are counted as wrong. required: expected is fixed, not
  // capped by the window's length. adjust is added to the expectation.
  gcds?: Readonly<{
    expected: number;
    stacks?: boolean;
    allowed?: readonly number[];
    required?: boolean;
    adjust?: (w: AdjustInput) => number;
  }>;
  expect?: readonly Group[];
  // Added to a group's expectation.
  adjust?: (w: AdjustInput, group: Group) => number;
}>;

export type Count = Readonly<{ actual: number; expected: number }>;

export type WindowResult = Readonly<{
  fromMs: number;
  toMs: number;
  // dead: the player died in it; cut: the pull ended before the buff could run out. Neither is counted.
  state: "counted" | "dead" | "cut";
  gcds: Count | undefined;
  // GCDs outside gcds.allowed plus casts over a limit; undefined when the rule has neither.
  wrong: number | undefined;
  groups: readonly Count[];
  // Missed GCDs and actions; 0 unless counted.
  missed: number;
}>;

export type RuleResult = Readonly<{
  rule: WindowRule;
  windows: readonly WindowResult[];
  missedGcds: number;
  missedActions: number;
  wrongGcds: number;
}>;

export type WindowContext = Readonly<{
  durationMs: number;
  gcdMs: number;
  dead: readonly Span[];
  downtime: readonly Span[];
}>;

// xivanalysis: a conservative weave delay so a window opened by an oGCD is not expected to fit one more GCD.
const WEAVE_DELAY_MS = 250;
// A window ending within this of the pull's end, before its duration, ran into the end.
const END_SLACK_MS = 1000;

const overlap = (from: number, to: number, spans: readonly Span[]) =>
  spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(to, b) - Math.max(from, a)),
    0,
  );

// Touching or overlapping spans of the listed statuses become one window; with all, only where every one is up.
function windowsOf(
  effects: readonly EffectUptime[],
  statuses: readonly number[],
  all = false,
) {
  if (all) {
    let common: Span[] = [[-Infinity, Infinity]];
    for (const status of statuses) {
      const own = effects.find((e) => e.effectId === status)?.spans ?? [];
      common = common.flatMap(([a, b]) =>
        own
          .map(([c, d]): Span => [Math.max(a, c), Math.min(b, d)])
          .filter(([c, d]) => c < d),
      );
    }
    return common.map(([a, b]): [number, number] => [a, b]);
  }
  const spans = effects
    .filter((e) => statuses.includes(e.effectId))
    .flatMap((e) => e.spans)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [from, to] of spans) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

export function ownCasts(
  skills: readonly SkillRow[],
  pets: readonly number[] = [],
): Cast[] {
  return skills
    .filter((s) => !s.pet || pets.includes(s.actionId))
    .flatMap((s) =>
      s.times.map((at, i) => ({
        actionId: s.actionId,
        at,
        gcd: s.kind === "gcd",
        enemies: s.enemies[i] ?? [],
      })),
    )
    .sort((a, b) => a.at - b.at);
}

export function checkWindows(
  row: Readonly<{
    effects: readonly EffectUptime[];
    skills: readonly SkillRow[];
  }>,
  rules: readonly WindowRule[],
  ctx: WindowContext,
): RuleResult[] {
  const spansOf = (status: number) =>
    row.effects.find((e) => e.effectId === status)?.spans ?? [];
  const has = (at: number) => (status: number) =>
    spansOf(status).some(([a, b]) => a <= at && at < b);
  return rules.map((rule) => {
    const casts = ownCasts(row.skills, rule.pets);
    const seen = casts.filter(
      (c) =>
        (rule.track === undefined || rule.track.includes(c.actionId)) &&
        !rule.ignore?.includes(c.actionId) &&
        !rule.skip?.(c, has(c.at)),
    );
    const opens = rule.fromCasts;
    const spans = opens
      ? casts
          .filter((c) => opens.includes(c.actionId))
          .map((c): [number, number] => [
            c.at,
            Math.min(c.at + rule.durationMs, ctx.durationMs),
          ])
      : windowsOf(row.effects, rule.statuses, rule.all);
    let previous: readonly Cast[] | undefined;
    const windows = spans.map(([fromMs, toMs]): WindowResult => {
      const inside = seen.filter(
        (c) =>
          c.at >= fromMs && (rule.sameTimestamp ? c.at <= toMs : c.at < toMs),
      );
      const uptime = toMs - fromMs - overlap(fromMs, toMs, ctx.downtime);
      const nominalEnd = fromMs + rule.durationMs;
      const input: AdjustInput = {
        fromMs,
        uptimeMs: rule.durationMs - overlap(fromMs, nominalEnd, ctx.downtime),
        gcdMs: ctx.gcdMs,
        inside,
        previous,
        casts: seen,
        inDowntime: (at) => ctx.downtime.some(([a, b]) => a <= at && at < b),
        spansOf,
      };
      previous = inside;
      const ownGcds = inside.filter((c) => c.gcd);
      const allowed = rule.gcds?.allowed;
      const r = rule.gcds;
      const gcds = r && {
        actual: allowed
          ? ownGcds.filter((c) => allowed.includes(c.actionId)).length
          : ownGcds.length,
        expected: Math.max(
          0,
          (r.required
            ? r.expected
            : Math.min(
                r.expected,
                Math.ceil(
                  (uptime - (r.stacks ? 0 : WEAVE_DELAY_MS)) / ctx.gcdMs,
                ),
              )) + (r.adjust?.(input) ?? 0),
        ),
      };
      const startOf = (after: readonly number[] | undefined) =>
        (after ? inside.find((c) => after.includes(c.actionId)) : ownGcds[0])
          ?.at;
      const all = (rule.expect ?? []).map((g) => {
        const from = g.statusEnds === undefined ? 0 : startOf(g.after);
        const actual =
          g.statusEnds === undefined
            ? inside.filter((c) => g.actions.includes(c.actionId)).length
            : from === undefined
              ? 0
              : spansOf(g.statusEnds).filter(
                  ([, end]) => end >= from && end <= toMs,
                ).length;
        const count = {
          actual,
          expected: Math.max(0, g.per + (rule.adjust?.(input, g) ?? 0)),
        };
        return { limit: g.limit === true, count };
      });
      const groups = all.map((g) => g.count);
      const over = all
        .filter((g) => g.limit)
        .reduce(
          (sum, g) => sum + Math.max(0, g.count.actual - g.count.expected),
          0,
        );
      const wrong =
        allowed || all.some((g) => g.limit)
          ? over +
            (allowed
              ? ownGcds.filter((c) => !allowed.includes(c.actionId)).length
              : 0)
          : undefined;
      const state =
        overlap(fromMs, toMs, ctx.dead) > 0
          ? "dead"
          : nominalEnd > ctx.durationMs && toMs >= ctx.durationMs - END_SLACK_MS
            ? "cut"
            : "counted";
      const short = (c: Count) => Math.max(0, c.expected - c.actual);
      const missed =
        state === "counted"
          ? (gcds ? short(gcds) : 0) +
            all.reduce((sum, g) => sum + (g.limit ? 0 : short(g.count)), 0)
          : 0;
      return { fromMs, toMs, state, gcds, wrong, groups, missed };
    });
    const counted = windows.filter((w) => w.state === "counted");
    const missedGcds = counted.reduce(
      (sum, w) =>
        sum + (w.gcds ? Math.max(0, w.gcds.expected - w.gcds.actual) : 0),
      0,
    );
    return {
      rule,
      windows,
      missedGcds,
      missedActions: counted.reduce((sum, w) => sum + w.missed, 0) - missedGcds,
      wrongGcds: counted.reduce((sum, w) => sum + (w.wrong ?? 0), 0),
    };
  });
}
