import {
  type ActItem,
  type ActRecord,
  type Diagnostic,
  decodeActStream,
} from "./envelope";

type Source = Readonly<{
  lineNumber: number;
  byteOffset: number;
  timestamp: string;
}>;

export type ChangeZone = Source &
  Readonly<{
    type: "change-zone";
    zoneId: number;
    zoneName: string;
    checksum: string;
  }>;

export type InCombat = Source &
  Readonly<{
    type: "in-combat";
    inActCombat: boolean;
    inGameCombat: boolean;
    actChanged: boolean;
    gameChanged: boolean;
    checksum: string;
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

export type ActionEffect = Source &
  Readonly<{
    type: "action-effect";
    aoe: boolean;
    sourceId: string;
    sourceName: string;
    actionId: number;
    actionName: string;
    targetId: string;
    targetName: string;
    // Target HP as logged on the line (before this effect applies); undefined when not a plain decimal.
    targetHp: number | undefined;
    targetMaxHp: number | undefined;
    // Caster MP as logged on the line (field 34); undefined when not a plain decimal.
    sourceMp: number | undefined;
    sequence: string;
    targetIndex: number;
    targetCount: number;
    // Caster owner id (field 45); undefined when the field is empty or all zeros.
    ownerId: string | undefined;
    effects: readonly Effect[];
    checksum: string;
  }>;

export type AddCombatant = Source &
  Readonly<{
    // 04 RemoveCombatant has the same layout.
    type: "add-combatant" | "remove-combatant";
    id: string;
    name: string;
    // Job byte as a number; 0 for anything that is not a player job (NPCs, pets).
    jobId: number;
    // Level from the line (the synced level inside level-synced duties); undefined unless one or two hex digits.
    level: number | undefined;
    // Owner id; undefined when the field is empty or all zeros.
    ownerId: string | undefined;
    // BNpcNameID: the game's name table row of an NPC's name, 0 when its name comes from elsewhere (a chocobo
    // companion has the name its owner gave it); undefined unless a plain decimal.
    npcNameId: number | undefined;
    // A player's home world id; undefined when it is 0 or not a hex number.
    worldId: number | undefined;
    checksum: string;
  }>;

// 26 NetworkBuff (status-add) and 30 NetworkBuffRemove (status-remove); max HP fields are not read.
export type StatusChange = Source &
  Readonly<{
    type: "status-add" | "status-remove";
    effectId: number;
    effectName: string;
    // Seconds as written; undefined when the field is not a plain decimal (NaN occurs). The LogGuide
    // labels this field "?" on 30 lines.
    duration: number | undefined;
    sourceId: string;
    sourceName: string;
    targetId: string;
    targetName: string;
    // The "count" field; the LogGuide warns it is not always a real stack count.
    count: number;
    checksum: string;
  }>;

// 11 PartyList: the players in the party (alliances list all members); sent when the makeup changes.
export type PartyList = Source &
  Readonly<{
    type: "party-list";
    // The partyCount field; alliance lines list more ids than this.
    partyCount: number;
    ids: readonly string[];
    checksum: string;
  }>;

// 25 NetworkDeath: who died, and the source the log names for it (E0000000 when none).
export type Death = Source &
  Readonly<{
    type: "death";
    targetId: string;
    targetName: string;
    sourceId: string;
    sourceName: string;
    checksum: string;
  }>;

// 24 DoT/HoT tick on the target; amount is hex on the line. HP is the target's as logged.
export type Periodic = Source &
  Readonly<{
    type: "periodic";
    which: "DoT" | "HoT";
    targetId: string;
    targetName: string;
    effectId: number;
    amount: number;
    targetHp: number | undefined;
    targetMaxHp: number | undefined;
    sourceId: string;
    sourceName: string;
    checksum: string;
  }>;

// 33 Network6D (actor control) as the LogGuide calls it; the parsed log names it Director. Command meanings: outcomes.ts.
export type Director = Source &
  Readonly<{
    type: "director";
    instance: string;
    command: number;
    data: readonly string[];
    checksum: string;
  }>;

// 20 NetworkStartsCasting: a cast bar begins. castMs is the logged seconds in ms; undefined when not a plain decimal.
export type CastStart = Source &
  Readonly<{
    type: "cast-start";
    sourceId: string;
    sourceName: string;
    actionId: number;
    actionName: string;
    targetId: string;
    targetName: string;
    castMs: number | undefined;
    checksum: string;
  }>;

// 34 NetworkNameToggle: shows (01) or hides (00) a nameplate; LogGuide uses it as a sign of targetability.
export type Targetable = Source &
  Readonly<{
    type: "targetable";
    sourceId: string;
    sourceName: string;
    targetId: string;
    targetName: string;
    targetable: boolean;
    checksum: string;
  }>;

// 23 NetworkCancelAbility: a cast bar stopped before it finished; reason is the logged text (for example Cancelled).
export type Cancel = Source &
  Readonly<{
    type: "cancel";
    sourceId: string;
    sourceName: string;
    actionId: number;
    actionName: string;
    reason: string;
    checksum: string;
  }>;

// 261 CombatantMemory (OverlayPlugin): a combatant's changed properties. Only ModelStatus (decimal) and
// BNpcNameID (hex) are read; undefined when the line does not carry them.
export type CombatantMemory = Source &
  Readonly<{
    type: "combatant-memory";
    op: "add" | "change" | "remove";
    id: string;
    modelStatus: number | undefined;
    bNpcNameId: number | undefined;
    checksum: string;
  }>;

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

const typedKinds = new Set([
  "01",
  "03",
  "04",
  "23",
  "261",
  "11",
  "20",
  "21",
  "22",
  "24",
  "25",
  "26",
  "30",
  "33",
  "34",
  "260",
]);
const flags: Readonly<Record<string, boolean>> = { "0": false, "1": true };

const hex = /^[0-9A-Fa-f]{1,8}$/;
const count = /^(?:0|[1-9][0-9]{0,8})$/;
const outcomes: Readonly<Record<number, "damage" | "blocked" | "parried">> = {
  3: "damage",
  5: "blocked",
  6: "parried",
};

// LogGuide "Ability Damage": left-pad to 8 digits; the first 4 are the damage, or with the
// 0x4000 mask the bytes ABCD give D A B.
function damageOf(value: number): number | undefined {
  if (value & 0x100) return undefined;
  return amountOf(value);
}

export function amountOf(value: number): number {
  if (value & 0x4000) {
    return (
      ((value & 0xff) << 16) |
      (((value >>> 24) & 0xff) << 8) |
      ((value >>> 16) & 0xff)
    );
  }
  return value >>> 16;
}

function effectOf(flags: string, value: string): Effect | undefined {
  const f = Number.parseInt(flags, 16);
  const v = Number.parseInt(value, 16);
  if (f === 0 && v === 0) return undefined;
  if ((f & 0xff) === 4) {
    return Object.freeze({
      kind: "heal",
      flags,
      value,
      amount: amountOf(v),
      critical: (f & 0x2000) !== 0,
    });
  }
  const outcome = outcomes[f & 0xff];
  if (outcome === undefined)
    return Object.freeze({ kind: "other", flags, value });
  return Object.freeze({
    kind: "damage",
    outcome,
    flags,
    value,
    damage: damageOf(v),
    critical: (f & 0x2000) !== 0,
    directHit: (f & 0x4000) !== 0,
    bonusPercent: (f & 0xff) === 3 && !(v & 0x100) ? f >>> 24 : undefined,
  });
}

// Field layout: LogGuide line 21 minus type and timestamp (53 fields, 8 flag/value pairs).
function interpretAction(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 53) return undefined;
  const at = (i: number) => fields[i] as string;
  const ids = [at(0), at(2), at(4)];
  if (!ids.every((v) => hex.test(v))) return undefined;
  const pairs = fields.slice(6, 22);
  if (!pairs.every((v) => hex.test(v))) return undefined;
  if (!count.test(at(43)) || !count.test(at(44))) return undefined;
  const targetIndex = Number(at(43));
  const targetCount = Number(at(44));
  // 0/0 is what targetless E0000000 lines carry in the 3.0.3.7 logs; the guide shows count 1.
  if (targetIndex >= targetCount && (targetIndex !== 0 || targetCount !== 0)) {
    return undefined;
  }
  const owner = at(45);
  if (owner !== "" && !hex.test(owner)) return undefined;
  const effects: Effect[] = [];
  for (let i = 0; i < 16; i += 2) {
    const effect = effectOf(pairs[i] as string, pairs[i + 1] as string);
    if (effect) effects.push(effect);
  }
  return Object.freeze({
    type: "action-effect",
    aoe: record.kind === "22",
    lineNumber,
    byteOffset,
    timestamp,
    sourceId: at(0),
    sourceName: at(1),
    actionId: Number.parseInt(at(2), 16),
    actionName: at(3),
    targetId: at(4),
    targetName: at(5),
    targetHp: decimalOf(at(22)),
    targetMaxHp: decimalOf(at(23)),
    sourceMp: decimalOf(at(34)),
    sequence: at(42),
    targetIndex,
    targetCount,
    ownerId: /^0*$/.test(owner) ? undefined : owner,
    effects: Object.freeze(effects),
    checksum: at(52),
  });
}

