import type {
  DeathReport,
  EnemyCast,
  RecapReport,
  ReportRow,
  ReportSeries,
  WindowReport,
} from "./report";
import {
  byMitigationShare,
  mitigationNames,
  type PersonalStatus,
  personalStatuses,
  WHOLE_SHARE,
} from "./statuses";

// Casts of one source name and action that start within 500 ms of the group's first, as several hidden actors
// casting one mechanic; count is how many merged. In start order.
export function mergeCasts(casts: readonly EnemyCast[], withinMs = 500) {
  const groups: (EnemyCast & { count: number })[] = [];
  const open = new Map<string, EnemyCast & { count: number }>();
  for (const cast of casts) {
    const key = `${cast.source}\u0000${cast.action}`;
    const group = open.get(key);
    if (group && cast.offsetMs - group.offsetMs <= withinMs) {
      group.count++;
      continue;
    }
    const next = { ...cast, count: 1 };
    groups.push(next);
    open.set(key, next);
  }
  return groups.map((g) => Object.freeze(g));
}

// Damage per player between two bucket edges [from, to), with DPS over the range's own length; the last bucket
// may be cut short by the window end, so the length is capped at durationMs. Most damage first, then player number.
export function rangeStats(
  series: ReportSeries,
  durationMs: number,
  fromMs: number,
  toMs: number,
) {
  const first = Math.max(0, Math.floor(fromMs / series.bucketMs));
  const last = Math.min(series.total.length, Math.ceil(toMs / series.bucketMs));
  const startMs = first * series.bucketMs;
  const endMs = Math.min(durationMs, last * series.bucketMs);
  const seconds = Math.max(0, endMs - startMs) / 1000;
  const sum = (b: readonly number[]) => {
    let total = 0;
    for (let i = first; i < last; i++) total += b[i] as number;
    return total;
  };
  const damage = sum(series.total);
  const rows = series.players
    .map((p) => {
      const d = sum(p.buckets);
      return {
        player: p.player,
        damage: d,
        dps: seconds > 0 ? d / seconds : 0,
        share: damage > 0 ? d / damage : 0,
      };
    })
    .sort((a, b) => b.damage - a.damage || a.player - b.player);
  return {
    startMs,
    endMs,
    damage,
    dps: seconds > 0 ? damage / seconds : 0,
    rows,
  };
}

// Merges buckets into at most maxBars bars; each bar is damage per second over its own span, so a last bar cut
// short by the window end is not understated.
export function binSeries(
  buckets: readonly number[],
  bucketMs: number,
  durationMs: number,
  maxBars: number,
) {
  const per = Math.max(1, Math.ceil(buckets.length / maxBars));
  const binMs = per * bucketMs;
  const dps: number[] = [];
  for (let i = 0; i < buckets.length; i += per) {
    let sum = 0;
    for (let j = i; j < i + per && j < buckets.length; j++)
      sum += buckets[j] as number;
    const span = Math.min(binMs, durationMs - (i / per) * binMs);
    dps.push(span > 0 ? sum / (span / 1000) : 0);
  }
  return { binMs, dps };
}

export type CursorInfo = Readonly<{
  // The series bucket under the cursor and its damage per second (team, or the player when one is given).
  bucket: number;
  dps: number;
  // Main target HP share at the end of that bucket (BossProgress.curve); undefined without a curve.
  hpShare: number | undefined;
  // Enemy casts whose bar covers the moment, once per source and action.
  casting: readonly Pick<
    EnemyCast,
    "source" | "owner" | "actionId" | "action"
  >[];
  // Party buff columns with any player under them at the moment.
  buffs: readonly string[];
  // The player's latest own cast at or before the moment; undefined for the team or before the first cast.
  last:
    | Readonly<{ actionId: number; name: string; offsetMs: number }>
    | undefined;
}>;

