import { creditOf, isPlayer, parseId } from "./actors";
import {
  type ActEvent,
  type ActionEffect,
  amountOf,
  HEAL,
  NO_FIGURE,
  OUTCOMES,
  type Periodic,
  type StatusChange,
  secondsOf,
} from "./events";
import { type Line, PIPE, validUtf8 } from "./lines";
import { enemyBuffs } from "./party-buffs";
import { enemyMitigation } from "./raidwides";
import { stampMs, timestampMs } from "./time";

// The lines that make up most of a log, as the numbers the analyses read. Each comes from the line's bytes
// (byteReadings) or from its decoded event (eventReading); both give the same, and tests compare them.

// A 21/22 line: one action on one target.
export type Hit = {
  type: "hit";
  timeMs: number;
  lineNumber: number;
  source: number;
  // The player the line counts for (creditOf), else 0.
  caster: number;
  target: number;
  actionId: number;
  // -1 when the field is not 1-8 hex digits; such a line never joins a cast.
  sequence: number;
  targetIndex: number;
  // The target's HP before the line's effects and the caster's MP; undefined when not plain decimals.
  hp: number | undefined;
  maxHp: number | undefined;
  mp: number | undefined;
  // Sums of the damage and heal figures.
  damage: number;
  heal: number;
  // Whether it has a damage effect, with or without a figure.
  damaging: boolean;
  // Flags and amount of each damage effect with a figure, in turn.
  figures: number[];
  // A landed combo step.
  combo: boolean;
  // The first normal damage effect's bonus share; zero is a known lack of bonus.
  bonusPercent: number | undefined;
  sourceId: () => string;
  sourceName: () => string;
  actionName: () => string;
  targetName: () => string;
};
// A 24 line on a player.
export type Tick = {
  type: "tick";
  timeMs: number;
  lineNumber: number;
  target: number;
  dot: boolean;
  effectId: number;
  amount: number;
  hp: number | undefined;
  maxHp: number | undefined;
  sourceId: () => string;
  sourceName: () => string;
};
// A 26 (add) or 30 line; duration in seconds, undefined when the line has none.
export type StatusLine = {
  type: "status";
  add: boolean;
  timeMs: number;
  source: number;
  target: number;
  effectId: number;
  duration: number | undefined;
  count: number;
  name: () => string;
};
export type Reading = Hit | Tick | StatusLine;

// Effect 1B with this bit is a landed combo step (observed in the 3.0.3.7 logs: a step without it gets no gauge).
const COMBO = 0x1b;
const LANDED = 0x100;
export const sequenceOf = (s: string) =>
  /^[0-9A-Fa-f]{1,8}$/.test(s) ? Number.parseInt(s, 16) : -1;
// Players' own statuses, those on players and the enemy debuffs the analyses track; no other reaches the result.
const statusMatters = ({ source, target, effectId }: StatusLine) =>
  isPlayer(target) ||
  isPlayer(source) ||
  enemyBuffs.has(effectId) ||
  enemyMitigation.has(effectId);
export const expiryOf = ({ timeMs, duration }: StatusLine) =>
  duration === undefined
    ? Number.POSITIVE_INFINITY
    : timeMs + Math.round(duration * 1000);

// Adds one flag/value pair to a hit.
function addEffect(hit: Hit, flags: number, value: number) {
  const type = flags & 0xff;
  if (type === HEAL) hit.heal += amountOf(value);
  else if (OUTCOMES[type]) {
    hit.damaging = true;
    if (value & NO_FIGURE) return;
    const amount = amountOf(value);
    if (OUTCOMES[type] === "damage") hit.bonusPercent ??= flags >>> 24;
    hit.damage += amount;
    hit.figures.push(flags, amount);
  } else if (type === COMBO && flags & LANDED) hit.combo = true;
}
const NO_EFFECTS = {
  damage: 0,
  heal: 0,
  damaging: false,
  combo: false,
  bonusPercent: undefined,
};

function hitOf(event: ActionEffect, timeMs: number): Hit {
  const source = parseId(event.sourceId);
  const hit: Hit = {
    type: "hit",
    timeMs,
    lineNumber: event.lineNumber,
    source,
    caster: creditOf(source, parseId(event.ownerId ?? "0")),
    target: parseId(event.targetId),
    actionId: event.actionId,
    sequence: sequenceOf(event.sequence),
    targetIndex: event.targetIndex,
    hp: event.targetHp,
    maxHp: event.targetMaxHp,
    mp: event.sourceMp,
    ...NO_EFFECTS,
    figures: [],
    sourceId: () => event.sourceId,
    sourceName: () => event.sourceName,
    actionName: () => event.actionName,
    targetName: () => event.targetName,
  };
  for (const e of event.effects)
    addEffect(hit, parseId(e.flags), parseId(e.value));
  return hit;
}

