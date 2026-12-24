import { stampMs } from "./time";

const LF = 10;
const CR = 13;
export const PIPE = 124;
const BOM = [0xef, 0xbb, 0xbf];

export type ActRecord = Readonly<{
  lineNumber: number;
  byteOffset: number;
  kind: string;
  timestamp: string;
  fields: readonly string[];
}>;

export type Diagnostic = Readonly<{
  lineNumber: number;
  byteOffset: number;
  code:
    | "invalid-utf8"
    | "invalid-record"
    | "invalid-timestamp"
    | "invalid-fields"
    | "unknown-record-type";
}>;

export type ActItem =
  | Readonly<{ type: "record"; record: ActRecord }>
  | Readonly<{ type: "diagnostic"; diagnostic: Diagnostic }>;

// One line in bytes[from, to), without its LF and the CR before it. bytes may be the caller's reused buffer.
export type Line = Readonly<{
  bytes: Uint8Array;
  from: number;
  to: number;
  lineNumber: number;
  byteOffset: number;
}>;

// A kind of two or three digits as an index: "26" and "026" differ.
const kindIndex = (b: Uint8Array, from: number, length: number) => {
  let value = length * 1000;
  for (let i = 0, unit = 100; i < length; i++, unit /= 10) {
    const digit = (b[from + i] as number) - 48;
    if (!(digit >= 0 && digit <= 9)) return 0;
    value += digit * unit;
  }
  return value;
};

// Calls visit for each line whose bytes before the first "|" spell one of kinds (every line without kinds); the others
// still count for numbers and offsets. Yields after each chunk so the caller can flush. Line 1 may start with a BOM.
export function* eachLine(
  chunks: Iterable<Uint8Array>,
  kinds: ReadonlySet<string> | undefined,
  visit: (line: Line) => void,
): Generator<void, void, undefined> {
  const wanted = new Uint8Array(4000);
  for (const kind of kinds ?? [])
    wanted[kindIndex(new TextEncoder().encode(kind), 0, kind.length)] = 1;
  // One object for every line: visitors read it at once and keep nothing of it.
  const line: { -readonly [K in keyof Line]: Line[K] } = {
    bytes: new Uint8Array(0),
    from: 0,
    to: 0,
    lineNumber: 0,
    byteOffset: 0,
  };
  let nextOffset = 0;
  const read = (
    bytes: Uint8Array,
    from: number,
    to: number,
    terminated: boolean,
  ) => {
    line.lineNumber++;
    line.byteOffset = nextOffset;
    nextOffset += to - from + 1;
    let start = from;
    if (line.lineNumber === 1 && BOM.every((v, i) => bytes[from + i] === v))
      start += 3;
    const end = terminated && to > from && bytes[to - 1] === CR ? to - 1 : to;
    if (kinds) {
      const b2 = start + 2 < to ? bytes[start + 2] : PIPE;
      const length = b2 === PIPE || b2 === CR ? 2 : 3;
      if (start + length > to || !wanted[kindIndex(bytes, start, length)])
        return;
      const after = start + length < to ? bytes[start + length] : PIPE;
      if (after !== PIPE && after !== CR) return;
    }
    line.bytes = bytes;
    line.from = start;
    line.to = Math.max(start, end);
    visit(line);
  };
  let carry: Uint8Array = new Uint8Array(0);
  for (const chunk of chunks) {
    let start = 0;
    let lf = chunk.indexOf(LF);
    if (carry.length > 0) {
      const joined = new Uint8Array(
        carry.length + (lf < 0 ? chunk.length : lf),
      );
      joined.set(carry);
      joined.set(lf < 0 ? chunk : chunk.subarray(0, lf), carry.length);
      carry = joined;
      if (lf < 0) {
        yield;
        continue;
      }
      read(joined, 0, joined.length, true);
      carry = new Uint8Array(0);
      start = lf + 1;
      lf = chunk.indexOf(LF, start);
    }
    for (; lf >= 0; lf = chunk.indexOf(LF, start)) {
      read(chunk, start, lf, true);
      start = lf + 1;
    }
    yield;
    carry = chunk.slice(start);
  }
  if (carry.length > 0) {
    read(carry, 0, carry.length, false);
    yield;
  }
}

const knownKinds = new Set(
  "00 01 03 04 11 20 21 22 23 24 25 26 30 33 34 260 261".split(" "),
);
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

// One line as text: its record, or what is wrong with it.
export function decodeLine(line: Line, out: ActItem[]) {
  const { lineNumber, byteOffset } = line;
  const diagnose = (code: Diagnostic["code"]) => {
    out.push({
      type: "diagnostic",
      diagnostic: { lineNumber, byteOffset, code },
    });
  };
  let text: string;
  try {
    text = decoder.decode(line.bytes.subarray(line.from, line.to));
  } catch {
    return diagnose("invalid-utf8");
  }
  const [kind = "", timestamp, ...fields] = text.split("|");
  if (timestamp === undefined || fields.length === 0 || !/^\d{2,}$/.test(kind))
    return diagnose("invalid-record");
  const from = line.from + kind.length + 1;
  if (Number.isNaN(stampMs(line.bytes, from, from + timestamp.length)))
    return diagnose("invalid-timestamp");
  out.push({
    type: "record",
    record: { lineNumber, byteOffset, kind, timestamp, fields },
  });
  if (!knownKinds.has(kind)) diagnose("unknown-record-type");
}

// End of the multi-byte UTF-8 sequence at bytes[i] within to, or -1 when a fatal TextDecoder rejects
// it: overlong forms, surrogates, values past U+10FFFF and cut sequences.
function utf8Sequence(bytes: Uint8Array, i: number, to: number): number {
  const c = bytes[i] as number;
  const n =
    c >= 0xc2 && c <= 0xdf
      ? 1
      : c >= 0xe0 && c <= 0xef
        ? 2
        : c >= 0xf0 && c <= 0xf4
          ? 3
          : 0;
  if (n === 0 || i + n >= to) return -1;
  const second = bytes[i + 1] as number;
  const low = c === 0xe0 ? 0xa0 : c === 0xf0 ? 0x90 : 0x80;
  const high = c === 0xed ? 0x9f : c === 0xf4 ? 0x8f : 0xbf;
  if (second < low || second > high) return -1;
  for (let k = 2; k <= n; k++)
    if (((bytes[i + k] as number) & 0xc0) !== 0x80) return -1;
  return i + n + 1;
}

// Whether bytes[from, to) is UTF-8 that a fatal TextDecoder accepts.
export function validUtf8(
  bytes: Uint8Array,
  from: number,
  to: number,
): boolean {
  let i = from;
  while (i >= 0 && i < to)
    i = (bytes[i] as number) < 0x80 ? i + 1 : utf8Sequence(bytes, i, to);
  return i >= 0;
}
