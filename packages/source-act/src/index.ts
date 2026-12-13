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
    | "unknown-record-type";
}>;

export type DecodeResult = Readonly<{
  records: readonly ActRecord[];
  diagnostics: readonly Diagnostic[];
}>;

const timestampSchema = iso.datetime({ offset: true });
const knownKinds = new Set(["00", "01"]);

export function decodeAct(chunks: Iterable<Uint8Array>): DecodeResult {
  const records: ActRecord[] = [];
  const diagnostics: Diagnostic[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let parts: Uint8Array[] = [];
  let length = 0;
  let lineNumber = 1;
  let byteOffset = 0;

  function diagnose(code: Diagnostic["code"]) {
    diagnostics.push(Object.freeze({ lineNumber, byteOffset, code }));
  }

  function readLine(terminated: boolean) {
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
      diagnose("invalid-utf8");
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
      diagnose("invalid-record");
      return;
    }
    if (!timestampSchema.safeParse(timestamp).success) {
      diagnose("invalid-timestamp");
      return;
    }
    records.push(
      Object.freeze({
        lineNumber,
        byteOffset,
        kind,
        timestamp,
        fields: Object.freeze(fields),
      }),
    );
    if (!knownKinds.has(kind)) diagnose("unknown-record-type");
  }

  for (const chunk of chunks) {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] !== 10) continue;
      parts.push(chunk.subarray(start, i));
      length += i - start;
      readLine(true);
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
  if (length > 0) readLine(false);
  return Object.freeze({
    records: Object.freeze(records),
    diagnostics: Object.freeze(diagnostics),
  });
}