const decimalOf = (text: string) =>
  /^\d{1,15}$/.test(text) ? Number(text) : undefined;

// Field layout: LogGuide line 24 minus type and timestamp (29 fields with the checksum); MP, positions and the
// source's HP are not read.
function interpretPeriodic(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 29) return undefined;
  const at = (i: number) => fields[i] as string;
  const which = at(2);
  if (which !== "DoT" && which !== "HoT") return undefined;
  if (![at(0), at(3), at(4), at(15)].every((v) => hex.test(v))) {
    return undefined;
  }
  return Object.freeze({
    type: "periodic",
    lineNumber,
    byteOffset,
    timestamp,
    which,
    targetId: at(0),
    targetName: at(1),
    effectId: Number.parseInt(at(3), 16),
    amount: Number.parseInt(at(4), 16),
    targetHp: decimalOf(at(5)),
    targetMaxHp: decimalOf(at(6)),
    sourceId: at(15),
    sourceName: at(16),
    checksum: at(28),
  });
}

// Field layout: LogGuide line 03 minus type and timestamp (20 fields); id, name, job, level, owner, home world
// and BNpcNameID are read.
function interpretCombatant(
  record: ActRecord,
  type: "add-combatant" | "remove-combatant",
): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 20) return undefined;
  const [id, name, job, level, owner, world] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!hex.test(id) || !/^[0-9A-Fa-f]{1,2}$/.test(job)) return undefined;
  if (owner !== "" && !hex.test(owner)) return undefined;
  return Object.freeze({
    type,
    lineNumber,
    byteOffset,
    timestamp,
    id,
    name,
    jobId: Number.parseInt(job, 16),
    level: /^[0-9A-Fa-f]{1,2}$/.test(level)
      ? Number.parseInt(level, 16)
      : undefined,
    ownerId: /^0*$/.test(owner) ? undefined : owner,
    npcNameId: decimalOf(fields[7] as string),
    worldId: /^[0-9A-Fa-f]{1,4}$/.test(world)
      ? Number.parseInt(world, 16) || undefined
      : undefined,
    checksum: fields[19] as string,
  });
}