// What every lane of the timeline shows at one moment (ms from the window start), for the shared cursor.
export function cursorInfo(
  window: Pick<
    WindowReport,
    "series" | "progress" | "enemyCasts" | "buffBands" | "rows"
  >,
  who: number | "team",
  atMs: number,
): CursorInfo {
  const step = window.series?.bucketMs ?? 1000;
  const bucket = Math.max(0, Math.floor(atMs / step));
  const buckets =
    who === "team"
      ? window.series?.total
      : window.series?.players.find((p) => p.player === who)?.buckets;
  const p = window.progress;
  const hp = p?.curve?.[Math.min(bucket, p.curve.length - 1)];
  const casting = new Map<string, CursorInfo["casting"][number]>();
  for (const c of window.enemyCasts)
    if (
      c.castMs !== undefined &&
      c.offsetMs <= atMs &&
      atMs <= c.offsetMs + c.castMs
    )
      casting.set(`${c.source}\0${c.actionId}\0${c.action}`, {
        source: c.source,
        ...(c.owner && { owner: c.owner }),
        actionId: c.actionId,
        action: c.action,
      });
  let last: { actionId: number; name: string; offsetMs: number } | undefined;
  if (who !== "team")
    for (const k of window.rows.find((r) => r.player === who)?.skills ?? [])
      for (const t of k.times)
        if (t <= atMs && (last === undefined || t > last.offsetMs))
          last = { actionId: k.actionId, name: k.name, offsetMs: t };
  return Object.freeze({
    bucket,
    dps: ((buckets?.[bucket] ?? 0) * 1000) / step,
    hpShare: hp === undefined || !p?.maxHp ? undefined : hp / p.maxHp,
    casting: [...casting.values()],
    buffs: window.buffBands
      .filter((b) => b.spans.some(([a, z]) => a <= atMs && atMs < z))
      .map((b) => b.name),
    last,
  });
}

// Phases: the stretches between spans with no targetable enemy (window.downtime), numbered from 1.
// One phase covering the window when there is no downtime.
export function windowPhases(
  window: Pick<WindowReport, "downtime" | "durationMs">,
): readonly (readonly [number, number])[] {
  const end = window.durationMs ?? 0;
  const out: [number, number][] = [];
  let at = 0;
  for (const [a, b] of window.downtime) {
    if (a > at) out.push([at, Math.min(a, end)]);
    at = Math.max(at, b);
  }
  if (at < end) out.push([at, end]);
  return out;
}

export type WindowEvent = Readonly<
  | { kind: "phase"; offsetMs: number; phase: number }
  | { kind: "downtime"; offsetMs: number; toMs: number }
  | {
      kind: "death";
      offsetMs: number;
      player: number;
      deathIndex: number;
      // The hit at or above the player's HP closest before the death, else the last damage; undefined without one.
      blow: RecapReport | undefined;
    }
  | {
      kind: "revive";
      offsetMs: number;
      player: number;
      raiser: number | undefined;
    }
>;

// The window's main events in time order: phase starts (only with more than one phase), downtime, deaths with
// their likely killing blow, and revives.
export function windowEvents(
  window: Pick<WindowReport, "downtime" | "durationMs" | "deaths" | "revives">,
): readonly WindowEvent[] {
  const phases = windowPhases(window);
  const out: WindowEvent[] = [];
  if (phases.length > 1)
    for (const [i, [from]] of phases.entries())
      out.push({ kind: "phase", offsetMs: from, phase: i + 1 });
  for (const [a, b] of window.downtime)
    out.push({ kind: "downtime", offsetMs: a, toMs: b });
  window.deaths.forEach((d, deathIndex) => {
    const blow = killingBlow(d);
    out.push({
      kind: "death",
      offsetMs: d.offsetMs,
      player: d.player,
      deathIndex,
      blow,
    });
  });
  for (const r of window.revives)
    out.push({
      kind: "revive",
      offsetMs: r.offsetMs,
      player: r.player,
      raiser: r.raiser,
    });
  const order = { phase: 0, downtime: 1, death: 2, revive: 3 } as const;
  return out.sort(
    (a, b) => a.offsetMs - b.offsetMs || order[a.kind] - order[b.kind],
  );
}

// The likely killing blow: the last hit at least the HP logged before it, else the last hit.
export function killingBlow(death: Pick<DeathReport, "recap">) {
  const hits = death.recap.filter((e) => e.damage > 0);
  return (
    hits.findLast((e) => e.hp !== undefined && e.damage >= e.hp) ?? hits.at(-1)
  );
}

