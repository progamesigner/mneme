import {
  type ActorId,
  type Damage,
  type WindowSeries,
  windowResult,
  windowSeries,
} from "@review/combat";
import { isPlayer, parseId } from "./actors";
import {
  type CancelWindow,
  type CastBarWindow,
  castBarTracker,
} from "./cast-bars";
import { type CastWindow, castTracker } from "./casts";
import { partyTracker, windowOf } from "./combat-input";
import { type BuffShareWindow, buffShareTracker } from "./damage-buffs";
import { deathTracker, type PlayerDeath } from "./deaths";
import { type EncounterItem, encounterScanner } from "./encounters";
import type { ActItem } from "./envelope";
import { type ActEvent, type ActEventItem, typeItem } from "./events";
import { deepFreeze } from "./freeze";
import { type HealingWindow, healingTracker } from "./healing";
import {
  createJobTable,
  type JobSummaryItem,
  type JobWindowResult,
  summaryKinds,
  withJobs,
} from "./jobs";
import { decodeLine, eachLine } from "./lines";
import { nameTracker, type PlayerName } from "./names";
import { type EncounterOutcome, outcomeTracker } from "./outcomes";
import { type ActorOwner, ownerTracker } from "./owners";
import { type BossProgress, progressTracker } from "./progress";
import { type RaidwideWindow, raidwideTracker } from "./raidwides";
import { byteReadings, eventReading, type Reading } from "./readings";
import { type ReviveWindow, reviveTracker } from "./revives";
import { type StatusEventWindow, statusEventTracker } from "./status-events";
import { type UptimeWindow, uptimeTracker } from "./status-uptime";
import { type TargetableWindow, targetableTracker } from "./targetable";
import { timestampMs } from "./time";
import { closedRange, type Tracker } from "./windowed";

// summaryKinds plus the enemy removals (04), cast bars (20) and their cancels (23), DoT/HoT ticks (24), deaths (25),
// statuses (26, 30), director lines (33) and targetable lines (34).
export const reportKinds: ReadonlySet<string> = new Set([
  ...summaryKinds,
  ..."04 20 23 24 25 26 30 33 34".split(" "),
]);

// What a window's close gives beside its summary; each is undefined where its analysis skips the window.
export type WindowParts = {
  uptime?: UptimeWindow | undefined;
  healing?: HealingWindow | undefined;
  series?: WindowSeries | undefined;
  progress?: BossProgress | undefined;
  casts?: CastWindow | undefined;
  bars?: CastBarWindow | undefined;
  cancels?: CancelWindow | undefined;
  targetable?: TargetableWindow | undefined;
  statusEvents?: StatusEventWindow | undefined;
  revives?: ReviveWindow | undefined;
  buffShares?: BuffShareWindow | undefined;
  raidwides?: RaidwideWindow | undefined;
};
// One item per window, at its close: the job summary result and the other analyses of the same window.
export type WindowItem = Readonly<
  { type: "window"; result: JobWindowResult } & WindowParts
>;
export type LogItem =
  | WindowItem
  | Readonly<{ type: "death"; death: PlayerDeath }>
  | Readonly<{ type: "outcome"; outcome: EncounterOutcome }>
  | Readonly<{ type: "name"; name: PlayerName }>
  | Readonly<{ type: "owner"; owner: ActorOwner }>
  | Exclude<JobSummaryItem, { type: "result" }>;

type EventHandlers = {
  [T in ActEvent["type"]]?: (
    event: Extract<ActEvent, { type: T }>,
    timeMs: number,
    open: boolean,
  ) => void;
};

