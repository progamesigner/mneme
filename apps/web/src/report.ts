import type { WindowSeries } from "@review/combat";
import {
  type ActionKind,
  type ActorOwner,
  actionInfo,
  type BossProgress,
  type BuffShareWindow,
  type CancelWindow,
  type CastBar,
  type CastWindow,
  downtimeSpans,
  type EncounterOutcome,
  type HealingWindow,
  isPlayer,
  isPvpAction,
  type PlayerDeath,
  partyBuffs,
  type ReviveWindow,
  type StatusEventWindow,
  summarizeLog,
  type UptimeWindow,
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
    const at = `${file}:${index}`;
    const found = known.get(at);
    if (found) return found;
    const made = Object.freeze({
      ...w,
      file,
      index,
      key: `${file}:${w.windowId}`,
    });
    known.set(at, made);
    return made;
  };
  const groups = reports.flatMap((report, file) =>
    groupWindows((report?.windows ?? []).map((w, i) => wrap(w, file, i + 1))),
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

function seriesOf(window: WindowSeries | undefined): ReportSeries | undefined {
  if (window === undefined) return undefined;
  const length = window.actors[0]?.buckets.length ?? 0;
  const total = new Array<number>(length).fill(0);
  for (const { buckets } of window.actors)
    buckets.forEach((v, i) => {
      total[i] = (total[i] as number) + v;
    });
  const list = window.actors.map((a) =>
    Object.freeze({ player: a.actor, buckets: a.buckets }),
  );
  return Object.freeze({
    bucketMs: window.bucketMs,
    total: Object.freeze(total),
    players: Object.freeze(list),
  });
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

function ownStatuses(
  events: StatusEventWindow | undefined,
  actor: number,
): readonly OwnStatus[] {
  if (events === undefined) return Object.freeze([]);
  return Object.freeze(
    events.events
      .filter((e) => e.sourceId === actor)
      .map((e) =>
        Object.freeze({
          kind: e.kind,
          effectId: e.effectId,
          self: e.targetId === actor,
          targetId: e.targetId.toString(16).toUpperCase().padStart(8, "0"),
          at: e.timeMs - events.startMs,
          durationMs: e.durationMs,
          count: e.count,
        }),
      ),
  );
}

function ownCancels(
  window: CancelWindow | undefined,
  actor: number,
): readonly OwnCancel[] {
  if (window === undefined) return Object.freeze([]);
  return Object.freeze(
    window.cancels
      .filter((c) => Number.parseInt(c.sourceId, 16) === actor)
      .map((c) =>
        Object.freeze({
          offsetMs: c.timeMs - window.startMs,
          actionId: c.actionId,
          name: c.actionName,
          missedMs: c.missedMs,
        }),
      ),
  );
}

// Recast and charges are those of the player's level (synced in level-synced duties).
function skillsOf(
  window: CastWindow | undefined,
  actor: number,
  bars: readonly CastBar[] = [],
  level?: number,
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
      bonusPercent: (number | undefined)[];
      mp: (number | undefined)[];
      enemies: (readonly string[])[];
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
      const info = cast.pet ? undefined : actionInfo(cast.actionId, level);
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
    row.bonusPercent.push(cast.bonusPercent);
    row.mp.push(cast.mp);
    row.enemies.push(cast.enemies);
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
          bonusPercent: Object.freeze(row.bonusPercent),
          mp: Object.freeze(row.mp),
          enemies: Object.freeze(row.enemies),
        }),
      ),
  );
}

function sharesOf(window: BuffShareWindow | undefined, actor: number) {
  const row = window?.rows.find((r) => Number.parseInt(r.actor, 16) === actor);
  return {
    external: row?.external ?? 0,
    given: row?.given ?? 0,
    single: row?.single ?? 0,
  };
}

