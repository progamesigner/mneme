import { iso } from "zod";
import type { ActItem, Diagnostic } from "./envelope";

const timestampSchema = iso.datetime({ offset: true });
const knownKinds = new Set([
  "00",
  "01",
  "03",
  "04",
  "11",
  "20",
  "21",
  "22",
  "23",
  "24",
  "25",
  "26",
  "30",
  "33",
  "34",
  "260",
  "261",
]);

// Time part of zod's iso.datetime({ offset: true }); the date part is the first 10 characters.
const timeAfterDate =
  /(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/y;

// Parses single lines into out; decodeActStream and summarizeLog share it so both keep one date cache.
// Set lineNumber and byteOffset to the line's position before each call.
export function lineParser(
  kinds: ReadonlySet<string> | undefined,
  out: ActItem[],
) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let validDate = "";
  const self = {
    lineNumber: 1,
    byteOffset: 0,
    // Parses text[from, to) (CR already excluded) as the line at lineNumber/byteOffset.
    parse(text: string, from: number, to: number) {
      const { lineNumber } = self;
      const start =
        lineNumber === 1 && text.charCodeAt(from) === 0xfeff ? from + 1 : from;
      let p1 = text.indexOf("|", start);
      if (p1 >= to) p1 = -1;
      const kind = text.slice(start, p1 < 0 ? to : p1);
      if (kinds !== undefined && !kinds.has(kind)) return;
      let p2 = p1 < 0 ? -1 : text.indexOf("|", p1 + 1);
      if (p2 >= to) p2 = -1;
      if (p2 < 0 || !kind || !(knownKinds.has(kind) || /^\d{2,}$/.test(kind))) {
        out.push(diagnostic("invalid-record"));
        return;
      }
      const timestamp = text.slice(p1 + 1, p2);
      if (!validTimestamp(timestamp)) {
        out.push(diagnostic("invalid-timestamp"));
        return;
      }
      out.push(
        Object.freeze({
          type: "record",
          record: Object.freeze({
            lineNumber,
            byteOffset: self.byteOffset,
            kind,
            timestamp,
            fields: Object.freeze(text.slice(p2 + 1, to).split("|")),
          }),
        }),
      );
      if (!knownKinds.has(kind)) out.push(diagnostic("unknown-record-type"));
    },
    // Decodes one line's bytes (without LF) and parses it; a final CR is dropped when terminated.
    parseBytes(bytes: Uint8Array, terminated: boolean) {
      const end =
        terminated && bytes[bytes.length - 1] === 13
          ? bytes.length - 1
          : bytes.length;
      let text: string | undefined;
      try {
        text = decoder.decode(bytes.subarray(0, end));
      } catch {
        out.push(diagnostic("invalid-utf8"));
      }
      if (text !== undefined) self.parse(text, 0, text.length);
    },
    // Decodes a block of whole lines; undefined when it is not valid UTF-8.
    decodeBlock(bytes: Uint8Array): string | undefined {
      try {
        return decoder.decode(bytes);
      } catch {
        return undefined;
      }
    },
  };
  const diagnostic = (code: Diagnostic["code"]): ActItem =>
    Object.freeze({
      type: "diagnostic",
      diagnostic: Object.freeze({
        lineNumber: self.lineNumber,
        byteOffset: self.byteOffset,
        code,
      }),
    });
  const validTimestamp = (timestamp: string): boolean => {
    if (validDate !== "" && timestamp.startsWith(validDate)) {
      timeAfterDate.lastIndex = 11;
      return timeAfterDate.test(timestamp);
    }
    if (!timestampSchema.safeParse(timestamp).success) return false;
    validDate = timestamp.slice(0, 11);
    return true;
  };
  return self;
}

