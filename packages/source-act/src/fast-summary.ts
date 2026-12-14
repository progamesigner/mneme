import { type ActorId, seriesTracker, type WindowSeries } from "@review/combat";
import { type CastBarWindow, castBarTracker } from "./cast-bars";
import { type CastWindow, castTracker, isComboFlag } from "./casts";
import { combatInput, partyTracker } from "./combat-input";
import { deathTracker, type PlayerDeath } from "./deaths";
import { type EncounterItem, encounterScanner } from "./encounters";
import type { ActItem } from "./envelope";
import { type ActEventItem, typeItem } from "./events";
import { type HealingWindow, healingTracker, overhealOf } from "./healing";
import {
  type JobInput,
  type JobSummaryItem,
  summarizeJobInputs,
  summaryKinds,
} from "./jobs";
import { eachLine, lineParser, utf8Sequence } from "./lines";
import { nameTracker, type PlayerName } from "./names";
import { type EncounterOutcome, outcomeTracker } from "./outcomes";
import { type BossProgress, progressTracker } from "./progress";
import { type ReviveWindow, reviveTracker } from "./revives";
import { type UptimeWindow, uptimeTracker } from "./status-uptime";
import { type TargetableWindow, targetableTracker } from "./targetable";
import { timestampMs } from "./time";

const PIPE = 124;
// Fields after kind and timestamp in a 21/22 line (LogGuide line 21 layout, as in events.ts).
const ACTION_FIELDS = 53;

// Fields after kind and timestamp in a 24 line (LogGuide line 24, as in events.ts).
const PERIODIC_FIELDS = 29;

// Fields after kind and timestamp in a 26/30 line (LogGuide lines 26 and 30, as in events.ts).
const STATUS_FIELDS = 11;

const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;

// summaryKinds plus the status lines (26, 30) that uptime reads, the deaths (25) with their DoT/HoT ticks (24) and the
// director lines (33) that outcomes read, the cast bar lines (20) and the targetable lines (34).
export const reportKinds: ReadonlySet<string> = new Set([
  ...summaryKinds,
  "24",
  "25",
  "26",
  "30",
  "33",
  "20",
  "34",
]);

export type UptimeItem = Readonly<{ type: "uptime"; uptime: UptimeWindow }>;
export type DeathItem = Readonly<{ type: "death"; death: PlayerDeath }>;
export type HealingItem = Readonly<{ type: "healing"; healing: HealingWindow }>;
export type SeriesItem = Readonly<{ type: "series"; series: WindowSeries }>;
export type OutcomeItem = Readonly<{
  type: "outcome";
  outcome: EncounterOutcome;
}>;
export type ProgressItem = Readonly<{
  type: "progress";
  progress: BossProgress;
}>;
export type CastsItem = Readonly<{ type: "casts"; casts: CastWindow }>;
export type BarsItem = Readonly<{ type: "bars"; bars: CastBarWindow }>;
export type TargetableItem = Readonly<{
  type: "targetable";
  targetable: TargetableWindow;
}>;
export type NameItem = Readonly<{ type: "name"; name: PlayerName }>;
export type RevivesItem = Readonly<{ type: "revives"; revives: ReviveWindow }>;
// Items that come out beside the job summaries, before the next one.
type SideItem =
  | UptimeItem
  | DeathItem
  | HealingItem
  | SeriesItem
  | OutcomeItem
  | ProgressItem
  | CastsItem
  | BarsItem
  | TargetableItem
  | NameItem
  | RevivesItem;

