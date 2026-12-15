import type { WindowSeries } from "@review/combat";
import {
  type ActionKind,
  actionInfo,
  type BossProgress,
  type CastBar,
  type CastWindow,
  downtimeSpans,
  type EncounterOutcome,
  type HealingWindow,
  isPlayer,
  type PlayerDeath,
  partyBuffs,
  type ReviveWindow,
  summarizeLog,
  type UptimeWindow,
} from "@review/source-act";
import {
  byMitigationShare,
  mitigationNames,
  type PersonalStatus,
  personalStatuses,
  WHOLE_SHARE,
} from "./statuses";

export type EffectUptime = Readonly<{
  effectId: number;
  name: string;
  // Share of the window the player had this status.
  share: number;
  party: boolean;
  // When the player had it, as [from, to) ms from the window start.
  spans: readonly (readonly [number, number])[];
}>;

export type ReportRow = Readonly<{
  player: number;
  abbreviation: string;
  // Level from the player's 03 line (the synced level in level-synced duties); undefined without one.
  level: number | undefined;
  damage: number;
  dps: number;
  share: number;
  // Uptime share per column of the window's partyBuffs; 0 when the player never had it.
  buffs: readonly number[];
  // The same per column of mergedBuffs.
  mergedBuffs: readonly number[];
  // Every status the player had in the window, highest share first.
  effects: readonly EffectUptime[];
  // Damage enemies dealt to the player (21/22 and DoT ticks).
  taken: number;
  // Direct heals the player and its pets cast, overheal included; HoT ticks are not credited.
  healing: number;
  // Estimated part of healing above the target's missing HP (overhealOf).
  overheal: number;
  // Per action (a pet's apart from the player's own), most damage first, then most casts.
  skills: readonly SkillRow[];
}>;

export type SkillRow = Readonly<{
  actionId: number;
  name: string;
  pet: boolean;
  casts: number;
  damage: number;
  heal: number;
  // Each cast's time from the window start, in order.
  times: readonly number[];
  // When each cast's GCD began (its own cast bar's start, else its time), from the window start; same order as times.
  starts: readonly number[];
  // The matched cast bar's cast time per cast (0 when instant or unmatched); same order as times.
  castMs: readonly number[];
  // Per cast, same order as times: a landed combo step (PlayerCast.combo), and damage on an enemy.
  combo: readonly boolean[];
  hit: readonly boolean[];
  // From the action table (actionInfo); a pet's action is always "other".
  kind: ActionKind;
  // Recast, charges, GCD lock and shared group from actionInfo; undefined for "other".
  recastMs: number | undefined;
  charges: number | undefined;
  gcdMs: number | undefined;
  group: string | undefined;
  // Whether recast and charges are level-cap values (xivanalysis) rather than XIVAPI base ones.
  levelCap: boolean;
}>;

// Who the 25 line names as the source: an enemy by its logged name, another player by number, or nobody.
export type DeathSource =
  | Readonly<{ kind: "enemy"; name: string }>
  | Readonly<{ kind: "player"; player: number }>
  | Readonly<{ kind: "none" }>;

// One line that hit or healed the player before a death; see RecapEntry in source-act.
export type RecapReport = Readonly<{
  // From the death; negative.
  offsetMs: number;
  kind: "action" | "dot" | "hot";
  // Action name as logged; empty for DoT/HoT ticks.
  name: string;
  source: DeathSource;
  damage: number;
  heal: number;
  // Target HP as logged, before the line's effects apply.
  hp: number | undefined;
  maxHp: number | undefined;
}>;

export type DeathReport = Readonly<{
  player: number;
  // From the window start; can pass durationMs when afterEnd.
  offsetMs: number;
  source: DeathSource;
  afterEnd: boolean;
  // Oldest first.
  recap: readonly RecapReport[];
}>;

export type ReportSeries = Readonly<{
  bucketMs: number;
  // Team damage per bucket from the window start.
  total: readonly number[];
  // Sorted by player number.
  players: readonly Readonly<{ player: number; buckets: readonly number[] }>[];
}>;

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

export type BuffColumn = Readonly<{ effectId: number; name: string }>;

// One column per cactbot entry: embolden's party (511) and caster (4D7) ids count as one buff.
export type MergedColumn = Readonly<{ group: string; name: string }>;