// Whether bytes[from, to) (to is the LF or the end) starts with one of kinds and "|", CR or the end.
// Line 1 may start with a BOM.
export function kindTest(kinds: ReadonlySet<string>) {
  const kindBytes = [...kinds].map((kind) => new TextEncoder().encode(kind));
  const firsts = new Set(kindBytes.map((kind) => kind[0]));
  return (bytes: Uint8Array, from: number, to: number, lineNumber: number) => {
    if (lineNumber > 1 && !firsts.has(bytes[from])) return false;
    let start = from;
    if (
      lineNumber === 1 &&
      bytes[start] === 0xef &&
      bytes[start + 1] === 0xbb &&
      bytes[start + 2] === 0xbf
    )
      start += 3;
    candidates: for (const kind of kindBytes) {
      const end = start + kind.length;
      if (end > to) continue;
      for (let j = 0; j < kind.length; j++)
        if (bytes[start + j] !== kind[j]) continue candidates;
      if (end === to || bytes[end] === 124 || bytes[end] === 13) return true;
    }
    return false;
  };
}

export type LineVisitor = (
  bytes: Uint8Array,
  from: number,
  // The LF position, or the end of bytes for a last line without LF.
  to: number,
  terminated: boolean,
  lineNumber: number,
  byteOffset: number,
) => void;

// Calls visit for each line whose kind is in kinds; every line still counts for numbers and offsets.
// Yields after each chunk so the caller can flush. bytes may be the caller's reused buffer.
export function* eachLine(
  chunks: Iterable<Uint8Array>,
  kinds: ReadonlySet<string>,
  visit: LineVisitor,
): Generator<void, void, undefined> {
  const test = kindTest(kinds);
  let carry: Uint8Array[] = [];
  let carryLength = 0;
  let lineNumber = 1;
  let byteOffset = 0;
  const joinCarry = (tail: Uint8Array) => {
    const bytes = new Uint8Array(carryLength + tail.length);
    let position = 0;
    for (const part of carry) {
      bytes.set(part, position);
      position += part.length;
    }
    bytes.set(tail, position);
    carry = [];
    carryLength = 0;
    return bytes;
  };
  for (const chunk of chunks) {
    let start = 0;
    let lf = chunk.indexOf(10);
    if (lf >= 0 && carryLength > 0) {
      const bytes = joinCarry(chunk.subarray(0, lf));
      if (test(bytes, 0, bytes.length, lineNumber))
        visit(bytes, 0, bytes.length, true, lineNumber, byteOffset);
      byteOffset += bytes.length + 1;
      lineNumber++;
      start = lf + 1;
      lf = chunk.indexOf(10, start);
    }
    while (lf >= 0) {
      if (test(chunk, start, lf, lineNumber))
        visit(chunk, start, lf, true, lineNumber, byteOffset);
      byteOffset += lf - start + 1;
      lineNumber++;
      start = lf + 1;
      lf = chunk.indexOf(10, start);
    }
    yield;
    if (start < chunk.length) {
      carry.push(chunk.slice(start));
      carryLength += chunk.length - start;
    }
  }
  if (carryLength > 0) {
    const bytes = joinCarry(new Uint8Array(0));
    if (test(bytes, 0, bytes.length, lineNumber))
      visit(bytes, 0, bytes.length, false, lineNumber, byteOffset);
    yield;
  }
}

// End of the multi-byte UTF-8 sequence at bytes[i] within to, or -1 when a fatal TextDecoder rejects
// it: overlong forms, surrogates, values past U+10FFFF and cut sequences.
export function utf8Sequence(bytes: Uint8Array, i: number, to: number): number {
  const c = bytes[i] as number;
  let n: number;
  let lo = 0x80;
  let hi = 0xbf;
  if (c >= 0xc2 && c <= 0xdf) n = 1;
  else if (c >= 0xe0 && c <= 0xef) {
    n = 2;
    if (c === 0xe0) lo = 0xa0;
    else if (c === 0xed) hi = 0x9f;
  } else if (c >= 0xf0 && c <= 0xf4) {
    n = 3;
    if (c === 0xf0) lo = 0x90;
    else if (c === 0xf4) hi = 0x8f;
  } else return -1;
  if (i + n >= to) return -1;
  const c1 = bytes[i + 1] as number;
  if (c1 < lo || c1 > hi) return -1;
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
  while (i < to) {
    if ((bytes[i] as number) < 0x80) i++;
    else {
      i = utf8Sequence(bytes, i, to);
      if (i < 0) return false;
    }
  }
  return true;
}
