import {
  type ActionKind,
  type ActorOwner,
  actionInfo,
  type BossProgress,
  type CastBar,
  deepFreeze,
  downtimeSpans,
  type EncounterOutcome,
  entry,
  hex8,
  isPlayer,
  isPvpAction,
  NO_TARGET,
  type PlayerCast,
  type PlayerDeath,
  parseId,
  partyBuffs,
  type ReviveWindow,
  summarizeLog,
  type UptimeRow,
  type WindowItem,
} from "@review/source-act";
import type { Patch } from "./patch";
import { type RaidwideReport, raidwidesOf } from "./raidwides";

export type EffectUptime = Readonly<{
  effectId: number;
  name: string;
  // Share of the window the player had this status.
  share: number;
  party: boolean;
  // When the player had it, as [from, to) ms from the window start.
  spans: readonly (readonly [number, number])[];
  // For a party buff: when the player had one they gave themselves (UptimeRow.own), if that is not all of spans.
  own?: readonly (readonly [number, number])[];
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
  heals: readonly HealReport[];
  // Damage that other actors' percentage party buffs added to this player's hits, and that this player's buffs
  // added to other players' hits (damage-buffs.ts in source-act). nDPS leaves out external; rDPS adds given.
  external: number;
  given: number;
  // The part of external from single-target buffs (cards, Standard Finish, Devilment); aDPS leaves out only this.
  single: number;
  // Per action (a pet's apart from the player's own), most damage first, then most casts.
  skills: readonly SkillRow[];
  // The player's own 26/30 lines on any target, in line order; at is ms after the window start.
  statusEvents: readonly OwnStatus[];
  // The player's own cancelled casts (23 lines) in line order, from the window start.
  cancels: readonly OwnCancel[];
}>;

// A cast the player stopped; missedMs is the cast time lost before it (CastCancel in source-act).
export type OwnCancel = Readonly<{
  offsetMs: number;
  actionId: number;
  name: string;
  missedMs: number;
}>;

export type OwnStatus = Readonly<{
  kind: "add" | "remove";
  effectId: number;
  // True when the target is the player itself (procs); false for enemies or others (DoTs).
  self: boolean;
  // 8 uppercase hex digits.
  targetId: string;
  at: number;
  durationMs: number | undefined;
  count: number;
}>;

export type HealReport = Readonly<{
  offsetMs: number;
  actionId: number;
  // Player number, or 0 when the target has no number.
  target: number;
  pet: boolean;
  amount: number;
  overheal: number;
  hpKnown: boolean;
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
  // First normal enemy damage bonus per cast; undefined when no readable normal damage landed.
  bonusPercent?: readonly (number | undefined)[];
  // The player's MP on each cast's line, before the cast's cost (PlayerCast.mp); same order as times.
  mp: readonly (number | undefined)[];
  // Distinct non-player targets of each cast (PlayerCast.enemies); same order as times.
  enemies: readonly (readonly string[])[];
  // From the action table (actionInfo); a pet's action is always "other".
  kind: ActionKind;
  // Recast, charges, GCD lock and shared group from actionInfo; undefined for "other".
  recastMs: number | undefined;
  charges: number | undefined;
  gcdMs: number | undefined;
  group: string | undefined;
  // Whether recast and charges hold at the player's level (traits, xivanalysis) rather than XIVAPI base ones.
  levelCap: boolean;
}>;

// A player's pet or companion: the owner's player number (0 when it has none) and whether the owner may have typed
// its name (ActorOwner.custom in source-act).
export type NpcOwner = Readonly<{ player: number; custom: boolean }>;

// Who the 25 line names as the source: an enemy by its logged name, another player by number, or nobody. An NPC a
// player owns (03 owner field at that line) is an enemy with owner.
export type DeathSource =
  | Readonly<{ kind: "enemy"; name: string; owner?: NpcOwner }>
  | Readonly<{ kind: "player"; player: number }>
  | Readonly<{ kind: "none" }>;