function figuresOf(window: HealingWindow | undefined, actor: number) {
  const row = window?.rows.find((r) => Number.parseInt(r.player, 16) === actor);
  return {
    taken: row?.taken ?? 0,
    healing: row?.healing ?? 0,
    overheal: row?.overheal ?? 0,
    heals: Object.freeze(
      (window?.heals ?? [])
        .filter((h) => Number.parseInt(h.player, 16) === actor)
        .map((h) =>
          Object.freeze({
            offsetMs: h.timeMs - (window?.startMs ?? 0),
            actionId: h.actionId,
            target: Number.parseInt(h.target, 16),
            pet: h.pet,
            amount: h.amount,
            overheal: h.overheal,
            hpKnown: h.hpKnown,
          }),
        ),
    ),
  };
}

// A report whose player fields hold actor ids instead of numbers, and the 03 names of every actor in the file.
// It does not depend on files read before it, so a saved report keeps this; numberReport gives the Report.
export type ActorReport = Readonly<{
  kind: "actors";
  windows: readonly WindowReport[];
  diagnostics: number;
  names: Readonly<Record<number, string>>;
}>;

// Players are numbered by first appearance in a summary row, then in a death, so the report shows no ids or names.
// Reports numbered with one players map (actor id to number) keep each player's number across files.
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

// Numbers an actor report; new players are added to the given map. Row players get numbers window by window, and
// each window's heal targets and series look numbers up right after its rows; deaths and revives come last.
// A heal target or series actor without a number gets 0. Reading files in order with one map and numbering their
// actor reports in the same order with one map give the same reports.
export function numberReport(
  actors: ActorReport,
  players: Map<number, number>,
): Report {
  const number = (actor: number) => {
    if (!players.has(actor)) players.set(actor, players.size + 1);
    return players.get(actor) ?? 0;
  };
  const look = (actor: number) => players.get(actor) ?? 0;
  const owned = (owner: NpcOwner) =>
    Object.freeze({ ...owner, player: look(owner.player) });
  const source = (s: DeathSource): DeathSource =>
    s.kind === "player"
      ? Object.freeze({ kind: "player", player: number(s.player) })
      : s.kind === "enemy" && s.owner
        ? Object.freeze({ ...s, owner: owned(s.owner) })
        : s;
  const numbered = actors.windows.map((window) => {
    for (const row of window.rows) number(row.player);
    const rows = window.rows.map((row) =>
      Object.freeze({
        ...row,
        player: look(row.player),
        heals: Object.freeze(
          row.heals.map((h) => Object.freeze({ ...h, target: look(h.target) })),
        ),
      }),
    );
    const series =
      window.series &&
      Object.freeze({
        ...window.series,
        players: Object.freeze(
          window.series.players
            .map((p) => Object.freeze({ ...p, player: look(p.player) }))
            .sort((a, b) => a.player - b.player),
        ),
      });
    const enemyCasts = Object.freeze(
      window.enemyCasts.map((c) =>
        c.owner ? Object.freeze({ ...c, owner: owned(c.owner) }) : c,
      ),
    );
    return { window, rows, series, enemyCasts };
  });
  const windows = numbered.map(({ window, rows, series, enemyCasts }) =>
    Object.freeze({
      ...window,
      rows: Object.freeze(rows),
      series,
      enemyCasts,
      deaths: Object.freeze(
        window.deaths.map((d) =>
          Object.freeze({
            ...d,
            player: number(d.player),
            source: source(d.source),
            recap: Object.freeze(
              d.recap.map((e) =>
                Object.freeze({ ...e, source: source(e.source) }),
              ),
            ),
          }),
        ),
      ),
      raidwides: Object.freeze(
        window.raidwides.map((r) =>
          r.targets === undefined
            ? r
            : Object.freeze({
                ...r,
                targets: Object.freeze(
                  r.targets
                    .map((t) => Object.freeze({ ...t, player: look(t.player) }))
                    .sort((a, b) => a.player - b.player),
                ),
              }),
        ),
      ),
      revives: Object.freeze(
        window.revives.map((r) =>
          Object.freeze({
            ...r,
            player: number(r.player),
            raiser: r.raiser === undefined ? undefined : number(r.raiser),
          }),
        ),
      ),
    }),
  );
  const named: Record<number, string> = {};
  for (const [actor, player] of players) {
    const name = actors.names[actor];
    if (name !== undefined) named[player] = name;
  }
  return Object.freeze({
    windows: Object.freeze(windows),
    diagnostics: actors.diagnostics,
    names: Object.freeze(named),
  });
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
          return Object.freeze({
            report: numberReport(snapshot(), copy),
            players: copy,
          });
        })),
  );
  return numberReport(actors, players);
}

