import {
  type ActItem,
  type ActRecord,
  type Diagnostic,
  decodeActStream,
} from "./envelope";
import { deepFreeze } from "./freeze";

type Source = Readonly<{
  lineNumber: number;
  byteOffset: number;
  timestamp: string;
}>;

export type Effect =
  | Readonly<{
      kind: "damage";
      outcome: "damage" | "blocked" | "parried";
      flags: string;
      value: string;
      // undefined when the documented hallowed mask (0x0100) says there is no figure.
      damage: number | undefined;
      critical: boolean;
      directHit: boolean;
      // Flags high byte: normal damage bonus share; blocks/parries encode reduction.
      bonusPercent?: number | undefined;
    }>
  // Effect type 04; the amount uses the damage encoding (the LogGuide decodes heals the same way).
  | Readonly<{
      kind: "heal";
      flags: string;
      value: string;
      amount: number;
      critical: boolean;
    }>
  | Readonly<{ kind: "other"; flags: string; value: string }>;

export const HEAL = 4;
// Effect types that deal damage (the flags' low byte).
export const OUTCOMES: Readonly<
  Record<number, "damage" | "blocked" | "parried">
> = { 3: "damage", 5: "blocked", 6: "parried" };
export const CRITICAL = 0x2000;
export const DIRECT = 0x4000;
// A damage value with this bit has no figure (hallowed).
export const NO_FIGURE = 0x100;

// LogGuide "Ability Damage": left-pad to 8 digits; the first 4 are the amount, or with the 0x4000 mask the bytes ABCD
// give D A B.
export const amountOf = (value: number): number =>
  value & 0x4000 ? ((value & 0xff) << 16) | (value >>> 16) : value >>> 16;

function effectOf(flags: string, value: string): Effect | undefined {
  const f = Number.parseInt(flags, 16);
  const v = Number.parseInt(value, 16);
  if (f === 0 && v === 0) return undefined;
  const type = f & 0xff;
  const critical = (f & CRITICAL) !== 0;
  if (type === HEAL)
    return { kind: "heal", flags, value, amount: amountOf(v), critical };
  const outcome = OUTCOMES[type];
  if (outcome === undefined) return { kind: "other", flags, value };
  const damage = v & NO_FIGURE ? undefined : amountOf(v);
  return {
    kind: "damage",
    outcome,
    flags,
    value,
    damage,
    critical,
    directHit: (f & DIRECT) !== 0,
    bonusPercent:
      outcome === "damage" && damage !== undefined ? f >>> 24 : undefined,
  };
}

// What a column gives for a field that does not fit the layout: the whole line then stays raw, with invalid-fields.
const MISFIT = Symbol("misfit");
type Column<T> = (
  fields: readonly string[],
  record: ActRecord,
) => T | typeof MISFIT;

// A field as the column's value when it matches, else a misfit.
const matching =
  <T>(pattern: RegExp, read: (text: string) => T) =>
  (index: number): Column<T> =>
  (fields) => {
    const text = fields.at(index) ?? "";
    return pattern.test(text) ? read(text) : MISFIT;
  };
// A field that reads as undefined when it does not match.
const optional =
  <T>(pattern: RegExp, read: (text: string) => T) =>
  (index: number): Column<T | undefined> =>
  (fields) => {
    const text = fields[index] ?? "";
    return pattern.test(text) ? read(text) : undefined;
  };
const asHex = (text: string) => Number.parseInt(text, 16);
const HEX = /^[0-9A-Fa-f]{1,8}$/;
const HEX8 = /^[0-9A-Fa-f]{8}$/;

const text =
  (index: number): Column<string> =>
  (fields) =>
    fields.at(index) ?? "";
const id = matching(HEX, String);
const hex = matching(HEX, asHex);
const flag = matching(/^[01]$/, (t) => t === "1");
const count = matching(/^(?:0|[1-9][0-9]{0,8})$/, Number);
const decimal = optional(/^\d{1,15}$/, Number);
// Seconds as written; NaN occurs.
export const secondsOf = (t: string) =>
  /^\d+(?:\.\d+)?$/.test(t) ? Number(t) : undefined;
// An owner id: undefined when the field is empty or all zeros.
const owner = matching(/^(?:[0-9A-Fa-f]{1,8})?$/, (t) =>
  /^0*$/.test(t) ? undefined : t,
);
const checksum = text(-1);

const typed = <T extends string, C extends Record<string, Column<unknown>>>(
  type: T,
  // The field count, or the least and the most.
  size: number | readonly [number, number],
  columns: C,
) => ({
  type,
  size: typeof size === "number" ? ([size, size] as const) : size,
  columns: Object.entries(columns) as [string, Column<unknown>][],
  shape: columns,
});