// Field layout: LogGuide lines 26 and 30 minus type and timestamp (11 fields with the checksum).
function interpretStatus(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 11) return undefined;
  const [
    effectId,
    effectName,
    duration,
    sourceId,
    sourceName,
    targetId,
    targetName,
    count,
  ] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (![effectId, sourceId, targetId, count].every((v) => hex.test(v))) {
    return undefined;
  }
  return Object.freeze({
    type: record.kind === "26" ? "status-add" : "status-remove",
    lineNumber,
    byteOffset,
    timestamp,
    effectId: Number.parseInt(effectId, 16),
    effectName,
    duration: /^\d+(?:\.\d+)?$/.test(duration) ? Number(duration) : undefined,
    sourceId,
    sourceName,
    targetId,
    targetName,
    count: Number.parseInt(count, 16),
    checksum: fields[10] as string,
  });
}

// Field layout: LogGuide line 11 minus type and timestamp: partyCount, up to 24 ids, then the checksum.
function interpretParty(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length < 2 || fields.length > 26) return undefined;
  const [count] = fields as [string];
  const ids = fields.slice(1, -1);
  if (!/^\d{1,2}$/.test(count) || !ids.every((v) => hex.test(v))) {
    return undefined;
  }
  return Object.freeze({
    type: "party-list",
    lineNumber,
    byteOffset,
    timestamp,
    partyCount: Number(count),
    ids: Object.freeze(ids),
    checksum: fields[fields.length - 1] as string,
  });
}

