import { type ActorId, seriesTracker, type WindowSeries } from "@review/combat";
import { creditOf, isPlayer } from "./actors";
import { type CancelWindow, cancelTracker } from "./cancels";
import { type CastBarWindow, castBarTracker } from "./cast-bars";
import { type CastWindow, castTracker, isComboFlag, sequenceOf } from "./casts";
import { combatInput, partyTracker } from "./combat-input";
import {
  type BuffShareWindow,
  buffShareTracker,
  onEnemies,
} from "./damage-buffs";
import { deathTracker, type PlayerDeath } from "./deaths";
import { type EncounterItem, encounterScanner } from "./encounters";
import type { ActItem } from "./envelope";
import { type ActEventItem, amountOf, typeItem } from "./events";
import { type HealingWindow, healingTracker, overhealOf } from "./healing";
import {
  type JobInput,
  type JobSummaryItem,
  type JobWindowResult,
  summarizeJobInputs,
  summaryKinds,
} from "./jobs";
import { eachLine, lineParser, utf8Sequence } from "./lines";
import { nameTracker, type PlayerName } from "./names";
import { type EncounterOutcome, outcomeTracker } from "./outcomes";
import { type ActorOwner, ownerTracker } from "./owners";
import { type BossProgress, progressTracker } from "./progress";
import {
  enemyMitigation,
  type RaidwideWindow,
  raidwideTracker,
} from "./raidwides";
import { type ReviveWindow, reviveTracker } from "./revives";
import { type StatusEventWindow, statusEventTracker } from "./status-events";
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

// summaryKinds plus the status lines (26, 30) that uptime reads, the deaths (25) with their DoT/HoT ticks (24) and the
// director lines (33) that outcomes read, the cast bar lines (20), the targetable lines (34), enemy
// removals (04) and cancelled casts (23).
export const reportKinds: ReadonlySet<string> = new Set([
  ...summaryKinds,
  "24",
  "25",
  "26",
  "30",
  "33",
  "20",
  "34",
  "04",
  "23",
]);

export type DeathItem = Readonly<{ type: "death"; death: PlayerDeath }>;
export type OutcomeItem = Readonly<{
  type: "outcome";
  outcome: EncounterOutcome;
}>;
export type NameItem = Readonly<{ type: "name"; name: PlayerName }>;
export type OwnerItem = Readonly<{ type: "owner"; owner: ActorOwner }>;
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
// Items that stream as their lines are read, before the next window item.
type StreamItem = DeathItem | OutcomeItem | NameItem | OwnerItem;
export type LogItem =
  WindowItem | StreamItem | Exclude<JobSummaryItem, { type: "result" }>;

// One pass over the log: decoded events feed every analysis's tracker; each window yields one item at its close,
// deaths, outcomes, names and owners stream as they are read. 21/22 lines outside every window are read too, since a
// recap reads lines on players wherever they are; 25 lines always go through the decoder. A 21/22, 24 or 26/30 line is
// read straight from its bytes when every check the decoder makes passes; any other wanted line, or one that fails a
// check, goes through the decoder, so both give the same items (decodeOnly; tests compare them). A 21/22 line outside
// every window and a 24 or 26/30 line on a non-player target cannot change the result, so they are not read further.
// decodeOnly sends every line through the decoder; tests compare it with the byte paths.
export function* summarizeLog(
  chunks: Iterable<Uint8Array>,
  groups: ReadonlyMap<number, string> = new Map(),
  decodeOnly = false,
): Generator<LogItem, void, undefined> {
  const stream: StreamItem[] = [];
  const parts = new Map<number, WindowParts>();
  const series = seriesTracker();
  // The same damage and window inputs feed the per-second series.
  function* tee(items: Iterable<JobInput>) {
    for (const input of items) {
      if (input.type !== "combatant" && input.type !== "diagnostic") {
        const found = series.observe(input);
        if (found) partsOf(parts, found.windowId).series = found;
      }
      yield input;
    }
  }
  for (const item of summarizeJobInputs(
    tee(inputs(chunks, stream, parts, groups, decodeOnly)),
  )) {
    yield* stream.splice(0);
    if (item.type !== "result") {
      yield item;
      continue;
    }
    const { windowId } = item.result;
    yield Object.freeze({
      type: "window",
      result: item.result,
      ...parts.get(windowId),
    });
    parts.delete(windowId);
  }
  yield* stream.splice(0);
}

function partsOf(parts: Map<number, WindowParts>, windowId: number) {
  let found = parts.get(windowId);
  if (found === undefined) {
    found = {};
    parts.set(windowId, found);
  }
  return found;
}