const tickOf = (event: Periodic, timeMs: number): Tick => ({
  type: "tick",
  timeMs,
  lineNumber: event.lineNumber,
  target: parseId(event.targetId),
  dot: event.which === "DoT",
  effectId: event.effectId,
  amount: event.amount,
  hp: event.targetHp,
  maxHp: event.targetMaxHp,
  sourceId: () => event.sourceId,
  sourceName: () => event.sourceName,
});

const statusOf = (event: StatusChange, timeMs: number): StatusLine => ({
  type: "status",
  add: event.type === "status-add",
  timeMs,
  source: parseId(event.sourceId),
  target: parseId(event.targetId),
  effectId: event.effectId,
  duration: event.duration,
  count: event.count,
  name: () => event.effectName,
});

export function eventReading(event: ActEvent): Reading | undefined {
  if (event.type === "raw") return undefined;
  const timeMs = timestampMs(event.timestamp);
  if (timeMs === undefined) return undefined;
  if (event.type === "action-effect") return hitOf(event, timeMs);
  if (event.type === "periodic") return tickOf(event, timeMs);
  if (event.type === "status-add" || event.type === "status-remove")
    return statusOf(event, timeMs);
  return undefined;
}

// Fields per kind after the kind itself: the layouts of events.ts plus the timestamp.
const ACTION_FIELDS = 54;
const TICK_FIELDS = 30;
const STATUS_FIELDS = 12;
// Names repeat, so their text is kept by a hash of the bytes and decoded only when those differ.
const NAME_SLOTS = 4096;