export type WindowReport = Readonly<{
  windowId: number;
  // The zone at the window's start; undefined before any 01.
  zone: EncounterOutcome["zone"];
  // Line of the 01 that began this stay in the zone (0 if none); windows of one visit form a group.
  visit: number;
  // From 33 victory and fade signals (outcomes.ts in source-act).
  outcome: EncounterOutcome["outcome"];
  // The main target (largest max HP among enemies hit), its last logged HP and its HP per second; progress.ts.
  progress:
    | Readonly<{
        name: string;
        hp: number;
        maxHp: number;
        curve: readonly number[] | undefined;
      }>
    | undefined;
  startMs: number;
  durationMs: number | undefined;
  status: "summary" | "no-skill-data" | "invalid";
  damage: number;
  dps: number;
  rows: readonly ReportRow[];
  // Party buffs (cactbot partyOnly) that some player in rows had, in cactbot order.
  partyBuffs: readonly BuffColumn[];
  // The same buffs merged per cactbot entry, named after its first column.
  mergedBuffs: readonly MergedColumn[];
  // Player deaths in line order.
  deaths: readonly DeathReport[];
  // Players getting up (Transcendent) in line order, with who raised them when a Raise was logged; revives.ts.
  revives: readonly ReviveReport[];
  // HoT ticks on players in the window; a tick sums every HoT on its target, so it has no single healer.
  hot: number;
  // Damage per second bucket, for windows with a summary.
  series: ReportSeries | undefined;
  // Cast bars of enemies (40 ids) in line order, from the window start.
  enemyCasts: readonly EnemyCast[];
  // Per merged party buff column, in that order: when any player had it, as [from, to) ms from the window start.
  buffBands: readonly BuffBand[];
  // When none of the enemies players hit could be targeted (34 lines; downtimeSpans), from the window start.
  downtime: readonly (readonly [number, number])[];
}>;

export type BuffBand = Readonly<{
  name: string;
  spans: readonly (readonly [number, number])[];
}>;

export type ReviveReport = Readonly<{
  player: number;
  offsetMs: number;
  // Player number of the raiser and the Raise's offset from the window start; undefined without a Raise.
  raiser: number | undefined;
  raiseOffsetMs: number | undefined;
}>;

export type EnemyCast = Readonly<{
  offsetMs: number;
  source: string;
  action: string;
  castMs: number | undefined;
}>;

export type WindowGroup<W> = Readonly<{
  visit: number;
  zone: EncounterOutcome["zone"];
  startMs: number;
  windows: readonly W[];
  clears: number;
  wipes: number;
  // The lowest remaining HP share of a main target among the group's wipes.
  bestWipe: number | undefined;
}>;

// Consecutive windows with the same visit form one group: one stay in one zone, in log order.
export function groupWindows<
  W extends Pick<
    WindowReport,
    "visit" | "zone" | "startMs" | "outcome" | "progress"
  >,
>(windows: readonly W[]): readonly WindowGroup<W>[] {
  const groups: {
    visit: number;
    zone: W["zone"];
    startMs: number;
    windows: W[];
  }[] = [];
  for (const window of windows) {
    const last = groups.at(-1);
    if (last && last.visit === window.visit) last.windows.push(window);
    else
      groups.push({
        visit: window.visit,
        zone: window.zone,
        startMs: window.startMs,
        windows: [window],
      });
  }
  return Object.freeze(
    groups.map((g) =>
      Object.freeze({
        ...g,
        windows: Object.freeze(g.windows),
        clears: g.windows.filter((w) => w.outcome === "clear").length,
        wipes: g.windows.filter((w) => w.outcome === "wipe").length,
        bestWipe: g.windows.reduce<number | undefined>((best, w) => {
          if (w.outcome !== "wipe" || w.progress === undefined) return best;
          const share = w.progress.hp / w.progress.maxHp;
          return best === undefined || share < best ? share : best;
        }, undefined),
      }),
    ),
  );
}

export type Report = Readonly<{
  windows: readonly WindowReport[];
  diagnostics: number;
  // Character name per player number, from the latest 03 line; shown only when the user asks.
  names: Readonly<Record<number, string>>;
}>;

// A window of one of several files: file is the file's position, index its 1-based place in that file.
export type FileWindow = WindowReport &
  Readonly<{ file: number; index: number; key: string }>;

// Groups never span two files; groups of all files come in start time order (ties keep file order).
export function groupFiles(
  reports: readonly (Report | undefined)[],
): readonly WindowGroup<FileWindow>[] {
  const groups = reports.flatMap((report, file) =>
    groupWindows(
      (report?.windows ?? []).map((w, i) =>
        Object.freeze({
          ...w,
          file,
          index: i + 1,
          key: `${file}:${w.windowId}`,
        }),
      ),
    ),
  );
  return Object.freeze(groups.sort((a, b) => a.startMs - b.startMs));
}

