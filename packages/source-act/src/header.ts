import { decodeActStream } from "./envelope";

// What the first bytes of a file say about it: lines that parse as ACT records, lines that do not,
// and the FFXIV plugin's own version (253) and settings (249) lines.
export type LogHeader = Readonly<{
  records: number;
  invalid: number;
  plugin: string | undefined;
  language: string | undefined;
  // The plugin's region setting as written, e.g. Global or TraditionalChinese; the last one in the bytes wins.
  region: string | undefined;
}>;

const PLUGIN = /^FFXIV_ACT_Plugin Version: (\S+)/;
const LANGUAGE = /Selected Language ID: (\w+)/;
const REGION = /Region: (\w+)/;

// bytes is the start of a file; unless complete, the part after the last LF may be a cut line and is dropped.
export function readHeader(bytes: Uint8Array, complete = false): LogHeader {
  const end = complete ? bytes.length : bytes.lastIndexOf(0x0a) + 1;
  let records = 0;
  let invalid = 0;
  let plugin: string | undefined;
  let language: string | undefined;
  let region: string | undefined;
  for (const item of decodeActStream([bytes.subarray(0, end)])) {
    if (item.type === "diagnostic") {
      const { code } = item.diagnostic;
      if (code !== "unknown-record-type" && code !== "invalid-fields")
        invalid++;
      continue;
    }
    records++;
    const { kind, fields } = item.record;
    const text = fields[0] ?? "";
    if (kind === "253") plugin ??= PLUGIN.exec(text)?.[1];
    if (kind !== "249") continue;
    language = LANGUAGE.exec(text)?.[1] ?? language;
    region = REGION.exec(text)?.[1] ?? region;
  }
  return Object.freeze({ records, invalid, plugin, language, region });
}
