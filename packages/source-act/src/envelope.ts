import { kindTest, lineParser } from "./lines";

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

export type DecodeResult = Readonly<{
  records: readonly ActRecord[];
  diagnostics: readonly Diagnostic[];
}>;

export function decodeAct(chunks: Iterable<Uint8Array>): DecodeResult {
  const records: ActRecord[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const item of decodeActStream(chunks)) {
    if (item.type === "record") records.push(item.record);
    else diagnostics.push(item.diagnostic);
  }
  return Object.freeze({
    records: Object.freeze(records),
    diagnostics: Object.freeze(diagnostics),
  });
}

// With kinds, only lines whose bytes before the first "|" (after an initial BOM) spell one of kinds are
// decoded. Other lines yield nothing, not even invalid-utf8, but still count for line numbers and offsets.
export function* decodeActStream(
  chunks: Iterable<Uint8Array>,
  kinds?: ReadonlySet<string>,
): Generator<ActItem, void, undefined> {
  let carry: Uint8Array[] = [];
  let carryLength = 0;
  const out: ActItem[] = [];
  const line = lineParser(kinds, out);
  const test = kinds === undefined ? undefined : kindTest(kinds);
  const wanted = (bytes: Uint8Array, from: number, to: number) =>
    test === undefined || test(bytes, from, to, line.lineNumber);
  const parseBytes = line.parseBytes;
  const next = (lineBytes: number) => {
    line.byteOffset += lineBytes;
    line.lineNumber++;
  };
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
    const first = chunk.indexOf(10);
    if (first >= 0 && carryLength > 0) {
      const bytes = joinCarry(chunk.subarray(0, first));
      if (wanted(bytes, 0, bytes.length)) parseBytes(bytes, true);
      next(bytes.length + 1);
      start = first + 1;
    }
    const last = chunk.lastIndexOf(10);
    if (test !== undefined) {
      while (start <= last) {
        const lf = chunk.indexOf(10, start);
        if (wanted(chunk, start, lf))
          parseBytes(chunk.subarray(start, lf), true);
        next(lf - start + 1);
        start = lf + 1;
        if (out.length > 0) {
          yield* out;
          out.length = 0;
        }
      }
    } else if (first >= 0 && last >= start) {
      // An LF byte never occurs inside a UTF-8 sequence, so the block is valid iff every line is.
      const text = line.decodeBlock(chunk.subarray(start, last));
      let position = 0;
      while (start <= last) {
        const lf = chunk.indexOf(10, start);
        if (text === undefined) parseBytes(chunk.subarray(start, lf), true);
        else {
          let end = text.indexOf("\n", position);
          if (end < 0) end = text.length;
          const cr = end > position && text.charCodeAt(end - 1) === 13;
          line.parse(text, position, cr ? end - 1 : end);
          position = end + 1;
        }
        next(lf - start + 1);
        start = lf + 1;
        if (out.length > 0) {
          yield* out;
          out.length = 0;
        }
      }
    }
    yield* out;
    out.length = 0;
    if (start < chunk.length) {
      carry.push(chunk.slice(start));
      carryLength += chunk.length - start;
    }
  }
  if (carryLength > 0) {
    const bytes = joinCarry(new Uint8Array(0));
    if (wanted(bytes, 0, bytes.length)) parseBytes(bytes, false);
  }
  yield* out;
}
