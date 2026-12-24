import { deepFreeze } from "./freeze";
import {
  type ActItem,
  type ActRecord,
  type Diagnostic,
  decodeLine,
  eachLine,
} from "./lines";

export type { ActItem, ActRecord, Diagnostic } from "./lines";

export type DecodeResult = Readonly<{
  records: readonly ActRecord[];
  diagnostics: readonly Diagnostic[];
}>;

export function decodeAct(chunks: Iterable<Uint8Array>): DecodeResult {
  const items = [...decodeActStream(chunks)];
  return deepFreeze({
    records: items.flatMap((i) => (i.type === "record" ? [i.record] : [])),
    diagnostics: items.flatMap((i) =>
      i.type === "diagnostic" ? [i.diagnostic] : [],
    ),
  });
}

// With kinds, only lines of those kinds are decoded. Other lines yield nothing, not even invalid-utf8, but still count
// for line numbers and offsets.
export function* decodeActStream(
  chunks: Iterable<Uint8Array>,
  kinds?: ReadonlySet<string>,
): Generator<ActItem, void, undefined> {
  const out: ActItem[] = [];
  for (const _ of eachLine(chunks, kinds, (line) => decodeLine(line, out)))
    yield* deepFreeze(out.splice(0));
}