// Field layout: LogGuide line 25 minus type and timestamp: targetId, target, sourceId, source, checksum.
function interpretDeath(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 5) return undefined;
  const [targetId, targetName, sourceId, sourceName, checksum] = fields as [
    string,
    string,
    string,
    string,
    string,
  ];
  if (!hex.test(targetId) || !hex.test(sourceId)) return undefined;
  return Object.freeze({
    type: "death",
    lineNumber,
    byteOffset,
    timestamp,
    targetId,
    targetName,
    sourceId,
    sourceName,
    checksum,
  });
}

// LogGuide line 33: instance, command, data0-3, checksum; instance and command are 8 hex digits.
function interpretDirector(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 7) return undefined;
  const [instance, command, d0, d1, d2, d3, checksum] = fields as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (!/^[0-9A-Fa-f]{8}$/.test(instance) || !/^[0-9A-Fa-f]{8}$/.test(command))
    return undefined;
  return Object.freeze({
    type: "director",
    lineNumber,
    byteOffset,
    timestamp,
    instance,
    command: Number.parseInt(command, 16),
    data: Object.freeze([d0, d1, d2, d3]),
    checksum,
  });
}

// LogGuide line 20: sourceId, source, abilityId, ability, targetId, target, castTime, x, y, z, heading, checksum.
function interpretCastStart(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 12) return undefined;
  const [
    sourceId,
    sourceName,
    actionId,
    actionName,
    targetId,
    targetName,
    cast,
  ] = fields as [string, string, string, string, string, string, string];
  if (!hex.test(sourceId) || !hex.test(actionId) || !hex.test(targetId))
    return undefined;
  return Object.freeze({
    type: "cast-start",
    lineNumber,
    byteOffset,
    timestamp,
    sourceId,
    sourceName,
    actionId: Number.parseInt(actionId, 16),
    actionName,
    targetId,
    targetName,
    castMs: /^\d{1,9}(\.\d{1,6})?$/.test(cast)
      ? Math.round(Number(cast) * 1000)
      : undefined,
    checksum: fields[11] as string,
  });
}

// LogGuide line 34: sourceId, source, targetId, target, toggle (00 or 01), checksum.
function interpretTargetable(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 6) return undefined;
  const [sourceId, sourceName, targetId, targetName, toggle, checksum] =
    fields as [string, string, string, string, string, string];
  if (!hex.test(sourceId) || !hex.test(targetId)) return undefined;
  if (toggle !== "00" && toggle !== "01") return undefined;
  return Object.freeze({
    type: "targetable",
    lineNumber,
    byteOffset,
    timestamp,
    sourceId,
    sourceName,
    targetId,
    targetName,
    targetable: toggle === "01",
    checksum,
  });
}

function interpretCancel(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  if (fields.length !== 6) return undefined;
  const [sourceId, sourceName, actionId, actionName, reason, checksum] =
    fields as [string, string, string, string, string, string];
  if (!hex.test(sourceId) || !hex.test(actionId)) return undefined;
  return Object.freeze({
    type: "cancel",
    lineNumber,
    byteOffset,
    timestamp,
    sourceId,
    sourceName,
    actionId: Number.parseInt(actionId, 16),
    actionName,
    reason,
    checksum,
  });
}

const memoryOps = { Add: "add", Change: "change", Remove: "remove" } as const;

