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

export function* decodeActStream(
  chunks: Iterable<Uint8Array>,
): Generator<ActItem, void, undefined> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let parts: Uint8Array[] = [];
  let length = 0;
  let lineNumber = 1;
  let byteOffset = 0;

  function diagnostic(code: Diagnostic["code"]): ActItem {
    return Object.freeze({
      type: "diagnostic",
      diagnostic: Object.freeze({ lineNumber, byteOffset, code }),
    });
  }

  function* readLine(terminated: boolean): Generator<ActItem, void, undefined> {
    const bytes = new Uint8Array(length);
    let position = 0;
    for (const part of parts) {
      bytes.set(part, position);
      position += part.length;
    }
    const end = terminated && bytes[length - 1] === 13 ? length - 1 : length;
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(0, end));
    } catch {
      yield diagnostic("invalid-utf8");
      return;
    }
    if (lineNumber === 1 && text.startsWith("\uFEFF")) text = text.slice(1);
    const [kind, timestamp, ...fields] = text.split("|");
    if (
      !kind ||
      !/^\d{2,}$/.test(kind) ||
      timestamp === undefined ||
      fields.length === 0
    ) {
      yield diagnostic("invalid-record");
      return;
    }
    if (!timestampSchema.safeParse(timestamp).success) {
      yield diagnostic("invalid-timestamp");
      return;
    }
    yield Object.freeze({
      type: "record",
      record: Object.freeze({
        lineNumber,
        byteOffset,
        kind,
        timestamp,
        fields: Object.freeze(fields),
      }),
    });
    if (!knownKinds.has(kind)) yield diagnostic("unknown-record-type");
  }

  for (const chunk of chunks) {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] !== 10) continue;
      parts.push(chunk.subarray(start, i));
      length += i - start;
      yield* readLine(true);
      byteOffset += length + 1;
      lineNumber++;
      parts = [];
      length = 0;
      start = i + 1;
    }
    if (start < chunk.length) {
      parts.push(chunk.slice(start));
      length += chunk.length - start;
    }
  }
  if (length > 0) yield* readLine(false);
}