// 03 AddCombatant; 04 RemoveCombatant has the same layout.
const COMBATANT = {
  id: id(0),
  name: text(1),
  // Job byte as a number; 0 for anything that is not a player job (NPCs, pets).
  jobId: matching(/^[0-9A-Fa-f]{1,2}$/, asHex)(2),
  // The synced level inside level-synced duties.
  level: optional(/^[0-9A-Fa-f]{1,2}$/, asHex)(3),
  ownerId: owner(4),
  // A player's home world; undefined when it is 0.
  worldId: optional(/^[0-9A-Fa-f]{1,4}$/, (t) => asHex(t) || undefined)(5),
  // BNpcNameID: the game's name table row of an NPC's name, 0 when its name comes from elsewhere (a chocobo companion
  // has the name its owner gave it).
  npcNameId: decimal(7),
  checksum,
};
// 21 and 22 (one of several targets); 8 flag/value pairs from field 6.
const ACTION = {
  aoe: (_: readonly string[], record: ActRecord) => record.kind === "22",
  sourceId: id(0),
  sourceName: text(1),
  actionId: hex(2),
  actionName: text(3),
  targetId: id(4),
  targetName: text(5),
  // Target HP as logged on the line (before this effect applies).
  targetHp: decimal(22),
  targetMaxHp: decimal(23),
  // Caster MP as logged on the line.
  sourceMp: decimal(34),
  sequence: text(42),
  targetIndex: count(43),
  // 0/0 is what targetless E0000000 lines carry in the 3.0.3.7 logs; the guide shows count 1.
  targetCount: ((f, r) => {
    const n = count(44)(f, r);
    return n !== MISFIT && (Number(f[43]) < n || (n === 0 && f[43] === "0"))
      ? n
      : MISFIT;
  }) as Column<number>,
  ownerId: owner(45),
  effects: ((fields) => {
    const pairs = fields.slice(6, 22);
    if (!pairs.every((v) => HEX.test(v))) return MISFIT;
    return pairs.flatMap((v, i) =>
      i % 2 ? [] : (effectOf(v, pairs[i + 1] as string) ?? []),
    );
  }) as Column<readonly Effect[]>,
  checksum,
};
// 26 NetworkBuff and 30 NetworkBuffRemove; max HP fields are not read.
const STATUS = {
  effectId: hex(0),
  effectName: text(1),
  // The LogGuide labels this field "?" on 30 lines.
  duration: ((f) => secondsOf(f[2] ?? "")) as Column<number | undefined>,
  sourceId: id(3),
  sourceName: text(4),
  targetId: id(5),
  targetName: text(6),
  // The LogGuide warns it is not always a real stack count.
  count: hex(7),
  checksum,
};
const MEMORY_OPS = { Add: "add", Change: "change", Remove: "remove" } as const;
// A property of a 261 line's key/value pairs; the last one wins.
const property =
  (key: string, pattern: RegExp, read: (t: string) => number) =>
  (fields: readonly string[]) => {
    let found: number | undefined;
    for (let i = 2; i < fields.length - 1; i += 2) {
      if (fields[i] !== key) continue;
      const value = fields[i + 1] as string;
      if (!pattern.test(value) || read(value) > 0xffffffff) return MISFIT;
      found = read(value);
    }
    return found;
  };