// HP share over the rangeMs before a death as step points [x, y] in [0, 1]: each logged HP holds until the
// next one, then it drops to 0 at the death (x = 1).
export function hpSteps(
  recap: readonly RecapReport[],
  rangeMs: number,
): readonly (readonly [number, number])[] {
  const clip = (v: number) => Math.min(1, Math.max(0, v));
  const known = recap.filter((e) => e.hp !== undefined && e.maxHp);
  const out: [number, number][] = [];
  for (const e of known) {
    const x = clip((e.offsetMs + rangeMs) / rangeMs);
    const y = clip((e.hp ?? 0) / (e.maxHp || 1));
    const last = out.at(-1);
    if (last) out.push([x, last[1]]);
    out.push([x, y]);
  }
  const last = out.at(-1);
  if (last) out.push([1, last[1]], [1, 0]);
  return out;
}

// Statuses the player held just before atMs (from < atMs <= to), whole-window ones left out; mitigation first.
export function statusesAt(
  row: Pick<ReportRow, "effects">,
  atMs: number,
  names: ReadonlySet<string>,
): readonly PersonalStatus[] {
  return row.effects
    .filter(
      (e) =>
        e.share < WHOLE_SHARE &&
        e.spans.some(([from, to]) => from < atMs && atMs <= to),
    )
    .map((e) => Object.freeze({ ...e, mitigation: names.has(e.name) }))
    .sort(byMitigationShare);
}

// Timeline rows that are not drawn for a window (and, for a player, on the personal track), each with the
// reason as a message key (gap.<key>); the page lists them so an empty part of the timeline never goes unexplained.
export function timelineGaps(w: WindowReport, player?: number): string[] {
  const gaps: string[] = [];
  if (!w.progress) gaps.push("hpNone");
  else if (!w.progress.curve) gaps.push("hpCurve");
  if (w.enemyCasts.length === 0) gaps.push("casts");
  if (w.downtime.length === 0) gaps.push("downtime");
  if (w.buffBands.length === 0) gaps.push("buffs");
  const row =
    player === undefined ? undefined : w.rows.find((r) => r.player === player);
  if (!row) return gaps;
  if (row.skills.length === 0) gaps.push("playerCasts");
  if (personalStatuses(row, mitigationNames(w.rows)).list.length === 0)
    gaps.push("statuses");
  return gaps;
}

const AXIS_STEPS = [5000, 15000, 30000, 60000, 120000, 300000, 600000];

// Time axis labels: multiples of the smallest round step that gives at most `max` labels from 0 to the span.
// Past the longest step, the step grows in whole multiples of it, as a shared report's span can be anything.
export function axisTicks(spanMs: number, max: number): readonly number[] {
  const longest = AXIS_STEPS.at(-1) as number;
  const step =
    AXIS_STEPS.find((s) => Math.floor(spanMs / s) + 1 <= max) ??
    Math.ceil(spanMs / Math.max(1, max - 1) / longest) * longest;
  return Array.from(
    { length: Math.floor(spanMs / step) + 1 },
    (_, i) => i * step,
  );
}

// A time in the pull as the timeline writes it: minutes and whole seconds (8:42).
export const clock = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

// Where a moment sits along the time axis: its share of the span as a CSS percentage, kept on the axis.
export const place = (ms: number, spanMs: number) =>
  `${spanMs > 0 ? Math.min(100, Math.max(0, (ms / spanMs) * 100)) : 0}%`;

// A stretch of the pull the axis shows instead of the whole span, ms from the window start.
export type View = readonly [number, number];

// Zooming to a range shows it with this much on each side, so what led into it stays in sight.
export const VIEW_PAD_MS = 15000;

export const viewOf = (
  range: readonly [number, number],
  spanMs: number,
): View => [
  Math.max(0, range[0] - VIEW_PAD_MS),
  Math.min(spanMs, range[1] + VIEW_PAD_MS),
];