const partyOrder = [...partyBuffs.keys()];

function effectsOf(uptime: UptimeWindow | undefined, actor: number) {
  const startMs = uptime?.startMs ?? 0;
  const effects = (uptime?.rows ?? [])
    .filter((row) => Number.parseInt(row.target, 16) === actor)
    .map((row) =>
      Object.freeze({
        effectId: row.effectId,
        name: row.effectName,
        share: row.share,
        party: partyBuffs.has(row.effectId),
        spans: Object.freeze(
          row.spans.map(([from, to]) =>
            Object.freeze([from - startMs, to - startMs] as const),
          ),
        ),
      }),
    );
  effects.sort((a, b) => b.share - a.share || a.effectId - b.effectId);
  return effects;
}

// Two statuses can share a name (embolden 511 for the party, 4D7 on the caster); add the id to tell them apart.
function columnsOf(effects: readonly EffectUptime[][]): BuffColumn[] {
  const found = new Map<number, string>();
  for (const list of effects)
    for (const e of list) if (e.party) found.set(e.effectId, e.name);
  const ids = partyOrder.filter((id) => found.has(id));
  const names = ids.map((id) => found.get(id) ?? "");
  return ids.map((effectId, i) => {
    const name = names[i] ?? "";
    const shared = names.indexOf(name) !== names.lastIndexOf(name);
    return Object.freeze({
      effectId,
      name: shared ? `${name}（${effectId.toString(16).toUpperCase()}）` : name,
    });
  });
}

function mergedOf(found: readonly EffectUptime[][]): MergedColumn[] {
  const names = new Map<number, string>();
  for (const list of found)
    for (const e of list) if (e.party) names.set(e.effectId, e.name);
  const columns = new Map<string, string>();
  for (const id of partyOrder) {
    const group = partyBuffs.get(id) as string;
    const name = names.get(id);
    if (name !== undefined && !columns.has(group)) columns.set(group, name);
  }
  return [...columns].map(([group, name]) => Object.freeze({ group, name }));
}