// The lines read as typed events, by kind: the LogGuide's layouts minus type and timestamp.
const LAYOUTS = {
  "01": typed("change-zone", 3, {
    zoneId: hex(0),
    zoneName: text(1),
    checksum,
  }),
  "03": typed("add-combatant", 20, COMBATANT),
  "04": typed("remove-combatant", 20, COMBATANT),
  // PartyList: the players in the party, sent when the makeup changes. Alliance lines list more ids than partyCount.
  "11": typed("party-list", [2, 26], {
    partyCount: matching(/^\d{1,2}$/, Number)(0),
    ids: ((fields) => {
      const ids = fields.slice(1, -1);
      return ids.every((v) => HEX.test(v)) ? ids : MISFIT;
    }) as Column<readonly string[]>,
    checksum,
  }),
  // NetworkStartsCasting: a cast bar begins; field 6 is its length in seconds.
  "20": typed("cast-start", 12, {
    sourceId: id(0),
    sourceName: text(1),
    actionId: hex(2),
    actionName: text(3),
    targetId: id(4),
    targetName: text(5),
    castMs: optional(/^\d{1,9}(\.\d{1,6})?$/, (t) =>
      Math.round(Number(t) * 1000),
    )(6),
    checksum,
  }),
  "21": typed("action-effect", 53, ACTION),
  "22": typed("action-effect", 53, ACTION),
  // NetworkCancelAbility: a cast bar stopped before it finished; reason is the logged text (for example Cancelled).
  "23": typed("cancel", 6, {
    sourceId: id(0),
    sourceName: text(1),
    actionId: hex(2),
    actionName: text(3),
    reason: text(4),
    checksum,
  }),
  // DoT/HoT tick on the target. MP, positions and the source's HP are not read.
  "24": typed("periodic", 29, {
    targetId: id(0),
    targetName: text(1),
    which: matching(/^(?:DoT|HoT)$/, (t) => t as "DoT" | "HoT")(2),
    effectId: hex(3),
    amount: hex(4),
    targetHp: decimal(5),
    targetMaxHp: decimal(6),
    sourceId: id(15),
    sourceName: text(16),
    checksum,
  }),
  // NetworkDeath: who died, and the source the log names for it (E0000000 when none).
  "25": typed("death", 5, {
    targetId: id(0),
    targetName: text(1),
    sourceId: id(2),
    sourceName: text(3),
    checksum,
  }),
  "26": typed("status-add", 11, STATUS),
  "30": typed("status-remove", 11, STATUS),
  // Network6D (actor control) as the LogGuide calls it; the parsed log names it Director. Commands: outcomes.ts.
  "33": typed("director", 7, {
    instance: matching(HEX8, String)(0),
    command: matching(HEX8, asHex)(1),
    data: ((fields) => fields.slice(2, 6)) as Column<readonly string[]>,
    checksum,
  }),
  // NetworkNameToggle: shows or hides a nameplate; the LogGuide uses it as a sign of targetability.
  "34": typed("targetable", 6, {
    sourceId: id(0),
    sourceName: text(1),
    targetId: id(2),
    targetName: text(3),
    targetable: matching(/^0[01]$/, (t) => t === "01")(4),
    checksum,
  }),
  "260": typed("in-combat", 5, {
    inActCombat: flag(0),
    inGameCombat: flag(1),
    actChanged: flag(2),
    gameChanged: flag(3),
    checksum,
  }),
  // CombatantMemory (OverlayPlugin): op, id, key/value pairs, checksum; two of the properties are read.
  "261": typed("combatant-memory", [3, Number.POSITIVE_INFINITY], {
    op: ((f) =>
      f.length % 2
        ? (MEMORY_OPS[f[0] as keyof typeof MEMORY_OPS] ?? MISFIT)
        : MISFIT) as Column<"add" | "change" | "remove">,
    id: id(1),
    // A 32-bit field in decimal: up to ten digits (1073743872 is logged).
    modelStatus: property("ModelStatus", /^(?:0|[1-9][0-9]{0,9})$/, Number),
    bNpcNameId: property("BNpcNameID", HEX, asHex),
    checksum,
  }),
};
type Layouts = typeof LAYOUTS;
type Kind = keyof Layouts;
// The event a kind's layout gives.
type EventOf<K extends Kind> = Source &
  Readonly<{
    [N in keyof Layouts[K]["shape"]]: Exclude<
      ReturnType<Extract<Layouts[K]["shape"][N], Column<unknown>>>,
      typeof MISFIT
    >;
  }> &
  Readonly<{ type: Layouts[K]["type"] }>;

export type ChangeZone = EventOf<"01">;
export type AddCombatant = EventOf<"03" | "04">;
export type PartyList = EventOf<"11">;
export type CastStart = EventOf<"20">;
export type ActionEffect = EventOf<"21">;
export type Cancel = EventOf<"23">;
export type Periodic = EventOf<"24">;
export type Death = EventOf<"25">;
export type StatusChange = EventOf<"26" | "30">;
export type Director = EventOf<"33">;
export type Targetable = EventOf<"34">;
export type InCombat = EventOf<"260">;
export type CombatantMemory = EventOf<"261">;
export type RawEvent = Readonly<{ type: "raw"; record: ActRecord }>;

export type ActEvent =
  | ChangeZone
  | InCombat
  | ActionEffect
  | AddCombatant
  | StatusChange
  | PartyList
  | Death
  | Periodic
  | Director
  | CastStart
  | Targetable
  | Cancel
  | CombatantMemory
  | RawEvent;

export type ActEventItem =
  | Readonly<{ type: "event"; event: ActEvent }>
  | Readonly<{ type: "diagnostic"; diagnostic: Diagnostic }>;

function interpret(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  const { type, size, columns } = LAYOUTS[record.kind as Kind];
  if (fields.length < size[0] || fields.length > size[1]) return undefined;
  const event: Record<string, unknown> = {
    type,
    lineNumber,
    byteOffset,
    timestamp,
  };
  for (const [name, read] of columns) {
    const value = read(fields, record);
    if (value === MISFIT) return undefined;
    event[name] = value;
  }
  return event as unknown as ActEvent;
}

// Typed form of one envelope item: the event, plus invalid-fields when a typed kind does not fit its layout.
export function typeItem(item: ActItem, out: ActEventItem[]) {
  if (item.type === "diagnostic") {
    out.push(item);
    return;
  }
  const { record } = item;
  const known = Object.hasOwn(LAYOUTS, record.kind);
  const event = known ? interpret(record) : undefined;
  out.push({ type: "event", event: event ?? { type: "raw", record } });
  if (!known || event) return;
  const { lineNumber, byteOffset } = record;
  out.push({
    type: "diagnostic",
    diagnostic: { lineNumber, byteOffset, code: "invalid-fields" },
  });
}

// kinds is passed to decodeActStream: other kinds' lines produce nothing.
export function* decodeActEvents(
  chunks: Iterable<Uint8Array>,
  kinds?: ReadonlySet<string>,
): Generator<ActEventItem, void, undefined> {
  const out: ActEventItem[] = [];
  for (const item of decodeActStream(chunks, kinds)) {
    typeItem(item, out);
    yield* deepFreeze(out.splice(0));
  }
}
