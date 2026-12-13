import { type ActRecord, type Diagnostic, decodeActStream } from "./envelope";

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

export type RawEvent = Readonly<{ type: "raw"; record: ActRecord }>;

export type ActEvent = ChangeZone | InCombat | RawEvent;

export type ActEventItem =
  | Readonly<{ type: "event"; event: ActEvent }>
  | Readonly<{ type: "diagnostic"; diagnostic: Diagnostic }>;

const flags: Readonly<Record<string, boolean>> = { "0": false, "1": true };

function interpret(record: ActRecord): ActEvent | undefined {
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

export function* decodeActEvents(
  chunks: Iterable<Uint8Array>,
): Generator<ActEventItem, void, undefined> {
  for (const item of decodeActStream(chunks)) {
    if (item.type === "diagnostic") {
      yield item;
      continue;
    }
    const { record } = item;
    const typed =
      record.kind === "01" || record.kind === "260"
        ? interpret(record)
        : undefined;
    yield Object.freeze({
      type: "event",
      event: typed ?? Object.freeze({ type: "raw", record }),
    });
    if (
      (record.kind === "01" || record.kind === "260") &&
      typed === undefined
    ) {
      yield Object.freeze({
        type: "diagnostic",
        diagnostic: Object.freeze({
          lineNumber: record.lineNumber,
          byteOffset: record.byteOffset,
          code: "invalid-fields",
        }),
      });
    }
  }
}