// One line that hit or healed the player before a death.
export type RecapReport = Readonly<{
  // From the death; negative.
  offsetMs: number;
  kind: "action" | "dot" | "hot";
  // Action id for an action, effect id for a tick.
  actionId: number;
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

export type BuffColumn = Readonly<{ effectId: number; name: string }>;

// One column per cactbot entry: embolden's party (511) and caster (4D7) ids count as one buff.
export type MergedColumn = Readonly<{ group: string; name: string }>;

export type WindowReport = Readonly<{
  windowId: number;
  // The version whose rules apply, when not 7.3. Set for display (patch.ts), never in a stored report.
  patch?: Patch;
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
  // Damage that buffs of actors outside rows (not credited with damage here) added to members' hits.
  givenOutside: number;
  // Damage per second bucket, for windows with a summary.
  series: ReportSeries | undefined;
  // Cast bars of enemies (40 ids) in line order, from the window start.
  enemyCasts: readonly EnemyCast[];
  // Per merged party buff column, in that order: when any player had it, as [from, to) ms from the window start.
  buffBands: readonly BuffBand[];
  // When none of the enemies players hit could be hit (34, 03, 25, 04 lines; downtimeSpans), from the window start.
  downtime: readonly (readonly [number, number])[];
  // The downtime spans that are not proven: never-hit enemies (open, by name) could be targeted in them.
  downtimeLikely: readonly Readonly<{
    fromMs: number;
    toMs: number;
    open: readonly string[];
  }>[];
  // Enemy actions that hit most members, with the mitigation then (raidwides.ts).
  raidwides: readonly RaidwideReport[];
  // 25 lines of enemies (40 ids, no player pets) in the window, from the window start.
  enemyDeaths: readonly Readonly<{ targetId: string; offsetMs: number }>[];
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
  // When a player owns the caster.
  owner?: NpcOwner;
  actionId: number;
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
  const groups: W[][] = [];
  for (const window of windows) {
    const last = groups.at(-1);
    if (last?.[0]?.visit === window.visit) last.push(window);
    else groups.push([window]);
  }
  return deepFreeze(
    groups.map((own) => {
      const { visit, zone, startMs } = own[0] as W;
      const wipes = own.filter((w) => w.outcome === "wipe");
      const left = wipes.flatMap(({ progress: p }) =>
        p ? [p.hp / p.maxHp] : [],
      );
      return {
        visit,
        zone,
        startMs,
        windows: own,
        clears: own.filter((w) => w.outcome === "clear").length,
        wipes: wipes.length,
        bestWipe: left.length ? Math.min(...left) : undefined,
      };
    }),
  );
}

export type Report = Readonly<{
  windows: readonly WindowReport[];
  // Lines that could not be read, in the whole file; a slice of one window leaves it out (report-slice.ts).
  diagnostics?: number;
  // Character name per player number, from the latest 03 line; shown only when the user asks.
  // A slice keeps the names of the players windowPlayers (report-slice.ts) finds in its windows.
  names: Readonly<Record<number, string>>;
  // Only in a slice of one window: player number to the member number its whole fight gave (memberNumbers), so
  // labels with names off match the full report. buildReport never sets it.
  fightNumbers?: Readonly<Record<number, number>>;
}>;

// A window of one of several files: file is the file's position, index its 1-based place in that file.
export type FileWindow = WindowReport &
  Readonly<{ file: number; index: number; key: string }>;

// One wrapper per window object and file, so memos keyed by window survive progress updates.
const wrapped = new WeakMap<WindowReport, Map<string, FileWindow>>();

// Groups never span two files; groups of all files come in start time order (ties keep file order).
export function groupFiles(
  reports: readonly (Report | undefined)[],
): readonly WindowGroup<FileWindow>[] {
  const wrap = (w: WindowReport, file: number, index: number) => {
    const known = wrapped.get(w) ?? new Map<string, FileWindow>();
    wrapped.set(w, known);
    return entry(known, `${file}:${index}`, () =>
      deepFreeze({ ...w, file, index, key: `${file}:${w.windowId}` }),
    );
  };
  const groups = reports.flatMap((report, file) =>
    groupWindows((report?.windows ?? []).map((w, i) => wrap(w, file, i + 1))),
  );
  return Object.freeze(groups.sort((a, b) => a.startMs - b.startMs));
}

// A window's items by the actor they belong to.
function byActor<T>(
  items: readonly T[] | undefined,
  actorOf: (item: T) => string,
) {
  const lists = new Map<string, T[]>();
  for (const item of items ?? [])
    entry(lists, actorOf(item), () => []).push(item);
  return (actor: string): readonly T[] => lists.get(actor) ?? [];
}

const effectsOf = (rows: readonly UptimeRow[], startMs: number) =>
  rows
    .map((row): EffectUptime => {
      const offsets = (spans: UptimeRow["spans"]) =>
        spans.map(([from, to]) => [from - startMs, to - startMs] as const);
      const party = partyBuffs.has(row.effectId);
      const spans = offsets(row.spans);
      const own = offsets(row.own);
      return {
        effectId: row.effectId,
        name: row.effectName,
        share: row.share,
        party,
        spans,
        ...(party && String(own) !== String(spans) && { own }),
      };
    })
    .sort((a, b) => b.share - a.share || a.effectId - b.effectId);

// The party buffs some member had, in cactbot order: each id, and each group under its first id's name. Two statuses
// can share a name (embolden 511 for the party, 4D7 on the caster); the id is added to tell them apart.
function columnsOf(effects: readonly EffectUptime[]) {
  const names = new Map(
    effects.flatMap((e) => (e.party ? [[e.effectId, e.name]] : [])),
  );
  const found = [...partyBuffs].flatMap(([effectId, group]) => {
    const name = names.get(effectId);
    return name === undefined ? [] : [{ effectId, group, name }];
  });
  const merged = new Map<string, string>();
  for (const { group, name } of found)
    if (!merged.has(group)) merged.set(group, name);
  return {
    partyBuffs: found.map(({ effectId, name }) => ({
      effectId,
      name:
        found.filter((c) => c.name === name).length > 1
          ? `${name}（${effectId.toString(16).toUpperCase()}）`
          : name,
    })),
    mergedBuffs: [...merged].map(([group, name]) => ({ group, name })),
  };
}

function seriesOf(series: WindowItem["series"]): ReportSeries | undefined {
  if (series === undefined) return undefined;
  const total = new Array<number>(series.actors[0]?.buckets.length ?? 0).fill(
    0,
  );
  for (const { buckets } of series.actors)
    for (const [i, v] of buckets.entries()) total[i] = (total[i] as number) + v;
  return {
    bucketMs: series.bucketMs,
    total,
    players: series.actors.map((a) => ({
      player: a.actor,
      buckets: a.buckets,
    })),
  };
}

// A cast's own cast bar (20) may start this long before the bar's logged cast time ends: slidecasting and latency.
export const BAR_SLACK_MS = 1000;

type Skill = {
  -readonly [K in keyof SkillRow]-?: SkillRow[K] extends
    | readonly (infer T)[]
    | undefined
    ? T[]
    : SkillRow[K];
};

// Recast and charges are those of the player's level (synced in level-synced duties). A cast's GCD began at the latest
// unused cast bar of the same action that starts at most castMs + BAR_SLACK_MS before the cast, else at the cast.
function skillsOf(
  casts: readonly PlayerCast[],
  bars: readonly CastBar[],
  startMs: number,
  level: number | undefined,
): readonly SkillRow[] {
  const found = new Map<number, Skill>();
  const unused = new Map<number, CastBar[]>();
  for (const bar of bars)
    if (bar.castMs !== undefined)
      entry(unused, bar.actionId, () => []).push(bar);
  for (const cast of casts) {
    const { actionId, name, pet, timeMs } = cast;
    const row = entry(found, pet ? -1 - actionId : actionId, (): Skill => {
      const info = pet ? undefined : actionInfo(actionId, level);
      return {
        actionId,
        name,
        pet,
        casts: 0,
        damage: 0,
        heal: 0,
        times: [],
        starts: [],
        castMs: [],
        combo: [],
        hit: [],
        bonusPercent: [],
        mp: [],
        enemies: [],
        kind: info?.kind ?? "other",
        recastMs: info?.recastMs,
        charges: info?.charges,
        gcdMs: info?.gcdMs,
        group: info?.group,
        levelCap: info?.levelCap ?? false,
      };
    });
    let bar: CastBar | undefined;
    const own = pet ? undefined : unused.get(actionId);
    for (const b of own ?? [])
      if (
        b.timeMs <= timeMs &&
        timeMs - b.timeMs <= (b.castMs ?? 0) + BAR_SLACK_MS &&
        (bar === undefined || b.timeMs >= bar.timeMs)
      )
        bar = b;
    if (bar) own?.splice(own.indexOf(bar), 1);
    row.casts++;
    row.damage += cast.damage;
    row.heal += cast.heal;
    row.times.push(timeMs - startMs);
    row.starts.push((bar?.timeMs ?? timeMs) - startMs);
    row.castMs.push(bar?.castMs ?? 0);
    row.combo.push(cast.combo);
    row.hit.push(cast.damage > 0);
    row.bonusPercent.push(cast.bonusPercent);
    row.mp.push(cast.mp);
    row.enemies.push(cast.enemies);
  }
  return [...found.values()].sort(
    (a, b) =>
      b.damage - a.damage || b.casts - a.casts || a.actionId - b.actionId,
  );
}

// A report whose player fields hold actor ids instead of numbers, and the 03 names of every actor in the file.
// It does not depend on files read before it, so a saved report keeps this; numberReport gives the Report.
export type ActorReport = Readonly<{
  kind: "actors";
  windows: readonly WindowReport[];
  diagnostics: number;
  names: Readonly<Record<number, string>>;
}>;

// A report of the windows so far and the player map its numbers come from (reading can stop and go on with it).
export type Snapshot = Readonly<{
  report: Report;
  players: ReadonlyMap<number, number>;
}>;

// A PvP match: some player cast an action the game data marks IsPvP, and those exist only in PvP.
export const pvpWindow = (window: Pick<WindowReport, "rows">): boolean =>
  window.rows.some((row) =>
    row.skills.some((s) => !s.pet && isPvpAction(s.actionId)),
  );

// Numbers an actor report's players by first appearance in a summary row, then in a death, so the report shows no ids
// or names; new players are added to the given map. Row players get numbers window by window, and each window's heal
// targets and series look numbers up right after its rows; deaths and revives come last. A heal target or series actor
// without a number gets 0. Files numbered in the order they were read with one map keep each player's number.
export function numberReport(
  actors: ActorReport,
  players: Map<number, number>,
): Report {
  const number = (actor: number) =>
    entry(players, actor, () => players.size + 1);
  const look = (actor: number) => players.get(actor) ?? 0;
  const looked = <T extends { readonly player: number }>(item: T): T => ({
    ...item,
    player: look(item.player),
  });
  const byPlayer = <T extends { readonly player: number }>(
    items: readonly T[],
  ) => items.map(looked).sort((a, b) => a.player - b.player);
  const source = (s: DeathSource): DeathSource =>
    s.kind === "player"
      ? { kind: "player", player: number(s.player) }
      : s.kind === "enemy" && s.owner
        ? { ...s, owner: looked(s.owner) }
        : s;
  const numbered = actors.windows.map((window) => {
    for (const row of window.rows) number(row.player);
    return {
      ...window,
      rows: window.rows.map((row) => ({
        ...looked(row),
        heals: row.heals.map((h) => ({ ...h, target: look(h.target) })),
      })),
      series: window.series && {
        ...window.series,
        players: byPlayer(window.series.players),
      },
      enemyCasts: window.enemyCasts.map((c) =>
        c.owner ? { ...c, owner: looked(c.owner) } : c,
      ),
    };
  });
  const windows = numbered.map((window) => ({
    ...window,
    deaths: window.deaths.map((d) => ({
      ...d,
      player: number(d.player),
      source: source(d.source),
      recap: d.recap.map((e) => ({ ...e, source: source(e.source) })),
    })),
    raidwides: window.raidwides.map((r) =>
      r.targets ? { ...r, targets: byPlayer(r.targets) } : r,
    ),
    revives: window.revives.map((r) => ({
      ...r,
      player: number(r.player),
      raiser: r.raiser === undefined ? undefined : number(r.raiser),
    })),
  }));
  const names: Record<number, string> = {};
  for (const [actor, player] of players) {
    const name = actors.names[actor];
    if (name !== undefined) names[player] = name;
  }
  return deepFreeze({ windows, diagnostics: actors.diagnostics, names });
}

export function buildReport(
  chunks: Iterable<Uint8Array>,
  players = new Map<number, number>(),
  onWindow?: (snapshot: () => Snapshot) => void,
): Report {
  const actors = buildActorReport(
    chunks,
    onWindow &&
      ((snapshot) =>
        onWindow(() => {
          // A copy keeps the numbers the final report gives players seen only in deaths or revives.
          const copy = new Map(players);
          return { report: numberReport(snapshot(), copy), players: copy };
        })),
  );
  return numberReport(actors, players);
}

type OwnerAt = (id: number, line: number) => NpcOwner | undefined;
// What is known of a window at its close. Its outcome can wait for lines after its summary, and deaths and revives just
// after its end arrive later, so those are joined when the report is assembled.
type ClosedWindow = Omit<
  WindowReport,
  "deaths" | "revives" | "zone" | "visit" | "outcome" | "progress"
>;

function windowOf(item: WindowItem, ownerAt: OwnerAt): ClosedWindow {
  const { uptime, healing, casts, bars, cancels, targetable } = item;
  const { windowId, startMs, endMs, skills } = item.result;
  const summary = skills.status === "summary" ? skills.summary : undefined;
  const members = summary?.rows ?? [];
  const toggles = targetable?.toggles ?? [];
  const lifecycle = targetable?.lifecycle ?? [];
  const enemies = item.progress?.enemies ?? [];
  const down =
    endMs === undefined
      ? []
      : downtimeSpans(toggles, lifecycle, enemies, startMs, endMs);
  const uptimeRows = byActor(uptime?.rows, (r) => r.target);
  const groups = byActor(uptime?.groups, (g) => g.target);
  const figures = byActor(healing?.rows, (r) => r.player);
  const heals = byActor(healing?.heals, (h) => h.player);
  const shares = byActor(item.buffShares?.rows, (r) => r.actor);
  const castsOf = byActor(casts?.casts, (c) => c.player);
  const barsOf = byActor(bars?.bars, (b) => b.sourceId);
  const cancelsOf = byActor(cancels?.cancels, (c) => c.sourceId);
  const statusesOf = byActor(item.statusEvents?.events, (e) =>
    hex8(e.sourceId),
  );
  const effects = members.map((row) =>
    effectsOf(uptimeRows(hex8(row.actor)), startMs),
  );
  const { partyBuffs, mergedBuffs } = columnsOf(effects.flat());
  const rows = members.map((row, i): ReportRow => {
    const id = hex8(row.actor);
    const own = effects[i] ?? [];
    const [figure] = figures(id);
    const [share] = shares(id);
    return {
      player: row.actor,
      abbreviation: row.abbreviation,
      level: row.level,
      damage: row.damage,
      dps: row.dps,
      share: row.damage / (summary?.damage || 1),
      buffs: partyBuffs.map(
        (c) => own.find((e) => e.effectId === c.effectId)?.share ?? 0,
      ),
      mergedBuffs: mergedBuffs.map(
        (c) => groups(id).find((g) => g.group === c.group)?.share ?? 0,
      ),
      effects: own,
      taken: figure?.taken ?? 0,
      healing: figure?.healing ?? 0,
      overheal: figure?.overheal ?? 0,
      heals: heals(id).map((h) => ({
        offsetMs: h.timeMs - startMs,
        actionId: h.actionId,
        target: parseId(h.target),
        pet: h.pet,
        amount: h.amount,
        overheal: h.overheal,
        hpKnown: h.hpKnown,
      })),
      external: share?.external ?? 0,
      given: share?.given ?? 0,
      single: share?.single ?? 0,
      skills: skillsOf(castsOf(id), barsOf(id), startMs, row.level),
      statusEvents: statusesOf(id).map((e) => ({
        kind: e.kind,
        effectId: e.effectId,
        self: e.targetId === row.actor,
        targetId: hex8(e.targetId),
        at: e.timeMs - startMs,
        durationMs: e.durationMs,
        count: e.count,
      })),
      cancels: cancelsOf(id).map((c) => ({
        offsetMs: c.timeMs - startMs,
        actionId: c.actionId,
        name: c.actionName,
        missedMs: c.missedMs,
      })),
    };
  });
  const ids = new Set<number>(members.map((r) => r.actor));
  return {
    windowId,
    startMs,
    durationMs: endMs === undefined ? undefined : endMs - startMs,
    status: skills.status,
    damage: summary?.damage ?? 0,
    dps: summary?.dps ?? 0,
    rows,
    partyBuffs,
    mergedBuffs,
    hot: healing?.hot ?? 0,
    givenOutside: (item.buffShares?.rows ?? [])
      .filter((r) => !ids.has(parseId(r.actor)))
      .reduce((sum, r) => sum + r.given, 0),
    series: summary && seriesOf(item.series),
    buffBands: mergedBuffs.flatMap(({ group, name }) => {
      const band = uptime?.bands.find((b) => b.group === group);
      const spans = band?.spans.map(
        ([from, to]) => [from - startMs, to - startMs] as const,
      );
      return spans ? [{ name, spans }] : [];
    }),
    raidwides: raidwidesOf(item.raidwides, startMs, ids),
    downtime: down.map((d) => [d.fromMs - startMs, d.toMs - startMs] as const),
    enemyDeaths: lifecycle
      .filter((e) => e.kind === "death")
      .map((e) => ({ targetId: e.targetId, offsetMs: e.timeMs - startMs })),
    downtimeLikely: down
      .filter((d) => !d.proven)
      .map((d) => ({
        fromMs: d.fromMs - startMs,
        toMs: d.toMs - startMs,
        open: d.open,
      })),
    enemyCasts: (bars?.bars ?? [])
      .filter((b) => b.sourceId.startsWith("40"))
      .map((b) => {
        const owner = ownerAt(parseId(b.sourceId), b.lineNumber);
        return {
          offsetMs: b.timeMs - startMs,
          source: b.sourceName,
          ...(owner && { owner }),
          actionId: b.actionId,
          action: b.actionName,
          castMs: b.castMs,
        };
      }),
  };
}

// onWindow runs after each summarized window with a way to build the report read so far; outcomes, deaths and
// revives that come after a window's end may still be missing from it.
export function buildActorReport(
  chunks: Iterable<Uint8Array>,
  onWindow?: (snapshot: () => ActorReport) => void,
  // A player's home world id, which the report does not hold; again when that player is renamed.
  onWorld?: (player: number, worldId: number) => void,
): ActorReport {
  const windows: ClosedWindow[] = [];
  const progress = new Map<number, BossProgress>();
  const outcomes = new Map<number, EncounterOutcome>();
  const revives = new Map<number, ReviveWindow>();
  const deaths = new Map<number, PlayerDeath[]>();
  const names = new Map<number, string>();
  // Per NPC id, its owner rows (ActorOwner) in line order, as ids are reused.
  const owners = new Map<number, ActorOwner[]>();
  let diagnostics = 0;
  // The owner of an NPC at a line, with the owner's actor id in player.
  const ownerAt: OwnerAt = (id, line) => {
    const found = owners.get(id)?.findLast((o) => o.lineNumber < line);
    return found?.owner === undefined
      ? undefined
      : { player: parseId(found.owner), custom: found.custom };
  };
  const sourceOf = (at: {
    sourceId: string;
    sourceName: string;
    lineNumber: number;
  }): DeathSource => {
    const id = parseId(at.sourceId);
    if (isPlayer(id)) return { kind: "player", player: id };
    if (id === NO_TARGET || at.sourceName === "") return { kind: "none" };
    const owner = ownerAt(id, at.lineNumber);
    return { kind: "enemy", name: at.sourceName, ...(owner && { owner }) };
  };
  // Builds the report from what has been read, with actor ids in the player fields.
  const assemble = (): ActorReport =>
    deepFreeze({
      kind: "actors",
      windows: windows.map((window): WindowReport => {
        const { windowId, startMs, status } = window;
        const outcome = outcomes.get(windowId);
        const boss = status === "summary" ? progress.get(windowId) : undefined;
        return {
          ...window,
          zone: outcome?.zone,
          visit: outcome?.visit ?? 0,
          outcome: outcome?.outcome ?? "unknown",
          progress: boss && {
            name: boss.name,
            hp: boss.hp,
            maxHp: boss.maxHp,
            curve: boss.curve,
          },
          deaths: (deaths.get(windowId) ?? []).map((death) => ({
            player: parseId(death.player),
            offsetMs: death.timeMs - startMs,
            source: sourceOf(death),
            afterEnd: death.afterEnd,
            recap: death.recap.map((e) => ({
              offsetMs: e.timeMs - death.timeMs,
              kind: e.kind,
              actionId: e.id,
              name: e.name,
              source: sourceOf(e),
              damage: e.damage,
              heal: e.heal,
              hp: e.hp,
              maxHp: e.maxHp,
            })),
          })),
          revives: (revives.get(windowId)?.revives ?? []).map((r) => ({
            player: parseId(r.player),
            offsetMs: r.timeMs - startMs,
            raiser: r.raiser === undefined ? undefined : parseId(r.raiser),
            raiseOffsetMs:
              r.raiseMs === undefined ? undefined : r.raiseMs - startMs,
          })),
        };
      }),
      diagnostics,
      names: Object.fromEntries(names),
    });
  for (const item of summarizeLog(chunks, partyBuffs)) {
    if (item.type === "death") {
      const { windowId } = item.death;
      if (windowId !== undefined)
        entry(deaths, windowId, () => []).push(item.death);
    } else if (item.type === "outcome")
      outcomes.set(item.outcome.windowId, item.outcome);
    else if (item.type === "name") {
      const { name, worldId } = item.name;
      const player = parseId(item.name.id);
      names.set(player, name);
      if (worldId !== undefined) onWorld?.(player, worldId);
    } else if (item.type === "owner")
      entry(owners, parseId(item.owner.id), () => []).push(item.owner);
    else if (item.type === "diagnostic") diagnostics++;
    else {
      const { windowId } = item.result;
      if (item.progress) progress.set(windowId, item.progress);
      if (item.revives) revives.set(windowId, item.revives);
      windows.push(deepFreeze(windowOf(item, ownerAt)));
      onWindow?.(assemble);
    }
  }
  return assemble();
}