// Rows are numbered before this runs, so every actor with damage has a number.
function seriesOf(
  window: WindowSeries | undefined,
  players: ReadonlyMap<number, number>,
): ReportSeries | undefined {
  if (window === undefined) return undefined;
  const length = window.actors[0]?.buckets.length ?? 0;
  const total = new Array<number>(length).fill(0);
  for (const { buckets } of window.actors)
    buckets.forEach((v, i) => {
      total[i] = (total[i] as number) + v;
    });
  const list = window.actors
    .map((a) =>
      Object.freeze({ player: players.get(a.actor) ?? 0, buckets: a.buckets }),
    )
    .sort((a, b) => a.player - b.player);
  return Object.freeze({
    bucketMs: window.bucketMs,
    total: Object.freeze(total),
    players: Object.freeze(list),
  });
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

function progressOf(boss: BossProgress | undefined) {
  if (boss === undefined) return undefined;
  const { name, hp, maxHp, curve } = boss;
  return Object.freeze({ name, hp, maxHp, curve });
}

// A cast's own cast bar (20) may start this long before the bar's logged cast time ends: slidecasting and latency.
export const BAR_SLACK_MS = 1000;

// When the GCD of each own cast began: the start of the latest unused cast bar of the same actor and action that
// starts at most castMs + BAR_SLACK_MS before the cast, else the cast's own time.
function startsOf(
  casts: readonly { actionId: number; timeMs: number }[],
  bars: readonly CastBar[],
) {
  const used = new Set<CastBar>();
  return casts.map(({ actionId, timeMs }) => {
    let found: CastBar | undefined;
    for (const b of bars)
      if (
        b.actionId === actionId &&
        b.castMs !== undefined &&
        b.timeMs <= timeMs &&
        timeMs - b.timeMs <= b.castMs + BAR_SLACK_MS &&
        !used.has(b) &&
        (found === undefined || b.timeMs >= found.timeMs)
      )
        found = b;
    if (found) used.add(found);
    return [found?.timeMs ?? timeMs, found?.castMs ?? 0] as const;
  });
}

function skillsOf(
  window: CastWindow | undefined,
  actor: number,
  bars: readonly CastBar[] = [],
) {
  const found = new Map<
    string,
    {
      actionId: number;
      name: string;
      pet: boolean;
      casts: number;
      damage: number;
      heal: number;
      times: number[];
      starts: number[];
      castMs: number[];
      combo: boolean[];
      hit: boolean[];
      kind: ActionKind;
      recastMs: number | undefined;
      charges: number | undefined;
      gcdMs: number | undefined;
      group: string | undefined;
      levelCap: boolean;
    }
  >();
  const own = (window?.casts ?? []).filter(
    (c) => !c.pet && Number.parseInt(c.player, 16) === actor,
  );
  const ownStarts = startsOf(
    own,
    bars.filter((b) => Number.parseInt(b.sourceId, 16) === actor),
  );
  const starts = new Map(
    own.map((c, i) => [c, ownStarts[i] as readonly [number, number]]),
  );
  for (const cast of window?.casts ?? []) {
    if (Number.parseInt(cast.player, 16) !== actor) continue;
    const key = `${cast.pet ? "p" : "s"}${cast.actionId}`;
    let row = found.get(key);
    if (row === undefined) {
      const info = cast.pet ? undefined : actionInfo(cast.actionId);
      row = {
        actionId: cast.actionId,
        name: cast.name,
        pet: cast.pet,
        casts: 0,
        damage: 0,
        heal: 0,
        times: [],
        starts: [],
        castMs: [],
        combo: [],
        hit: [],
        kind: info?.kind ?? "other",
        recastMs: info?.recastMs,
        charges: info?.charges,
        gcdMs: info?.gcdMs,
        group: info?.group,
        levelCap: info?.levelCap ?? false,
      };
      found.set(key, row);
    }
    row.casts++;
    row.damage += cast.damage;
    row.heal += cast.heal;
    row.times.push(cast.timeMs - (window?.startMs ?? 0));
    const [start, castMs] = starts.get(cast) ?? [cast.timeMs, 0];
    row.starts.push(start - (window?.startMs ?? 0));
    row.castMs.push(castMs);
    row.combo.push(cast.combo);
    row.hit.push(cast.damage > 0);
  }
  return Object.freeze(
    [...found.values()]
      .sort(
        (a, b) =>
          b.damage - a.damage || b.casts - a.casts || a.actionId - b.actionId,
      )
      .map((row) =>
        Object.freeze({
          ...row,
          times: Object.freeze(row.times),
          starts: Object.freeze(row.starts),
          castMs: Object.freeze(row.castMs),
          combo: Object.freeze(row.combo),
          hit: Object.freeze(row.hit),
        }),
      ),
  );
}

function figuresOf(window: HealingWindow | undefined, actor: number) {
  const row = window?.rows.find((r) => Number.parseInt(r.player, 16) === actor);
  return {
    taken: row?.taken ?? 0,
    healing: row?.healing ?? 0,
    overheal: row?.overheal ?? 0,
  };
}

// Players are numbered by first appearance in a summary row, then in a death, so the report shows no ids or names.
// Reports built with one players map (actor id to number) keep each player's number across files.
// onWindow runs after each summarized window with a way to build the report read so far; outcomes, deaths and
// revives that come after a window's end may still be missing from it.
// A report of the windows so far and the player map its numbers come from (reading can stop and go on with it).
export type Snapshot = Readonly<{
  report: Report;
  players: ReadonlyMap<number, number>;
}>;

export function buildReport(
  chunks: Iterable<Uint8Array>,
  players = new Map<number, number>(),
  onWindow?: (snapshot: () => Snapshot) => void,
): Report {
  const windows: Omit<
    WindowReport,
    "deaths" | "revives" | "zone" | "visit" | "outcome" | "progress"
  >[] = [];
  const progress = new Map<number, BossProgress>();
  // A window's outcome can wait for lines after its summary, so outcomes are joined at the end too.
  const outcomes = new Map<number, EncounterOutcome>();
  // Revives and the main target are numbered with the deaths, at the end.
  const revives = new Map<number, ReviveWindow>();
  const names = new Map<number, string>();
  // Deaths just after a window's end arrive after its summary, so they are joined at the end.
  const deaths = new Map<number, PlayerDeath[]>();
  let diagnostics = 0;
  // Builds the report from what has been read; numbers for new players are added to the given map.
  const assemble = (players: Map<number, number>): Report => {
    const number = (id: string) => {
      const actor = Number.parseInt(id, 16);
      if (!players.has(actor)) players.set(actor, players.size + 1);
      return players.get(actor) ?? 0;
    };
    const sourceOf = (sourceId: string, sourceName: string): DeathSource => {
      const id = Number.parseInt(sourceId, 16);
      if (isPlayer(id))
        return Object.freeze({ kind: "player", player: number(sourceId) });
      if (id === 0xe0000000 || sourceName === "")
        return Object.freeze({ kind: "none" });
      return Object.freeze({ kind: "enemy", name: sourceName });
    };
    const reports = windows.map((window) =>
      Object.freeze({
        ...window,
        zone: outcomes.get(window.windowId)?.zone,
        visit: outcomes.get(window.windowId)?.visit ?? 0,
        outcome: outcomes.get(window.windowId)?.outcome ?? "unknown",
        progress: progressOf(
          window.status === "summary"
            ? progress.get(window.windowId)
            : undefined,
        ),
        deaths: Object.freeze(
          (deaths.get(window.windowId) ?? []).map((death) =>
            Object.freeze({
              player: number(death.player),
              offsetMs: death.timeMs - window.startMs,
              source: sourceOf(death.sourceId, death.sourceName),
              afterEnd: death.afterEnd,
              recap: Object.freeze(
                death.recap.map((e) =>
                  Object.freeze({
                    offsetMs: e.timeMs - death.timeMs,
                    kind: e.kind,
                    name: e.name,
                    source: sourceOf(e.sourceId, e.sourceName),
                    damage: e.damage,
                    heal: e.heal,
                    hp: e.hp,
                    maxHp: e.maxHp,
                  }),
                ),
              ),
            }),
          ),
        ),
        revives: Object.freeze(
          (revives.get(window.windowId)?.revives ?? []).map((r) =>
            Object.freeze({
              player: number(r.player),
              offsetMs: r.timeMs - window.startMs,
              raiser: r.raiser === undefined ? undefined : number(r.raiser),
              raiseOffsetMs:
                r.raiseMs === undefined
                  ? undefined
                  : r.raiseMs - window.startMs,
            }),
          ),
        ),
      }),
    );
    const named: Record<number, string> = {};
    for (const [actor, player] of players) {
      const name = names.get(actor);
      if (name !== undefined) named[player] = name;
    }
    return Object.freeze({
      windows: Object.freeze(reports),
      diagnostics,
      names: Object.freeze(named),
    });
  };
  for (const item of summarizeLog(chunks, partyBuffs)) {
    if (item.type === "death") {
      const { windowId } = item.death;
      if (windowId === undefined) continue;
      const list = deaths.get(windowId) ?? [];
      list.push(item.death);
      deaths.set(windowId, list);
      continue;
    }
    if (item.type === "outcome") {
      outcomes.set(item.outcome.windowId, item.outcome);
      continue;
    }
    if (item.type === "name") {
      names.set(Number.parseInt(item.name.id, 16), item.name.name);
      continue;
    }
    if (item.type === "diagnostic") {
      diagnostics++;
      continue;
    }
    const { uptime, healing: healed, series, casts, bars, targetable } = item;
    const { windowId, startMs, endMs, skills } = item.result;
    if (item.progress) progress.set(windowId, item.progress);
    if (item.revives) revives.set(windowId, item.revives);
    const summary = skills.status === "summary" ? skills.summary : undefined;
    const effects = (summary?.rows ?? []).map((row) =>
      effectsOf(uptime, row.actor),
    );
    const partyBuffs = columnsOf(effects);
    const mergedBuffs = mergedOf(effects);
    const groups = uptime?.groups ?? [];
    const rows = (summary?.rows ?? []).map((row, i) => {
      if (!players.has(row.actor)) players.set(row.actor, players.size + 1);
      const own = effects[i] ?? [];
      return Object.freeze({
        player: players.get(row.actor) ?? 0,
        abbreviation: row.abbreviation,
        level: row.level,
        damage: row.damage,
        dps: row.dps,
        share: row.damage / (summary?.damage || 1),
        buffs: Object.freeze(
          partyBuffs.map(
            (c) => own.find((e) => e.effectId === c.effectId)?.share ?? 0,
          ),
        ),
        mergedBuffs: Object.freeze(
          mergedBuffs.map(
            (c) =>
              groups.find(
                (g) =>
                  g.group === c.group &&
                  Number.parseInt(g.target, 16) === row.actor,
              )?.share ?? 0,
          ),
        ),
        effects: Object.freeze(own),
        ...figuresOf(healed, row.actor),
        skills: skillsOf(casts, row.actor, bars?.bars),
      });
    });
    const bands = uptime?.bands ?? [];
    const buffBands = mergedBuffs.flatMap((c) => {
      const band = bands.find((b) => b.group === c.group);
      if (!band) return [];
      return [
        Object.freeze({
          name: c.name,
          spans: Object.freeze(
            band.spans.map(([from, to]) =>
              Object.freeze([from - startMs, to - startMs] as const),
            ),
          ),
        }),
      ];
    });
    windows.push({
      windowId,
      startMs,
      durationMs: endMs === undefined ? undefined : endMs - startMs,
      status: skills.status,
      damage: summary?.damage ?? 0,
      dps: summary?.dps ?? 0,
      rows: Object.freeze(rows),
      partyBuffs: Object.freeze(partyBuffs),
      mergedBuffs: Object.freeze(mergedBuffs),
      hot: healed?.hot ?? 0,
      series:
        skills.status === "summary" ? seriesOf(series, players) : undefined,
      buffBands: Object.freeze(buffBands),
      downtime:
        endMs === undefined
          ? Object.freeze([])
          : Object.freeze(
              downtimeSpans(
                targetable?.toggles ?? [],
                progress.get(windowId)?.enemies ?? [],
                startMs,
                endMs,
              ).map(([a, b]) =>
                Object.freeze([a - startMs, b - startMs] as const),
              ),
            ),
      enemyCasts: Object.freeze(
        (bars?.bars ?? [])
          .filter((b) => b.sourceId.startsWith("40"))
          .map((b) =>
            Object.freeze({
              offsetMs: b.timeMs - startMs,
              source: b.sourceName,
              action: b.actionName,
              castMs: b.castMs,
            }),
          ),
      ),
    });
    // A copy keeps the numbers the final report gives players seen only in deaths or revives.
    onWindow?.(() => {
      const copy = new Map(players);
      return Object.freeze({ report: assemble(copy), players: copy });
    });
  }
  return assemble(players);
}

export type CursorInfo = Readonly<{
  // The series bucket under the cursor and its damage per second (team, or the player when one is given).
  bucket: number;
  dps: number;
  // Main target HP share at the end of that bucket (BossProgress.curve); undefined without a curve.
  hpShare: number | undefined;
  // Enemy casts whose bar covers the moment, as "source：action", once each.
  casting: readonly string[];
  // Party buff columns with any player under them at the moment.
  buffs: readonly string[];
  // The player's latest own cast at or before the moment; undefined for the team or before the first cast.
  last: Readonly<{ name: string; offsetMs: number }> | undefined;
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
  const casting = new Set<string>();
  for (const c of window.enemyCasts)
    if (
      c.castMs !== undefined &&
      c.offsetMs <= atMs &&
      atMs <= c.offsetMs + c.castMs
    )
      casting.add(`${c.source}：${c.action || "（無名稱）"}`);
  let last: { name: string; offsetMs: number } | undefined;
  if (who !== "team")
    for (const k of window.rows.find((r) => r.player === who)?.skills ?? [])
      for (const t of k.times)
        if (t <= atMs && (last === undefined || t > last.offsetMs))
          last = { name: k.name, offsetMs: t };
  return Object.freeze({
    bucket,
    dps: ((buckets?.[bucket] ?? 0) * 1000) / step,
    hpShare: hp === undefined || !p?.maxHp ? undefined : hp / p.maxHp,
    casting: [...casting],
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
// reason; the page lists them so an empty part of the timeline never goes unexplained.
export function timelineGaps(w: WindowReport, player?: number): string[] {
  const gaps: string[] = [];
  if (!w.progress) gaps.push("敵人 HP 線：沒有被玩家打到的敵人");
  else if (!w.progress.curve) gaps.push("敵人 HP 線：主要目標沒有逐秒 HP 紀錄");
  if (w.enemyCasts.length === 0)
    gaps.push("敵方詠唱：紀錄裡沒有敵人的詠唱（20 行）");
  if (w.downtime.length === 0)
    gaps.push("無法選取時段：這場敵人沒有全部無法選取的時候");
  if (w.buffBands.length === 0) gaps.push("團隊增益：沒有隊員身上有團隊增益");
  const row =
    player === undefined ? undefined : w.rows.find((r) => r.player === player);
  if (!row) return gaps;
  if (row.skills.length === 0)
    gaps.push("施放：這場沒有這位玩家的施放紀錄（可能在隊伍名單中但沒有出手）");
  if (personalStatuses(row, mitigationNames(w.rows)).list.length === 0)
    gaps.push("狀態：沒有可畫的狀態（團隊增益與幾乎整場都在的狀態不列）");
  return gaps;
}
