import { type Cast, ownCasts, ownSpansOf, petCasts, spansOf } from "../own";
import type { EffectUptime, SkillRow } from "../report";
import { during, mergeSpans, overlap, type Span } from "../spans";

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
// status the player gave themselves (with all, of all of them at once), or the durationMs after each own cast of fromCasts.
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
  // Added to the expectation of the groups that start with these actions in a window that opens this early in the pull
  // (xivanalysis TINCTURE_OPENER_BUFFER, rpr OPENER_BUFFER).
  opener?: Readonly<{
    withinMs: number;
    add: Readonly<Record<number, number>>;
  }>;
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

const short = (c: Count | undefined) =>
  c ? Math.max(0, c.expected - c.actual) : 0;

// Touching or overlapping spans of the listed statuses, as far as the player gave them, become one window; with all, only where every one is up.
const windowsOf = (
  effects: readonly EffectUptime[],
  statuses: readonly number[],
  all = false,
) =>
  all
    ? statuses.reduce<readonly Span[]>(
        (common, status) =>
          common.flatMap(([a, b]) =>
            ownSpansOf(effects, status)
              .map(([c, d]): Span => [Math.max(a, c), Math.min(b, d)])
              .filter(([c, d]) => c < d),
          ),
        [[-Infinity, Infinity]],
      )
    : mergeSpans(...statuses.map((id) => ownSpansOf(effects, id)));

export const checkWindows = (
  row: Readonly<{
    effects: readonly EffectUptime[];
    skills: readonly SkillRow[];
  }>,
  rules: readonly WindowRule[],
  ctx: WindowContext,
): RuleResult[] =>
  rules.map((rule) => {
    const windows = checkRule(row, rule, ctx);
    const counted = windows.filter((w) => w.state === "counted");
    const total = (of: (w: WindowResult) => number) =>
      counted.reduce((n, w) => n + of(w), 0);
    const missedGcds = total((w) => short(w.gcds));
    return {
      rule,
      windows,
      missedGcds,
      missedActions: total((w) => w.missed) - missedGcds,
      wrongGcds: total((w) => w.wrong ?? 0),
    };
  });

function checkRule(
  { effects, skills }: Parameters<typeof checkWindows>[0],
  rule: WindowRule,
  ctx: WindowContext,
): WindowResult[] {
  const { gcds: g, opener, pets, fromCasts, track, ignore } = rule;
  const own = ownCasts(skills);
  const casts = pets
    ? [...own, ...petCasts(skills).filter((c) => pets.includes(c.id))].sort(
        (a, b) => a.at - b.at,
      )
    : own;
  const seen = casts.filter(
    (c) =>
      track?.includes(c.id) !== false &&
      !ignore?.includes(c.id) &&
      !rule.skip?.(c, (status) => during(spansOf(effects, status), c.at)),
  );
  const spans = fromCasts
    ? casts
        .filter((c) => fromCasts.includes(c.id))
        .map(
          ({ at }): Span => [
            at,
            Math.min(at + rule.durationMs, ctx.durationMs),
          ],
        )
    : windowsOf(effects, rule.statuses, rule.all);
  let previous: readonly Cast[] | undefined;
  return spans.map(([fromMs, toMs]): WindowResult => {
    const inside = seen.filter(
      (c) =>
        c.at >= fromMs && (rule.sameTimestamp ? c.at <= toMs : c.at < toMs),
    );
    const nominalEnd = fromMs + rule.durationMs;
    const input: AdjustInput = {
      fromMs,
      uptimeMs: rule.durationMs - overlap(ctx.downtime, fromMs, nominalEnd),
      gcdMs: ctx.gcdMs,
      inside,
      previous,
      casts: seen,
      inDowntime: (at) => during(ctx.downtime, at),
      spansOf: (status) => spansOf(effects, status),
    };
    previous = inside;
    const ownGcds = inside.filter((c) => c.gcd);
    const wrongGcds = g?.allowed
      ? ownGcds.filter((c) => !g.allowed?.includes(c.id)).length
      : 0;
    // GCDs that fit in the window's uptime.
    const room = () =>
      Math.ceil(
        (toMs -
          fromMs -
          overlap(ctx.downtime, fromMs, toMs) -
          (g?.stacks ? 0 : WEAVE_DELAY_MS)) /
          ctx.gcdMs,
      );
    const gcds = g && {
      actual: ownGcds.length - wrongGcds,
      expected: Math.max(
        0,
        (g.required ? g.expected : Math.min(g.expected, room())) +
          (g.adjust?.(input) ?? 0),
      ),
    };
    const used = ({ actions, statusEnds, after }: Group) => {
      if (statusEnds === undefined)
        return inside.filter((c) => actions.includes(c.id)).length;
      const from = after
        ? inside.find((c) => after.includes(c.id))
        : ownGcds[0];
      return from
        ? spansOf(effects, statusEnds).filter(
            ([, end]) => end >= from.at && end <= toMs,
          ).length
        : 0;
    };
    const early = opener && fromMs <= opener.withinMs ? opener.add : {};
    const expect = rule.expect ?? [];
    const groups = expect.map((group) => ({
      actual: used(group),
      expected: Math.max(
        0,
        group.per +
          (early[group.actions[0] ?? 0] ?? 0) +
          (rule.adjust?.(input, group) ?? 0),
      ),
    }));
    const limits = groups.filter((_, n) => expect[n]?.limit);
    const over = limits.reduce(
      (n, c) => n + Math.max(0, c.actual - c.expected),
      0,
    );
    const state =
      overlap(ctx.dead, fromMs, toMs) > 0
        ? "dead"
        : nominalEnd > ctx.durationMs && toMs >= ctx.durationMs - END_SLACK_MS
          ? "cut"
          : "counted";
    const missed = [gcds, ...groups.filter((_, n) => !expect[n]?.limit)].reduce(
      (n, c) => n + short(c),
      0,
    );
    return {
      fromMs,
      toMs,
      state,
      gcds,
      wrong: g?.allowed || limits.length ? over + wrongGcds : undefined,
      groups,
      missed: state === "counted" ? missed : 0,
    };
  });
}