// onWindow runs after each summarized window with a way to build the report read so far; outcomes, deaths and
// revives that come after a window's end may still be missing from it.
export function buildActorReport(
  chunks: Iterable<Uint8Array>,
  onWindow?: (snapshot: () => ActorReport) => void,
  // A player's home world id, which the report does not hold; again when that player is renamed.
  onWorld?: (player: number, worldId: number) => void,
): ActorReport {
  const windows: Omit<
    WindowReport,
    "deaths" | "revives" | "zone" | "visit" | "outcome" | "progress"
  >[] = [];
  const progress = new Map<number, BossProgress>();
  // A window's outcome can wait for lines after its summary, so outcomes are joined at the end too.
  const outcomes = new Map<number, EncounterOutcome>();
  // Revives and the main target are joined with the deaths, at the end.
  const revives = new Map<number, ReviveWindow>();
  const names = new Map<number, string>();
  // Per NPC id, its owner rows (ActorOwner) in line order, as ids are reused.
  const owners = new Map<number, ActorOwner[]>();
  // The owner of an NPC at a line, with the owner's actor id in player.
  const ownerAt = (id: number, line: number): NpcOwner | undefined => {
    const found = owners.get(id)?.findLast((o) => o.lineNumber < line);
    return found?.owner === undefined
      ? undefined
      : Object.freeze({
          player: Number.parseInt(found.owner, 16),
          custom: found.custom,
        });
  };
  // Deaths just after a window's end arrive after its summary, so they are joined at the end.
  const deaths = new Map<number, PlayerDeath[]>();
  let diagnostics = 0;
  // Builds the report from what has been read, with actor ids in the player fields.
  const assemble = (): ActorReport => {
    const sourceOf = (
      sourceId: string,
      sourceName: string,
      line: number,
    ): DeathSource => {
      const id = Number.parseInt(sourceId, 16);
      if (isPlayer(id)) return Object.freeze({ kind: "player", player: id });
      if (id === 0xe0000000 || sourceName === "")
        return Object.freeze({ kind: "none" });
      const owner = ownerAt(id, line);
      return Object.freeze(
        owner
          ? { kind: "enemy", name: sourceName, owner }
          : { kind: "enemy", name: sourceName },
      );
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
              player: Number.parseInt(death.player, 16),
              offsetMs: death.timeMs - window.startMs,
              source: sourceOf(
                death.sourceId,
                death.sourceName,
                death.lineNumber,
              ),
              afterEnd: death.afterEnd,
              recap: Object.freeze(
                death.recap.map((e) =>
                  Object.freeze({
                    offsetMs: e.timeMs - death.timeMs,
                    kind: e.kind,
                    actionId: e.id,
                    name: e.name,
                    source: sourceOf(e.sourceId, e.sourceName, e.lineNumber),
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
              player: Number.parseInt(r.player, 16),
              offsetMs: r.timeMs - window.startMs,
              raiser:
                r.raiser === undefined
                  ? undefined
                  : Number.parseInt(r.raiser, 16),
              raiseOffsetMs:
                r.raiseMs === undefined
                  ? undefined
                  : r.raiseMs - window.startMs,
            }),
          ),
        ),
      }),
    );
    return Object.freeze({
      kind: "actors" as const,
      windows: Object.freeze(reports),
      diagnostics,
      names: Object.freeze(Object.fromEntries(names)),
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
      const { id, name, worldId } = item.name;
      const player = Number.parseInt(id, 16);
      names.set(player, name);
      if (worldId !== undefined) onWorld?.(player, worldId);
      continue;
    }
    if (item.type === "owner") {
      const id = Number.parseInt(item.owner.id, 16);
      const list = owners.get(id) ?? [];
      list.push(item.owner);
      owners.set(id, list);
      continue;
    }
    if (item.type === "diagnostic") {
      diagnostics++;
      continue;
    }
    const {
      uptime,
      healing: healed,
      series,
      casts,
      bars,
      cancels,
      targetable,
      statusEvents,
      buffShares,
      raidwides,
    } = item;
    const { windowId, startMs, endMs, skills } = item.result;
    if (item.progress) progress.set(windowId, item.progress);
    if (item.revives) revives.set(windowId, item.revives);
    const summary = skills.status === "summary" ? skills.summary : undefined;
    const down =
      endMs === undefined
        ? []
        : downtimeSpans(
            targetable?.toggles ?? [],
            targetable?.lifecycle ?? [],
            progress.get(windowId)?.enemies ?? [],
            startMs,
            endMs,
          );
    const effects = (summary?.rows ?? []).map((row) =>
      effectsOf(uptime, row.actor),
    );
    const partyBuffs = columnsOf(effects);
    const mergedBuffs = mergedOf(effects);
    const groups = uptime?.groups ?? [];
    const rows = (summary?.rows ?? []).map((row, i) => {
      const own = effects[i] ?? [];
      return Object.freeze({
        player: row.actor,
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
        ...sharesOf(buffShares, row.actor),
        skills: skillsOf(casts, row.actor, bars?.bars, row.level),
        statusEvents: ownStatuses(statusEvents, row.actor),
        cancels: ownCancels(cancels, row.actor),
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
      givenOutside: (buffShares?.rows ?? [])
        .filter(
          (r) =>
            !summary?.rows.some(
              (m) => m.actor === Number.parseInt(r.actor, 16),
            ),
        )
        .reduce((sum, r) => sum + r.given, 0),
      series: skills.status === "summary" ? seriesOf(series) : undefined,
      buffBands: Object.freeze(buffBands),
      raidwides: raidwidesOf(
        raidwides,
        startMs,
        new Set((summary?.rows ?? []).map((r) => r.actor)),
      ),
      downtime: Object.freeze(
        down.map((d) =>
          Object.freeze([d.fromMs - startMs, d.toMs - startMs] as const),
        ),
      ),
      enemyDeaths: Object.freeze(
        (targetable?.lifecycle ?? [])
          .filter((e) => e.kind === "death")
          .map((e) =>
            Object.freeze({
              targetId: e.targetId,
              offsetMs: e.timeMs - startMs,
            }),
          ),
      ),
      downtimeLikely: Object.freeze(
        down
          .filter((d) => !d.proven)
          .map((d) =>
            Object.freeze({
              fromMs: d.fromMs - startMs,
              toMs: d.toMs - startMs,
              open: d.open,
            }),
          ),
      ),
      enemyCasts: Object.freeze(
        (bars?.bars ?? [])
          .filter((b) => b.sourceId.startsWith("40"))
          .map((b) => {
            const owner = ownerAt(
              Number.parseInt(b.sourceId, 16),
              b.lineNumber,
            );
            return Object.freeze({
              offsetMs: b.timeMs - startMs,
              source: b.sourceName,
              ...(owner && { owner }),
              actionId: b.actionId,
              action: b.actionName,
              castMs: b.castMs,
            });
          }),
      ),
    });
    onWindow?.(assemble);
  }
  return assemble();
}