// Reads 21, 22, 24, 26 and 30 lines straight from their bytes. The result is reused for the next line; undefined when
// the line does not fit its layout or no analysis reads it (its target, outside a window, or a status nothing tracks).
export function byteReadings() {
  let b: Uint8Array = new Uint8Array(0);
  // Where each field starts; a field ends one byte before the next one starts. Field 0 is the timestamp.
  const at = new Int32Array(ACTION_FIELDS + 2);
  const names: { bytes: Uint8Array; text: string }[] = [];
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

  // Finds the fields of the line; false when there are not exactly this many or one is not UTF-8.
  const split = (from: number, to: number, fields: number) => {
    const bytes = b;
    let n = 1;
    let bits = 0;
    at[0] = from;
    for (let p = from; p < to; p++) {
      const c = bytes[p] as number;
      if (c === PIPE) {
        if (n === fields) return false;
        if (bits > 0x7f && !validUtf8(bytes, at[n - 1] as number, p))
          return false;
        bits = 0;
        at[n++] = p + 1;
      } else bits |= c;
    }
    at[n] = to + 1;
    return (
      n === fields && (bits < 0x80 || validUtf8(bytes, at[n - 1] as number, to))
    );
  };
  // As HEX in events.ts; -1 when it does not match.
  const hex = (i: number) => {
    const bytes = b;
    const end = (at[i + 1] as number) - 1;
    let p = at[i] as number;
    if (end === p || end - p > 8) return -1;
    let value = 0;
    for (; p < end; p++) {
      const c = bytes[p] as number;
      const lower = c | 0x20;
      if (c >= 48 && c <= 57) value = value * 16 + c - 48;
      else if (lower >= 97 && lower <= 102) value = value * 16 + lower - 87;
      else return -1;
    }
    return value;
  };
  // As decimal in events.ts.
  const decimal = (i: number, digits = 15) => {
    const bytes = b;
    const end = (at[i + 1] as number) - 1;
    let p = at[i] as number;
    if (end === p || end - p > digits) return undefined;
    let value = 0;
    for (; p < end; p++) {
      const digit = (bytes[p] as number) - 48;
      if (digit < 0 || digit > 9) return undefined;
      value = value * 10 + digit;
    }
    return value;
  };
  // As count in events.ts; -1 when it does not match.
  const count = (i: number) => {
    const from = at[i] as number;
    const padded = b[from] === 48 && (at[i + 1] as number) - from > 2;
    return padded ? -1 : (decimal(i, 9) ?? -1);
  };
  const text = (i: number) => {
    const from = at[i] as number;
    const end = (at[i + 1] as number) - 1;
    let hash = 0;
    for (let p = from; p < end; p++)
      hash = (Math.imul(hash, 31) + (b[p] as number)) | 0;
    const slot = hash & (NAME_SLOTS - 1);
    const known = names[slot];
    if (known?.bytes.length === end - from) {
      let p = 0;
      while (p < known.bytes.length && known.bytes[p] === b[from + p]) p++;
      if (p === known.bytes.length) return known.text;
    }
    const bytes = b.slice(from, end);
    const made = { bytes, text: decoder.decode(bytes) };
    names[slot] = made;
    return made.text;
  };
  const stamp = () => stampMs(b, at[0] as number, (at[1] as number) - 1);

  const hit: Hit = {
    type: "hit",
    timeMs: 0,
    lineNumber: 0,
    source: 0,
    caster: 0,
    target: 0,
    actionId: 0,
    sequence: 0,
    targetIndex: 0,
    hp: undefined,
    maxHp: undefined,
    mp: undefined,
    ...NO_EFFECTS,
    figures: [],
    sourceId: () => text(1),
    sourceName: () => text(2),
    actionName: () => text(4),
    targetName: () => text(6),
  };
  const readHit = (line: Line, open: boolean): Hit | undefined => {
    if (!split(line.from + 3, line.to, ACTION_FIELDS)) return undefined;
    const target = hex(5);
    if (target < 0 || !(open || isPlayer(target))) return undefined;
    const source = hex(1);
    const actionId = hex(3);
    const ownerless = at[47] === (at[46] as number) + 1;
    const owner = ownerless ? 0 : hex(46);
    const index = count(44);
    const targets = count(45);
    const fits = index < targets || (index === 0 && targets === 0);
    if (source < 0 || actionId < 0 || owner < 0 || index < 0 || !fits)
      return undefined;
    hit.damage = 0;
    hit.heal = 0;
    hit.damaging = false;
    hit.combo = false;
    hit.bonusPercent = undefined;
    hit.figures.length = 0;
    for (let i = 7; i < 23; i += 2) {
      // Most of the eight pairs are "0|0".
      if ((at[i + 2] as number) - (at[i] as number) === 4) {
        const from = at[i] as number;
        if (b[from] === 48 && b[from + 2] === 48) continue;
      }
      const flags = hex(i);
      const value = hex(i + 1);
      if (flags < 0 || value < 0) return undefined;
      if (flags !== 0) addEffect(hit, flags, value);
    }
    hit.timeMs = stamp();
    hit.lineNumber = line.lineNumber;
    hit.source = source;
    hit.caster = creditOf(source, owner);
    hit.target = target;
    hit.actionId = actionId;
    hit.sequence = hex(43);
    hit.targetIndex = index;
    hit.hp = decimal(23);
    hit.maxHp = decimal(24);
    hit.mp = decimal(35);
    return hit;
  };

  const tick: Tick = {
    type: "tick",
    timeMs: 0,
    lineNumber: 0,
    target: 0,
    dot: false,
    effectId: 0,
    amount: 0,
    hp: undefined,
    maxHp: undefined,
    sourceId: () => text(16),
    sourceName: () => text(17),
  };
  const readTick = (line: Line): Tick | undefined => {
    if (!split(line.from + 3, line.to, TICK_FIELDS)) return undefined;
    tick.target = hex(1);
    const which = text(3);
    tick.effectId = hex(4);
    tick.amount = hex(5);
    if (!isPlayer(tick.target) || tick.effectId < 0 || tick.amount < 0)
      return undefined;
    if ((which !== "DoT" && which !== "HoT") || hex(16) < 0) return undefined;
    tick.timeMs = stamp();
    tick.lineNumber = line.lineNumber;
    tick.dot = which === "DoT";
    tick.hp = decimal(6);
    tick.maxHp = decimal(7);
    return tick;
  };

  const status: StatusLine = {
    type: "status",
    add: false,
    timeMs: 0,
    source: 0,
    target: 0,
    effectId: 0,
    duration: undefined,
    count: 0,
    name: () => text(2),
  };
  const readStatus = (line: Line): StatusLine | undefined => {
    if (!split(line.from + 3, line.to, STATUS_FIELDS)) return undefined;
    status.effectId = hex(1);
    status.source = hex(4);
    status.target = hex(6);
    status.count = hex(8);
    if (status.effectId < 0 || status.source < 0) return undefined;
    if (status.target < 0 || status.count < 0 || !statusMatters(status))
      return undefined;
    status.timeMs = stamp();
    status.duration = secondsOf(text(3));
    status.add = b[line.from] === 50;
    return status;
  };

  return {
    // Whether the line is of a kind read here: 21, 22, 24, 26 or 30.
    reads({ bytes, from }: Line) {
      const second = bytes[from + 1] as number;
      if (bytes[from + 2] !== PIPE) return false;
      return bytes[from] === 50
        ? second === 49 || second === 50 || second === 52 || second === 54
        : bytes[from] === 51 && second === 48;
    },
    read(line: Line, open: boolean): Reading | undefined {
      b = line.bytes;
      const second = b[line.from + 1];
      const reading =
        second === 52
          ? readTick(line)
          : second === 54 || second === 48
            ? readStatus(line)
            : readHit(line, open);
      return reading && !Number.isNaN(reading.timeMs) ? reading : undefined;
    },
  };
}