// op, id, key/value pairs, checksum.
function interpretMemory(record: ActRecord): ActEvent | undefined {
  const { lineNumber, byteOffset, timestamp, fields } = record;
  const op = memoryOps[fields[0] as keyof typeof memoryOps];
  const id = fields[1] ?? "";
  if (op === undefined || !hex.test(id) || fields.length % 2 === 0)
    return undefined;
  let modelStatus: number | undefined;
  let bNpcNameId: number | undefined;
  for (let i = 2; i < fields.length - 1; i += 2) {
    const value = fields[i + 1] as string;
    if (fields[i] === "ModelStatus") {
      // A 32-bit field: up to ten digits (1073743872 is logged).
      if (!/^(?:0|[1-9][0-9]{0,9})$/.test(value) || Number(value) > 0xffffffff)
        return undefined;
      modelStatus = Number(value);
    } else if (fields[i] === "BNpcNameID") {
      if (!hex.test(value)) return undefined;
      bNpcNameId = Number.parseInt(value, 16);
    }
  }
  return Object.freeze({
    type: "combatant-memory",
    lineNumber,
    byteOffset,
    timestamp,
    op,
    id,
    modelStatus,
    bNpcNameId,
    checksum: fields.at(-1) as string,
  });
}

function interpret(record: ActRecord): ActEvent | undefined {
  if (record.kind === "34") return interpretTargetable(record);
  if (record.kind === "33") return interpretDirector(record);
  if (record.kind === "20") return interpretCastStart(record);
  if (record.kind === "25") return interpretDeath(record);
  if (record.kind === "24") return interpretPeriodic(record);
  if (record.kind === "11") return interpretParty(record);
  if (record.kind === "26" || record.kind === "30") {
    return interpretStatus(record);
  }
  if (record.kind === "03") return interpretCombatant(record, "add-combatant");
  if (record.kind === "04")
    return interpretCombatant(record, "remove-combatant");
  if (record.kind === "23") return interpretCancel(record);
  if (record.kind === "261") return interpretMemory(record);
  if (record.kind === "21" || record.kind === "22") {
    return interpretAction(record);
  }
  const { lineNumber, byteOffset, timestamp, fields } = record;
  const source = { lineNumber, byteOffset, timestamp };
  if (record.kind === "01") {
    const [id, zoneName, checksum] = fields;
    if (
      fields.length !== 3 ||
      id === undefined ||
      zoneName === undefined ||
      checksum === undefined ||
      !/^[0-9A-Fa-f]{1,8}$/.test(id)
    ) {
      return undefined;
    }
    return Object.freeze({
      type: "change-zone",
      ...source,
      zoneId: Number.parseInt(id, 16),
      zoneName,
      checksum,
    });
  }
  const [act, game, actChanged, gameChanged, checksum] = fields;
  if (
    fields.length !== 5 ||
    act === undefined ||
    game === undefined ||
    actChanged === undefined ||
    gameChanged === undefined ||
    checksum === undefined
  ) {
    return undefined;
  }
  const values = [act, game, actChanged, gameChanged].map((v) => flags[v]);
  if (values.some((v) => v === undefined)) return undefined;
  return Object.freeze({
    type: "in-combat",
    ...source,
    inActCombat: values[0] === true,
    inGameCombat: values[1] === true,
    actChanged: values[2] === true,
    gameChanged: values[3] === true,
    checksum,
  });
}

// Typed form of one envelope item: the event, plus invalid-fields when a typed kind does not fit its layout.
export function typeItem(item: ActItem, out: ActEventItem[]) {
  if (item.type === "diagnostic") {
    out.push(item);
    return;
  }
  const { record } = item;
  const typed = typedKinds.has(record.kind) ? interpret(record) : undefined;
  out.push(
    Object.freeze({
      type: "event",
      event: typed ?? Object.freeze({ type: "raw", record }),
    }),
  );
  if (typedKinds.has(record.kind) && typed === undefined) {
    out.push(
      Object.freeze({
        type: "diagnostic",
        diagnostic: Object.freeze({
          lineNumber: record.lineNumber,
          byteOffset: record.byteOffset,
          code: "invalid-fields",
        }),
      }),
    );
  }
}

// kinds is passed to decodeActStream: other kinds' lines produce nothing.
export function* decodeActEvents(
  chunks: Iterable<Uint8Array>,
  kinds?: ReadonlySet<string>,
): Generator<ActEventItem, void, undefined> {
  const out: ActEventItem[] = [];
  for (const item of decodeActStream(chunks, kinds)) {
    typeItem(item, out);
    yield* out;
    out.length = 0;
  }
}