// Three streams in one pass. The JobSummaryItems are the items of
// summarizeWithJobs(attributeActionEffects(decodeActEvents(chunks, summaryKinds))), in order; the UptimeItems are
// those of statusUptime(decodeActEvents(chunks, reportKinds), groups), in order; the DeathItems hold the rows of
// playerDeaths(decodeActEvents(chunks, reportKinds)), in order; the HealingItems hold the windows of
// takenAndHealing(decodeActEvents(chunks, reportKinds)), in order; the SeriesItems hold the windows of
// seriesWindows over the window inputs of combatInput(attributeActionEffects(decodeActEvents(chunks, summaryKinds)));
// the OutcomeItems hold encounterOutcomes(decodeActEvents(chunks, reportKinds)), in order; the ProgressItems hold
// bossProgress(decodeActEvents(chunks, reportKinds)), in order; the CastsItems hold playerCasts(decodeActEvents(chunks,
// reportKinds)), in order; the BarsItems hold castBars(decodeActEvents(chunks, reportKinds)), in order; the
// TargetableItems hold targetability(decodeActEvents(chunks, reportKinds)), in order; the NameItems
// hold playerNames(decodeActEvents(chunks, reportKinds)), in order; the RevivesItems hold playerRevives(decodeActEvents(chunks,
// reportKinds)), in order. 21/22 lines outside every window are read too, since a
// recap reads lines on players wherever they are; 25 lines always go through the decoder. A 21/22 line inside a window and a 26/30
// line are read straight from their bytes when every check the decoder makes passes; any other wanted line, or one
// that fails a check, goes through the decoder. A 21/22 line outside every window and a 26/30 line on a non-player
// target cannot change the result, so they are not read further.
export function* summarizeLog(
  chunks: Iterable<Uint8Array>,
  groups: ReadonlyMap<number, string> = new Map(),
): Generator<JobSummaryItem | SideItem, void, undefined> {
  const uptime: SideItem[] = [];
  const series = seriesTracker();
  // The same damage and window inputs feed the per-second series.
  function* tee(items: Iterable<JobInput>) {
    for (const input of items) {
      if (input.type !== "combatant" && input.type !== "diagnostic") {
        const found = series.observe(input);
        if (found)
          uptime.push(Object.freeze({ type: "series", series: found }));
      }
      yield input;
    }
  }
  for (const item of summarizeJobInputs(tee(inputs(chunks, uptime, groups)))) {
    yield* uptime.splice(0);
    yield item;
  }
  yield* uptime.splice(0);
}