// One pass over the log, giving items in line order: each window at its close; deaths, outcomes, names and owners as
// they are read. The lines that make up most of a log are read straight from their bytes (readings.ts), the others
// through the decoder. decodeOnly sends every line through the decoder; tests compare both.
export function* summarizeLog(
  chunks: Iterable<Uint8Array>,
  groups: ReadonlyMap<number, string> = new Map(),
  decodeOnly = false,
): Generator<LogItem, void, undefined> {
  const out: LogItem[] = [];
  const emit = (item: LogItem) => out.push(deepFreeze(item));
  const scanner = encounterScanner();
  const deaths = deathTracker();
  const outcomes = outcomeTracker((outcome) =>
    emit({ type: "outcome", outcome }),
  );
  const nameOf = nameTracker();
  const ownerOf = ownerTracker();
  const party = partyTracker();
  const jobs = createJobTable();
  const castBars = castBarTracker();
  const targetable = targetableTracker();
  const revives = reviveTracker();
  const buffShares = buffShareTracker();
  // The analyses with a result per window, by the name it has in the window's item.
  const trackers: {
    [K in Exclude<keyof WindowParts, "series">]: Tracker<
      NonNullable<WindowParts[K]>
    >;
  } = {
    uptime: uptimeTracker(groups),
    healing: healingTracker(),
    progress: progressTracker(),
    casts: castTracker(),
    bars: castBars.bars,
    cancels: castBars.cancels,
    targetable,
    statusEvents: statusEventTracker(),
    revives,
    buffShares,
    raidwides: raidwideTracker(),
  };
  const all: Tracker<unknown>[] = Object.values(trackers);
  const onHit = all.filter((t) => t.hit);
  const onTick = all.filter((t) => t.tick);
  const onStatus = all.filter((t) => t.status);
  // The open window's damage rows.
  let rows: Damage[] | undefined;

  const encounters: EncounterItem[] = [];
  const closeWindows = () => {
    for (const item of encounters.splice(0)) {
      if (item.type !== "encounter") continue;
      const { encounter } = item;
      outcomes.close(encounter);
      deaths.close(encounter);
      const window = windowOf(encounter);
      const range = closedRange(encounter);
      const parts = Object.fromEntries(
        Object.entries(trackers).map(([name, t]) => [
          name,
          t.close(range, window.windowId),
        ]),
      ) as WindowParts;
      const series = windowSeries(window, rows);
      const result = windowResult(window, rows, party.close());
      rows = undefined;
      for (const labeled of withJobs(result, jobs))
        emit(
          labeled.type === "result"
            ? { type: "window", result: labeled.result, ...parts, series }
            : labeled,
        );
    }
  };
  const step = (event: ActEvent) => {
    scanner.step(event, encounters);
    closeWindows();
  };

  const observe = (reading: Reading, open: boolean) => {
    if (reading.type === "status") {
      for (const t of onStatus) t.status?.(reading, open);
    } else if (reading.type === "tick") {
      if (!isPlayer(reading.target)) return;
      deaths.tick(reading);
      for (const t of onTick) t.tick?.(reading, open);
    } else {
      const { caster, target, timeMs, figures } = reading;
      deaths.hit(reading);
      for (const t of onHit) t.hit?.(reading, open);
      if (!open || caster === 0 || isPlayer(target)) return;
      for (let i = 1; i < figures.length; i += 2) {
        rows ??= [];
        rows.push({
          actor: caster as ActorId,
          timeMs,
          amount: figures[i] as number,
        });
      }
    }
  };
  const handlers: EventHandlers = {
    "change-zone": (event) => {
      step(event);
      outcomes.zone(event.lineNumber);
    },
    "in-combat": step,
    "add-combatant": (event, timeMs, open) => {
      targetable.enemy(event, timeMs, open);
      buffShares.job(event);
      jobs.observe(event);
      const name = nameOf(event);
      if (name) emit({ type: "name", name });
      const owner = ownerOf(event);
      if (owner) emit({ type: "owner", owner });
    },
    "remove-combatant": targetable.enemy,
    death: (event, timeMs, open) => {
      targetable.enemy(event, timeMs, open);
      revives.death(parseId(event.targetId));
      const death = deaths.death(event, timeMs, scanner.window?.lineNumber);
      if (death) emit({ type: "death", death });
    },
    "party-list": (event, _, open) => party.observe(event, open),
    "cast-start": castBars.start,
    cancel: castBars.cancel,
    targetable: targetable.toggle,
    director: outcomes.signal,
  };

  const bytes = byteReadings();
  const records: ActItem[] = [];
  const events: ActEventItem[] = [];
  for (const _ of eachLine(chunks, reportKinds, (line) => {
    const open = scanner.window !== undefined;
    if (!decodeOnly && bytes.reads(line)) {
      const reading = bytes.read(line, open);
      if (reading) observe(reading, open);
      return;
    }
    decodeLine(line, records);
    for (const record of records.splice(0)) typeItem(record, events);
    for (const item of events.splice(0)) {
      if (item.type === "diagnostic" || item.event.type === "raw") continue;
      const { event } = item;
      const reading = eventReading(event);
      if (reading) observe(reading, open);
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) continue;
      const handle = handlers[event.type] as
        | ((event: ActEvent, timeMs: number, open: boolean) => void)
        | undefined;
      handle?.(event, timeMs, open);
    }
  }))
    yield* out.splice(0);
  scanner.finish(encounters);
  closeWindows();
  outcomes.finish();
  yield* out;
}
