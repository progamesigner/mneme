import { iso } from "zod";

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

const timestampSchema = iso.datetime({ offset: true });
const knownKinds = new Set(["00", "01", "03", "21", "22", "260"]);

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

// Time part of zod's iso.datetime({ offset: true }); the date part is the first 10 characters.
const timeAfterDate =
  /(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/y;

// With kinds, only lines whose bytes before the first "|" (after an initial BOM) spell one of kinds are
// decoded. Other lines yield nothing, not even invalid-utf8, but still count for line numbers and offsets.
export function* decodeActStream(
  chunks: Iterable<Uint8Array>,
  kinds?: ReadonlySet<string>,
): Generator<ActItem, void, undefined> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let carry: Uint8Array[] = [];
  let carryLength = 0;
  let lineNumber = 1;
  let byteOffset = 0;
  let validDate = "";
  const out: ActItem[] = [];
  const kindBytes =
    kinds === undefined
      ? undefined
      : [...kinds].map((kind) => new TextEncoder().encode(kind));

  // Whether bytes[from, to) (to is the LF or the end) starts with a wanted kind and "|", CR or the end.
  const wanted = (bytes: Uint8Array, from: number, to: number): boolean => {
    if (kindBytes === undefined) return true;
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

  const diagnostic = (code: Diagnostic["code"]): ActItem =>
    Object.freeze({
      type: "diagnostic",
      diagnostic: Object.freeze({ lineNumber, byteOffset, code }),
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

  // Parses text[from, to) (CR already excluded) as the line at lineNumber/byteOffset into out.
  const parse = (text: string, from: number, to: number) => {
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
          byteOffset,
          kind,
          timestamp,
          fields: Object.freeze(text.slice(p2 + 1, to).split("|")),
        }),
      }),
    );
    if (!knownKinds.has(kind)) out.push(diagnostic("unknown-record-type"));
  };

  // Decodes one line's bytes (without LF) and parses it; byteLength includes the LF if any.
  const parseBytes = (bytes: Uint8Array, terminated: boolean) => {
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
    if (text !== undefined) parse(text, 0, text.length);
  };
  const next = (lineBytes: number) => {
    byteOffset += lineBytes;
    lineNumber++;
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
    if (kindBytes !== undefined) {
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
      let text: string | undefined;
      try {
        text = decoder.decode(chunk.subarray(start, last));
      } catch {}
      let position = 0;
      while (start <= last) {
        const lf = chunk.indexOf(10, start);
        if (text === undefined) parseBytes(chunk.subarray(start, lf), true);
        else {
          let end = text.indexOf("\n", position);
          if (end < 0) end = text.length;
          const cr = end > position && text.charCodeAt(end - 1) === 13;
          parse(text, position, cr ? end - 1 : end);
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