function* inputs(
  chunks: Iterable<Uint8Array>,
  stream: StreamItem[],
  parts: Map<number, WindowParts>,
  groups: ReadonlyMap<number, string>,
  decodeOnly: boolean,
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
  const cancels = cancelTracker();
  const targets = targetableTracker();
  const statuses = statusEventTracker();
  const playerName = nameTracker();
  const ownerOf = ownerTracker();
  const revives = reviveTracker();
  const shares = buffShareTracker();
  const raids = raidwideTracker();
  const decided: EncounterOutcome[] = [];
  const pushOutcomes = () => {
    for (const outcome of decided)
      stream.push(Object.freeze({ type: "outcome", outcome }));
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
      const found = partsOf(parts, item.encounter.start.lineNumber);
      found.progress = progress.close(item.encounter);
      found.bars = bars.close(item.encounter);
      found.cancels = cancels.close(item.encounter);
      found.targetable = targets.close(item.encounter);
      found.statusEvents = statuses.close(item.encounter);
      found.revives = revives.close(item.encounter);
      found.casts = casts.close(item.encounter);
      found.healing = healing.close(item.encounter);
      found.uptime = tracker.close(item.encounter);
      found.buffShares = shares.close(item.encounter);
      found.raidwides = raids.close(item.encounter);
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
      if (event.type === "remove-combatant") {
        targets.enemy(event, scanner.window?.lineNumber);
      } else if (event.type === "add-combatant") {
        targets.enemy(event, scanner.window?.lineNumber);
        shares.job(Number.parseInt(event.id, 16), event.jobId);
        out.push(Object.freeze({ type: "combatant", event }));
        const name = playerName(event);
        if (name) stream.push(Object.freeze({ type: "name", name }));
        const owner = ownerOf(event);
        if (owner) stream.push(Object.freeze({ type: "owner", owner }));
      } else if (event.type === "death") {
        targets.enemy(event, scanner.window?.lineNumber);
        revives.death(Number.parseInt(event.targetId, 16));
        const death = deaths.observe(event, scanner.window);
        if (death) stream.push(Object.freeze({ type: "death", death }));
      } else if (event.type === "party-list") {
        party.observe(event, scanner.window);
      } else if (event.type === "periodic") {
        deaths.tick(event);
        healing.periodic(event, scanner.window?.lineNumber);
      } else if (event.type === "action-effect") {
        deaths.hit(event);
        const hitMs = timestampMs(event.timestamp);
        if (
          hitMs !== undefined &&
          event.effects.some((e) => e.kind === "damage")
        )
          raids.hit(
            scanner.window?.lineNumber,
            hitMs,
            event.lineNumber,
            Number.parseInt(event.sourceId, 16),
            event.ownerId === undefined
              ? 0
              : Number.parseInt(event.ownerId, 16),
            Number.parseInt(event.targetId, 16),
            event.actionId,
            () => event.actionName,
            sequenceOf(event.sequence),
            event.effects.reduce(
              (sum, e) => (e.kind === "damage" ? sum + (e.damage ?? 0) : sum),
              0,
            ),
            event.targetHp,
            event.targetMaxHp,
          );
        healing.action(event, scanner.window?.lineNumber);
        progress.action(event, scanner.window?.lineNumber);
        casts.action(event, scanner.window?.lineNumber);
        const window = scanner.window;
        // combatInput yields one damage input per damage effect with a figure, in order (playerDamage).
        const flags = event.effects.flatMap((e) =>
          e.kind === "damage" && e.damage !== undefined
            ? [Number.parseInt(e.flags, 16)]
            : [],
        );
        let nth = 0;
        for (const input of combatInput([
          { type: "action-effect", event, window },
        ])) {
          if (input.type === "damage")
            shares.damage(
              input.windowId,
              input.actor,
              input.timeMs,
              input.amount,
              flags[nth++] ?? 0,
              event.actionId,
              Number.parseInt(event.targetId, 16),
            );
          out.push(input);
        }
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
          shares.add(time, source, target, event.effectId, event.duration);
          raids.add(
            time,
            source,
            target,
            event.effectId,
            event.duration,
            event.effectName,
          );
          statuses.add(
            time,
            source,
            target,
            event.effectId,
            event.duration,
            event.count,
            scanner.window?.lineNumber,
          );
        } else {
          statuses.remove(
            time,
            source,
            target,
            event.effectId,
            event.count,
            scanner.window?.lineNumber,
          );
          tracker.remove(time, source, target, event.effectId, scanner.window);
          shares.remove(time, source, target, event.effectId);
          raids.remove(time, source, target, event.effectId);
        }
      } else if (event.type === "cast-start") {
        bars.start(event, scanner.window?.lineNumber);
        cancels.start(event);
      } else if (event.type === "cancel") {
        cancels.cancel(event, scanner.window?.lineNumber);
      } else if (event.type === "targetable") {
        targets.toggle(event, scanner.window?.lineNumber);
      } else if (event.type === "director") {
        outcomes.event(event, scanner.window?.lineNumber, decided);
        pushOutcomes();
      } else {
        // A 01 reaches the tracker before the scanner closes a window at it.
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
    // Start and end of fields 0-5 (ids and names), 22-23 (target HP) and 34 (caster MP).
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
      } else if (field === 34) {
        at[16] = start;
        at[17] = p;
      }
      if (p >= limit) break;
      if (b[p] !== PIPE) return false;
      p++;
    }
    if (field !== ACTION_FIELDS - 1) return false;

    const caster = creditOf(source, owner);
    if (isPlayer(target)) {
      // As deathTracker.hit: damage figures and heals on a player go to its recap.
      let damage = 0;
      let heal = 0;
      let damaging = false;
      for (let i = 0; i < 16; i += 2) {
        const f = (pairs[i] as number) & 0xff;
        const v = pairs[i + 1] as number;
        if (f !== 3 && f !== 5 && f !== 6 && f !== 4) continue;
        if (f !== 4) damaging = true;
        if (f !== 4 && v & 0x100) continue;
        const amount = amountOf(v);
        if (f === 4) heal += amount;
        else damage += amount;
      }
      const hp = decimal(b, at[12] as number, at[13] as number);
      const maxHp = decimal(b, at[14] as number, at[15] as number);
      if (damaging)
        raids.hit(
          windowId,
          timeMs,
          lineNumber,
          source,
          owner,
          target,
          actionId,
          () =>
            nameOf(
              actionNames,
              actionId,
              b.subarray(at[6] as number, at[7] as number),
            ),
          sequence,
          damage,
          hp,
          maxHp,
        );
      // As healingTracker.action: enemies' damage is taken, a player's (or its pet's) heal is healing.
      if (caster === 0) healing.taken(windowId, target, timeMs, damage);
      else
        healing.heal(
          windowId,
          caster,
          timeMs,
          heal,
          overhealOf(heal, hp, maxHp),
          actionId,
          target,
          caster !== source,
          hp !== undefined && maxHp !== undefined && maxHp > 0,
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
        decimal(b, at[16] as number, at[17] as number),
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
      heal += amountOf(v);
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
      actionId,
      target,
      caster !== source,
      decimal(b, at[12] as number, at[13] as number) !== undefined &&
        (decimal(b, at[14] as number, at[15] as number) ?? 0) > 0,
    );
    let dealt = 0;
    let bonusPercent: number | undefined;
    for (let i = 0; i < 16; i += 2) {
      const f = pairs[i] as number;
      const v = pairs[i + 1] as number;
      const outcome = f & 0xff;
      if (outcome !== 3 && outcome !== 5 && outcome !== 6) continue;
      // LogGuide "Ability Damage", as damageOf in events.ts.
      if (v & 0x100) continue;
      if (outcome === 3) bonusPercent ??= f >>> 24;
      const amount = amountOf(v);
      const actor = player as ActorId;
      out.push({ type: "damage", windowId, actor, timeMs, amount });
      shares.damage(windowId, actor, timeMs, amount, f, actionId, target);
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
      decimal(b, at[16] as number, at[17] as number),
      bonusPercent,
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
    let count = 0;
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
          // On a non-player target only debuffs counted for buff shares, and players' own statuses
          // (status events), reach the result, valid line or not.
          if (
            !isPlayer(value) &&
            !isPlayer(source) &&
            !onEnemies.has(effectId) &&
            !enemyMitigation.has(effectId)
          )
            return true;
          target = value;
        } else count = value;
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
      const name = nameOf(named, effectId, b.subarray(nameFrom, nameTo));
      revives.add(time, source, target, effectId, window?.lineNumber);
      tracker.add(time, source, target, effectId, duration, name, window);
      shares.add(time, source, target, effectId, duration);
      raids.add(time, source, target, effectId, duration, name);
      statuses.add(
        time,
        source,
        target,
        effectId,
        duration,
        count,
        window?.lineNumber,
      );
    } else {
      statuses.remove(
        time,
        source,
        target,
        effectId,
        count,
        window?.lineNumber,
      );
      tracker.remove(time, source, target, effectId, window);
      shares.remove(time, source, target, effectId);
      raids.remove(time, source, target, effectId);
    }
    return true;
  };

  for (const _ of eachLine(
    chunks,
    reportKinds,
    (bytes, from, to, terminated, lineNumber, byteOffset) => {
      if (decodeOnly)
        return decode(bytes, from, to, terminated, lineNumber, byteOffset);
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