// Positions along the axis for the whole span or a view of it. In a view, places outside it fall outside 0–100%
// (lanes clip them); the whole span keeps every place on the axis.
export function scaleOf(spanMs: number, view?: View | undefined) {
  const from = view?.[0] ?? 0;
  const length = Math.max(1, (view?.[1] ?? spanMs) - from);
  const share = (ms: number) => ((ms - from) / length) * 100;
  return {
    from,
    length,
    left: (ms: number) => (view ? `${share(ms)}%` : place(ms, spanMs)),
    width: (a: number, b: number) =>
      `${Math.max(0, ((Math.min(b, spanMs) - a) / length) * 100)}%`,
    // The ms under a share (0–1) of the axis.
    at: (fraction: number) =>
      from + Math.min(1, Math.max(0, fraction)) * length,
    // Round axis labels inside the view, at most max of them.
    ticks: (max: number) => {
      if (!view) return axisTicks(spanMs, max);
      const [, step = length] = axisTicks(length, max);
      const out: number[] = [];
      for (
        let ms = Math.ceil(from / step) * step;
        ms <= from + length;
        ms += step
      )
        out.push(ms);
      return out;
    },
  };
}

export type TimelineState = Readonly<{
  cursor: number | undefined;
  range: readonly [number, number] | undefined;
}>;

// The timeline's keys: arrows move the cursor 1 s (Shift: 10 s), Home and End go to the ends, [ and ] put the
// range's start or end at the cursor (a new range runs to the end), Escape clears the range. undefined for other keys.
export function timelineKey(
  key: string,
  shift: boolean,
  state: TimelineState,
  spanMs: number,
): TimelineState | undefined {
  const at = state.cursor ?? state.range?.[0] ?? 0;
  const step = shift ? 10000 : 1000;
  const moves: Record<string, number> = {
    ArrowLeft: at - step,
    ArrowRight: at + step,
    Home: 0,
    End: spanMs,
  };
  if (key in moves)
    return {
      cursor: Math.min(spanMs, Math.max(0, moves[key] ?? 0)),
      range: state.range,
    };
  if (key === "[" || key === "]") {
    const next: [number, number] = state.range
      ? [...state.range]
      : [at, spanMs];
    next[key === "[" ? 0 : 1] = at;
    const range: [number, number] = [Math.min(...next), Math.max(...next)];
    return { cursor: at, range: range[1] > range[0] ? range : undefined };
  }
  if (key === "Escape" && state.range)
    return { cursor: state.cursor, range: undefined };
  return undefined;
}

// One end of the range moved to atMs by its handle; it stops MIN_RANGE_MS short of the other end.
export function moveEdge(
  range: readonly [number, number],
  edge: 0 | 1,
  atMs: number,
  spanMs: number,
): [number, number] {
  const gap = Math.min(MIN_RANGE_MS, spanMs);
  return edge === 0
    ? [Math.max(0, Math.min(atMs, range[1] - gap)), range[1]]
    : [range[0], Math.min(spanMs, Math.max(atMs, range[0] + gap))];
}

// The narrowest range a pinch can zoom to.
export const MIN_RANGE_MS = 2000;

// The range after a pinch of `scale` (> 1 in, < 1 out) around centerMs, starting from `range` (the whole window
// when none): the moment under the fingers keeps its relative place. Clamped to the window; undefined once it
// covers the whole window again.
export function zoomRange(
  range: readonly [number, number] | undefined,
  spanMs: number,
  centerMs: number,
  scale: number,
): [number, number] | undefined {
  const [from, to] = range ?? [0, spanMs];
  const width = Math.min(
    spanMs,
    Math.max(Math.min(MIN_RANGE_MS, spanMs), (to - from) / scale),
  );
  if (width >= spanMs) return undefined;
  const at = (centerMs - from) / (to - from);
  const start = Math.min(spanMs - width, Math.max(0, centerMs - at * width));
  return [start, start + width];
}

// The range moved by deltaMs, keeping its width inside the window.
export function panRange(
  range: readonly [number, number],
  spanMs: number,
  deltaMs: number,
): [number, number] {
  const width = range[1] - range[0];
  const start = Math.min(spanMs - width, Math.max(0, range[0] + deltaMs));
  return [start, start + width];
}

// A touch that lasted under 500 ms and moved under 10 px counts as a tap.
export function isTap(dxPx: number, dyPx: number, ms: number): boolean {
  return Math.hypot(dxPx, dyPx) < 10 && ms < 500;
}