function* inputs(
  chunks: Iterable<Uint8Array>,
  uptime: SideItem[],
  groups: ReadonlyMap<number, string>,
): Generator<JobInput, void, undefined> {
  const out: JobInput[] = [];
  const records: ActItem[] = [];
  const events: ActEventItem[] = [];
  const encounters: EncounterItem[] = [];
  const parser = lineParser(reportKinds, records);
  const scanner = encounterScanner();
  const tracker = uptimeTracker(groups);
  const deaths = deathTracker();
  const healing = healingTracker();
  const outcomes = outcomeTracker();
  const progress = progressTracker();
  const casts = castTracker();
  const bars = castBarTracker();
  const targets = targetableTracker();
  const playerName = nameTracker();
  const revives = reviveTracker();
  const decided: EncounterOutcome[] = [];
  const pushOutcomes = () => {
    for (const outcome of decided)
      uptime.push(Object.freeze({ type: "outcome", outcome }));
    decided.length = 0;
  };
  const party = partyTracker();
  // ignoreBOM keeps a leading U+FEFF in a name, as the line decoder does.
  const names = new TextDecoder("utf-8", { ignoreBOM: true });
  const named = new Map<number, { bytes: Uint8Array; name: string }>();
  const actionNames = new Map<number, { bytes: Uint8Array; name: string }>();
  const sourceNames = new Map<number, { bytes: Uint8Array; name: string }>();
  // Names repeat per key, so decode only when the bytes differ from the last ones seen.
  const nameOf = (
    cache: Map<number, { bytes: Uint8Array; name: string }>,
    key: number,
    bytes: Uint8Array,
  ) => {
    let known = cache.get(key);
    if (
      known === undefined ||
      known.bytes.length !== bytes.length ||
      !known.bytes.every((v, i) => v === bytes[i])
    ) {
      known = { bytes: bytes.slice(), name: names.decode(bytes) };
      cache.set(key, known);
    }
    return known.name;
  };
  // Id text as logged, cached per id value like the names.
  const ids = new Map<number, { bytes: Uint8Array; name: string }>();
  // As decimalOf in events.ts: 1-15 digits, else undefined.
  const decimal = (b: Uint8Array, from: number, to: number) => {
    if (to - from < 1 || to - from > 15) return undefined;
    let value = 0;
    for (let i = from; i < to; i++) {
      const c = b[i] as number;
      if (c < 48 || c > 57) return undefined;
      value = value * 10 + c - 48;
    }
    return value;
  };
  const closeWindows = () => {
    for (const item of encounters) {
      if (item.type !== "encounter") continue;
      outcomes.close(item.encounter, decided);
      pushOutcomes();
      deaths.close(item.encounter);
      const boss = progress.close(item.encounter);
      if (boss)
        uptime.push(Object.freeze({ type: "progress", progress: boss }));
      const barred = bars.close(item.encounter);
      if (barred) uptime.push(Object.freeze({ type: "bars", bars: barred }));
      const toggled = targets.close(item.encounter);
      if (toggled)
        uptime.push(Object.freeze({ type: "targetable", targetable: toggled }));
      const revived = revives.close(item.encounter);
      if (revived)
        uptime.push(Object.freeze({ type: "revives", revives: revived }));
      const cast = casts.close(item.encounter);
      if (cast) uptime.push(Object.freeze({ type: "casts", casts: cast }));
      const healed = healing.close(item.encounter);
      if (healed)
        uptime.push(Object.freeze({ type: "healing", healing: healed }));
      const window = tracker.close(item.encounter);
      if (window)
        uptime.push(Object.freeze({ type: "uptime", uptime: window }));
    }
    for (const input of combatInput(encounters, party)) out.push(input);
    encounters.length = 0;
  };
  const pairs = new Array<number>(16).fill(0);
  // Whether a line's effect pairs hold a landed combo step, as castTracker.action reads it.
  const comboIn = (p: number[]) => {
    for (let i = 0; i < 16; i += 2)
      if (isComboFlag(p[i] as number)) return true;
    return false;
  };
  const spans = new Array<number>(34).fill(0);
  // "YYYY-MM-DDT" of a timestamp the decoder accepted, and that day's epoch ms.
  let date = new Uint8Array(0);
  let dateMs = 0;

  let dateText = "";
  const remember = (timestamp: string) => {
    const day = timestamp.slice(0, 11);
    if (day === dateText || day.length < 11) return;
    const ms = timestampMs(`${day}00:00:00Z`);
    if (ms === undefined) return;
    date = new TextEncoder().encode(day);
    dateText = day;
    dateMs = ms;
  };

  const decode = (
    bytes: Uint8Array,
    from: number,
    to: number,
    terminated: boolean,
    lineNumber: number,
    byteOffset: number,
  ) => {
    parser.lineNumber = lineNumber;
    parser.byteOffset = byteOffset;
    parser.parseBytes(bytes.subarray(from, to), terminated);
    for (const record of records) typeItem(record, events);
    records.length = 0;
    for (const item of events) {
      if (item.type === "diagnostic") continue;
      const { event } = item;
      if (event.type === "raw") continue;
      remember(event.timestamp);
      if (event.type === "add-combatant") {
        out.push(Object.freeze({ type: "combatant", event }));
        const name = playerName(event);
        if (name) uptime.push(Object.freeze({ type: "name", name }));
      } else if (event.type === "death") {
        revives.death(Number.parseInt(event.targetId, 16));
        const death = deaths.observe(event, scanner.window);
        if (death) uptime.push(Object.freeze({ type: "death", death }));
      } else if (event.type === "party-list") {
        party.observe(event, scanner.window);
      } else if (event.type === "periodic") {
        deaths.tick(event);
        healing.periodic(event, scanner.window?.lineNumber);
      } else if (event.type === "action-effect") {
        deaths.hit(event);
        healing.action(event, scanner.window?.lineNumber);
        progress.action(event, scanner.window?.lineNumber);
        casts.action(event, scanner.window?.lineNumber);
        const window = scanner.window;
        for (const input of combatInput([
          { type: "action-effect", event, window },
        ]))
          out.push(input);
      } else if (
        event.type === "status-add" ||
        event.type === "status-remove"
      ) {
        const time = timestampMs(event.timestamp);
        if (time === undefined) continue;
        const source = Number.parseInt(event.sourceId, 16);
        const target = Number.parseInt(event.targetId, 16);
        if (event.type === "status-add") {
          revives.add(
            time,
            source,
            target,
            event.effectId,
            scanner.window?.lineNumber,
          );
          tracker.add(
            time,
            source,
            target,
            event.effectId,
            event.duration,
            event.effectName,
            scanner.window,
          );
        } else
          tracker.remove(time, source, target, event.effectId, scanner.window);
      } else if (event.type === "cast-start") {
        bars.start(event, scanner.window?.lineNumber);
      } else if (event.type === "targetable") {
        targets.toggle(event, scanner.window?.lineNumber);
      } else if (event.type === "director") {
        outcomes.event(event, scanner.window?.lineNumber, decided);
        pushOutcomes();
      } else {
        // As encounterOutcomes: a 01 reaches the tracker before the scanner closes a window at it.
        if (event.type === "change-zone") {
          outcomes.event(event, scanner.window?.lineNumber, decided);
          pushOutcomes();
        }
        scanner.step(event, encounters);
        closeWindows();
      }
    }
    events.length = 0;
  };

  // Reads a hex field of 1-8 digits at p; returns the value and sets end, or -1.
  let end = 0;
  const hex = (b: Uint8Array, p: number, limit: number): number => {
    let value = 0;
    let i = p;
    for (; i < limit && i - p < 9; i++) {
      const c = b[i] as number;
      if (c === PIPE) break;
      let d: number;
      if (c >= 48 && c <= 57) d = c - 48;
      else if (c >= 65 && c <= 70) d = c - 55;
      else if (c >= 97 && c <= 102) d = c - 87;
      else return -1;
      value = value * 16 + d;
    }
    if (i === p || i - p > 8) return -1;
    end = i;
    return value;
  };
  // A count field: "0" or 1-9 digits without a leading zero.
  const count = (b: Uint8Array, p: number, limit: number): number => {
    let value = 0;
    let i = p;
    for (; i < limit && i - p < 10; i++) {
      const c = b[i] as number;
      if (c === PIPE) break;
      if (c < 48 || c > 57) return -1;
      value = value * 10 + c - 48;
    }
    const n = i - p;
    if (n === 0 || n > 9 || (n > 1 && b[p] === 48)) return -1;
    end = i;
    return value;
  };
  const two = (b: Uint8Array, p: number, max: number): number => {
    const h = (b[p] as number) - 48;
    const l = (b[p + 1] as number) - 48;
    if (h < 0 || h > 9 || l < 0 || l > 9) return -1;
    const v = h * 10 + l;
    return v > max ? -1 : v;
  };

  // Epoch ms of the timestamp at p (ending at "|", which end is set to), or -1 when the decoder must check it:
  // the remembered date, then the time part of zod's iso.datetime({ offset: true }).
  const stamp = (b: Uint8Array, start: number, limit: number): number => {
    let p = start;
    if (date.length !== 11 || p + 19 > limit) return -1;
    for (let i = 0; i < 11; i++) if (b[p + i] !== date[i]) return -1;
    p += 11;
    const h = two(b, p, 23);
    const mi = two(b, p + 3, 59);
    const s = two(b, p + 6, 59);
    if (h < 0 || mi < 0 || s < 0 || b[p + 2] !== 58 || b[p + 5] !== 58) {
      return -1;
    }
    p += 8;
    let ms = 0;
    if (b[p] === 46) {
      const start = ++p;
      while (p < limit && (b[p] as number) >= 48 && (b[p] as number) <= 57) {
        if (p - start < 3) ms = ms * 10 + (b[p] as number) - 48;
        p++;
      }
      if (p === start) return -1;
      for (let k = p - start; k < 3; k++) ms *= 10;
    }
    let offset = 0;
    if (b[p] === 90) p++;
    else if (b[p] === 43 || b[p] === 45) {
      if (p + 6 > limit) return -1;
      const oh = two(b, p + 1, 23);
      const om = two(b, p + 4, 59);
      if (oh < 0 || om < 0 || b[p + 3] !== 58) return -1;
      offset = (b[p] === 45 ? -1 : 1) * (oh * 60 + om);
      p += 6;
    } else return -1;
    if (b[p] !== PIPE) return -1;
    end = p;
    return dateMs + (h * 3600 + (mi - offset) * 60 + s) * 1000 + ms;
  };
  // Skips a free-text field at p, checking its UTF-8; returns the "|" or limit, or -1.
  const text = (b: Uint8Array, start: number, limit: number): number => {
    let p = start;
    while (p < limit) {
      const c = b[p] as number;
      if (c === PIPE) break;
      if (c < 0x80) p++;
      else {
        p = utf8Sequence(b, p, limit);
        if (p < 0) return -1;
      }
    }
    return p;
  };

  // Damage inputs of a 21/22 line, or a recap entry when it is on a player; false when the decoder must read it.
  const fast = (
    b: Uint8Array,
    from: number,
    limit: number,
    windowId: number | undefined,
    lineNumber: number,
  ): boolean => {
    if (b[from] !== 50 || (b[from + 1] !== 49 && b[from + 1] !== 50)) {
      return false;
    }
    if (b[from + 2] !== PIPE) return false;
    const timeMs = stamp(b, from + 3, limit);
    if (timeMs < 0) return false;
    let p = end;

    let source = 0;
    let target = 0;
    let owner = 0;
    let targetIndex = 0;
    let actionId = 0;
    // As sequenceOf: 1-8 hex digits, else -1.
    let sequence = -1;
    // Start and end of fields 0-5 (ids and names) and 22-23 (target HP).
    const at = spans;
    let field = 0;
    for (p++; ; field++) {
      let value = 0;
      const start = p;
      if (
        field === 0 ||
        field === 2 ||
        field === 4 ||
        (field >= 6 && field < 22)
      ) {
        value = hex(b, p, limit);
        if (value < 0) return false;
        if (field === 0) source = value;
        else if (field === 2) actionId = value;
        else if (field === 4) target = value;
        else if (field >= 6) pairs[field - 6] = value;
        p = end;
      } else if (field === 43 || field === 44) {
        value = count(b, p, limit);
        if (value < 0) return false;
        if (field === 43) targetIndex = value;
        // 0/0 is what targetless E0000000 lines carry in the 3.0.3.7 logs; the guide shows count 1.
        else if (targetIndex >= value && (targetIndex !== 0 || value !== 0)) {
          return false;
        }
        p = end;
      } else if (field === 42) {
        sequence = hex(b, p, limit);
        if (sequence >= 0) p = end;
        else {
          p = text(b, p, limit);
          if (p < 0) return false;
        }
      } else if (field === 45) {
        if (b[p] !== PIPE && p < limit) {
          owner = hex(b, p, limit);
          if (owner < 0) return false;
          p = end;
        }
      } else {
        // Hex and count fields admit only ASCII, so checking the skipped fields covers the whole line.
        p = text(b, p, limit);
        if (p < 0) return false;
      }
      if (field < 6) {
        at[field * 2] = start;
        at[field * 2 + 1] = p;
      } else if (field === 22 || field === 23) {
        at[field * 2 - 32] = start;
        at[field * 2 - 31] = p;
      }
      if (p >= limit) break;
      if (b[p] !== PIPE) return false;
      p++;
    }
    if (field !== ACTION_FIELDS - 1) return false;

    const caster = isPlayer(source) ? source : isPlayer(owner) ? owner : 0;
    if (isPlayer(target)) {
      // As deathTracker.hit: damage figures and heals on a player go to its recap.
      let damage = 0;
      let heal = 0;
      for (let i = 0; i < 16; i += 2) {
        const f = (pairs[i] as number) & 0xff;
        const v = pairs[i + 1] as number;
        if (f !== 3 && f !== 5 && f !== 6 && f !== 4) continue;
        if (f !== 4 && v & 0x100) continue;
        const amount =
          v & 0x4000
            ? ((v & 0xff) << 16) |
              (((v >>> 24) & 0xff) << 8) |
              ((v >>> 16) & 0xff)
            : v >>> 16;
        if (f === 4) heal += amount;
        else damage += amount;
      }
      const hp = decimal(b, at[12] as number, at[13] as number);
      const maxHp = decimal(b, at[14] as number, at[15] as number);
      // As healingTracker.action: enemies' damage is taken, a player's (or its pet's) heal is healing.
      if (caster === 0) healing.taken(windowId, target, timeMs, damage);
      else
        healing.heal(
          windowId,
          caster,
          timeMs,
          heal,
          overhealOf(heal, hp, maxHp),
        );
      // As castTracker.action: damage on a player is not a cast's damage.
      casts.line(
        windowId,
        source,
        caster,
        sequence,
        targetIndex,
        actionId,
        () =>
          nameOf(
            actionNames,
            actionId,
            b.subarray(at[6] as number, at[7] as number),
          ),
        timeMs,
        lineNumber,
        target,
        0,
        heal,
        comboIn(pairs),
      );
      if (damage === 0 && heal === 0) return true;
      deaths.remember(nameOf(ids, target, b.subarray(at[8], at[9])), {
        lineNumber,
        timeMs,
        kind: "action",
        id: actionId,
        name: nameOf(
          actionNames,
          actionId,
          b.subarray(at[6] as number, at[7] as number),
        ),
        sourceId: nameOf(ids, source, b.subarray(at[0], at[1])),
        sourceName: nameOf(
          sourceNames,
          source,
          b.subarray(at[2] as number, at[3] as number),
        ),
        damage,
        heal,
        hp,
        maxHp,
      });
      return true;
    }
    if (windowId === undefined || caster === 0) return true;
    // As progressTracker.action; the name is decoded only for a target's first line in the window.
    progress.hit(
      windowId,
      caster,
      target,
      decimal(b, at[12] as number, at[13] as number),
      decimal(b, at[14] as number, at[15] as number),
      lineNumber,
      timeMs,
      () => names.decode(b.subarray(at[10] as number, at[11] as number)),
    );
    const player = caster;
    let heal = 0;
    for (let i = 0; i < 16; i += 2) {
      if (((pairs[i] as number) & 0xff) !== 4) continue;
      const v = pairs[i + 1] as number;
      heal +=
        v & 0x4000
          ? ((v & 0xff) << 16) |
            (((v >>> 24) & 0xff) << 8) |
            ((v >>> 16) & 0xff)
          : v >>> 16;
    }
    healing.heal(
      windowId,
      caster,
      timeMs,
      heal,
      overhealOf(
        heal,
        decimal(b, at[12] as number, at[13] as number),
        decimal(b, at[14] as number, at[15] as number),
      ),
    );
    let dealt = 0;
    for (let i = 0; i < 16; i += 2) {
      const f = pairs[i] as number;
      const v = pairs[i + 1] as number;
      const outcome = f & 0xff;
      if (outcome !== 3 && outcome !== 5 && outcome !== 6) continue;
      // LogGuide "Ability Damage", as damageOf in events.ts.
      if (v & 0x100) continue;
      const amount =
        v & 0x4000
          ? ((v & 0xff) << 16) |
            (((v >>> 24) & 0xff) << 8) |
            ((v >>> 16) & 0xff)
          : v >>> 16;
      const actor = player as ActorId;
      out.push({ type: "damage", windowId, actor, timeMs, amount });
      dealt += amount;
    }
    casts.line(
      windowId,
      source,
      caster,
      sequence,
      targetIndex,
      actionId,
      () =>
        nameOf(
          actionNames,
          actionId,
          b.subarray(at[6] as number, at[7] as number),
        ),
      timeMs,
      lineNumber,
      target,
      dealt,
      heal,
      comboIn(pairs),
    );
    return true;
  };

  // A well-formed 24 line on a player goes to its recap (as deathTracker.tick); false when the decoder must read it.
  const fastPeriodic = (
    b: Uint8Array,
    from: number,
    limit: number,
    lineNumber: number,
    windowId: number | undefined,
  ): boolean => {
    const timeMs = stamp(b, from + 3, limit);
    if (timeMs < 0) return false;
    let p = end + 1;
    const at = spans;
    let source = 0;
    let target = 0;
    let effectId = 0;
    let amount = 0;
    let field = 0;
    for (; ; field++) {
      const start = p;
      if (field === 0 || field === 3 || field === 4 || field === 15) {
        const value = hex(b, p, limit);
        if (value < 0) return false;
        // Nothing on a non-player target reaches the result, valid line or not.
        if (field === 0 && !isPlayer(value)) return true;
        if (field === 0) target = value;
        else if (field === 3) effectId = value;
        else if (field === 4) amount = value;
        else if (field === 15) source = value;
        p = end;
      } else {
        p = text(b, p, limit);
        if (p < 0) return false;
      }
      if (
        field <= 2 ||
        field === 5 ||
        field === 6 ||
        field === 15 ||
        field === 16
      ) {
        at[field * 2] = start;
        at[field * 2 + 1] = p;
      }
      if (p >= limit) break;
      if (b[p] !== PIPE) return false;
      p++;
    }
    if (field !== PERIODIC_FIELDS - 1) return false;
    // "DoT" or "HoT" exactly.
    const w = at[4] as number;
    if (
      (at[5] as number) - w !== 3 ||
      (b[w] !== 68 && b[w] !== 72) ||
      b[w + 1] !== 111 ||
      b[w + 2] !== 84
    )
      return false;
    const dot = b[w] === 68;
    // As healingTracker.periodic.
    if (dot) healing.taken(windowId, target, timeMs, amount);
    else healing.hot(windowId, timeMs, amount);
    deaths.remember(nameOf(ids, target, b.subarray(at[0], at[1])), {
      lineNumber,
      timeMs,
      kind: dot ? "dot" : "hot",
      id: effectId,
      name: "",
      sourceId: nameOf(ids, source, b.subarray(at[30], at[31])),
      sourceName: nameOf(
        sourceNames,
        source,
        b.subarray(at[32] as number, at[33] as number),
      ),
      damage: dot ? amount : 0,
      heal: dot ? 0 : amount,
      hp: decimal(b, at[10] as number, at[11] as number),
      maxHp: decimal(b, at[12] as number, at[13] as number),
    });
    return true;
  };

  // Feeds a well-formed 26/30 line to the uptime tracker, or returns false when the decoder must read it.
  const fastStatus = (b: Uint8Array, from: number, limit: number): boolean => {
    const time = stamp(b, from + 3, limit);
    if (time < 0) return false;
    let p = end + 1;
    let effectId = 0;
    let duration: number | undefined;
    let source = 0;
    let target = 0;
    let nameFrom = 0;
    let nameTo = 0;
    let field = 0;
    for (; ; field++) {
      if (field === 0 || field === 3 || field === 5 || field === 7) {
        const value = hex(b, p, limit);
        if (value < 0) return false;
        if (field === 0) effectId = value;
        else if (field === 3) source = value;
        else if (field === 5) {
          // Nothing on a non-player target reaches the result, valid line or not.
          if (!isPlayer(value)) return true;
          target = value;
        }
        p = end;
      } else if (field === 2) {
        // A plain decimal, read as Number() would read it; anything else is undefined.
        let digits = 0;
        let scale = 0;
        let value = 0;
        let i = p;
        for (
          ;
          i < limit && (b[i] as number) >= 48 && (b[i] as number) <= 57;
          i++
        )
          value = value * 10 + (b[i] as number) - 48;
        digits = i - p;
        if (digits > 0 && b[i] === 46) {
          const dot = ++i;
          for (
            ;
            i < limit && (b[i] as number) >= 48 && (b[i] as number) <= 57;
            i++
          )
            value = value * 10 + (b[i] as number) - 48;
          scale = i - dot;
          if (scale === 0) digits = 0;
        }
        if (digits > 0 && (i === limit || b[i] === PIPE)) {
          // More digits than a double holds exactly: let Number() decide.
          if (digits + scale > 15) return false;
          duration = value / 10 ** scale;
          p = i;
        } else {
          p = text(b, p, limit);
          if (p < 0) return false;
        }
      } else {
        const start = p;
        p = text(b, p, limit);
        if (p < 0) return false;
        if (field === 1) {
          nameFrom = start;
          nameTo = p;
        }
      }
      if (p >= limit) break;
      if (b[p] !== PIPE) return false;
      p++;
    }
    if (field !== STATUS_FIELDS - 1) return false;
    const window = scanner.window;
    if (b[from] === 50) {
      // Names repeat per effect, so decode only when the bytes differ from the last ones seen.
      let known = named.get(effectId);
      const bytes = b.subarray(nameFrom, nameTo);
      if (
        known === undefined ||
        known.bytes.length !== bytes.length ||
        !known.bytes.every((v, i) => v === bytes[i])
      ) {
        known = { bytes: bytes.slice(), name: names.decode(bytes) };
        named.set(effectId, known);
      }
      const name = known.name;
      revives.add(time, source, target, effectId, window?.lineNumber);
      tracker.add(time, source, target, effectId, duration, name, window);
    } else tracker.remove(time, source, target, effectId, window);
    return true;
  };

  for (const _ of eachLine(
    chunks,
    reportKinds,
    (bytes, from, to, terminated, lineNumber, byteOffset) => {
      const window = scanner.window;
      const b0 = bytes[from];
      const b1 = bytes[from + 1];
      const limit = terminated && bytes[to - 1] === 13 ? to - 1 : to;
      if (
        lineNumber > 1 &&
        bytes[from + 2] === PIPE &&
        ((b0 === 50 && b1 === 54) || (b0 === 51 && b1 === 48))
      ) {
        if (fastStatus(bytes, from, limit)) return;
        decode(bytes, from, to, terminated, lineNumber, byteOffset);
        return;
      }
      if (
        lineNumber > 1 &&
        b0 === 50 &&
        b1 === 52 &&
        bytes[from + 2] === PIPE &&
        fastPeriodic(bytes, from, limit, lineNumber, window?.lineNumber)
      )
        return;
      const action = b0 === 50 && (b1 === 49 || b1 === 50) && lineNumber > 1;
      if (action && fast(bytes, from, limit, window?.lineNumber, lineNumber)) {
        return;
      }
      decode(bytes, from, to, terminated, lineNumber, byteOffset);
    },
  )) {
    yield* out;
    out.length = 0;
  }
  scanner.finish(encounters);
  closeWindows();
  outcomes.finish(decided);
  pushOutcomes();
  yield* out;
}
