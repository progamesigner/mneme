import type { ActorId } from "@review/combat";
import { combatInput } from "./combat-input";
import { type EncounterItem, encounterScanner } from "./encounters";
import type { ActItem } from "./envelope";
import { type ActEventItem, typeItem } from "./events";
import {
  type JobInput,
  type JobSummaryItem,
  summarizeJobInputs,
  summaryKinds,
} from "./jobs";
import { eachLine, lineParser, utf8Sequence } from "./lines";
import { timestampMs } from "./time";

const PIPE = 124;
// Fields after kind and timestamp in a 21/22 line (LogGuide line 21 layout, as in events.ts).
const ACTION_FIELDS = 53;

const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;

// Same items as summarizeWithJobs(attributeActionEffects(decodeActEvents(chunks, summaryKinds))).
// A 21/22 line inside a window is read straight from its bytes when every check the decoder makes passes;
// any other wanted line, or one that fails a check, goes through the decoder. A 21/22 line outside every
// window cannot change the result, so it is not read at all.
export function* summarizeLog(
  chunks: Iterable<Uint8Array>,
): Generator<JobSummaryItem, void, undefined> {
  yield* summarizeJobInputs(inputs(chunks));
}

function* inputs(
  chunks: Iterable<Uint8Array>,
): Generator<JobInput, void, undefined> {
  const out: JobInput[] = [];
  const records: ActItem[] = [];
  const events: ActEventItem[] = [];
  const encounters: EncounterItem[] = [];
  const parser = lineParser(summaryKinds, records);
  const scanner = encounterScanner();
  const pairs = new Array<number>(16).fill(0);
  // "YYYY-MM-DDT" of a timestamp the decoder accepted, and that day's epoch ms.
  let date = new Uint8Array(0);
  let dateMs = 0;

  const remember = (timestamp: string) => {
    if (timestamp.length < 11) return;
    const ms = timestampMs(`${timestamp.slice(0, 11)}00:00:00Z`);
    if (ms === undefined) return;
    date = new TextEncoder().encode(timestamp.slice(0, 11));
    dateMs = ms;
  };

  const decode = (
    bytes: Uint8Array,
    from: number,
    to: number,
    terminated: boolean,
    lineNumber: number,
    byteOffset: number,
  ) => {
    parser.lineNumber = lineNumber;
    parser.byteOffset = byteOffset;
    parser.parseBytes(bytes.subarray(from, to), terminated);
    for (const record of records) typeItem(record, events);
    records.length = 0;
    for (const item of events) {
      if (item.type === "diagnostic") continue;
      const { event } = item;
      if (event.type === "raw") continue;
      remember(event.timestamp);
      if (event.type === "add-combatant") {
        out.push(Object.freeze({ type: "combatant", event }));
      } else if (event.type === "action-effect") {
        const window = scanner.window;
        for (const input of combatInput([
          { type: "action-effect", event, window },
        ]))
          out.push(input);
      } else {
        scanner.step(event, encounters);
        for (const input of combatInput(encounters)) out.push(input);
        encounters.length = 0;
      }
    }
    events.length = 0;
  };

  // Reads a hex field of 1-8 digits at p; returns the value and sets end, or -1.
  let end = 0;
  const hex = (b: Uint8Array, p: number, limit: number): number => {
    let value = 0;
    let i = p;
    for (; i < limit && i - p < 9; i++) {
      const c = b[i] as number;
      if (c === PIPE) break;
      let d: number;
      if (c >= 48 && c <= 57) d = c - 48;
      else if (c >= 65 && c <= 70) d = c - 55;
      else if (c >= 97 && c <= 102) d = c - 87;
      else return -1;
      value = value * 16 + d;
    }
    if (i === p || i - p > 8) return -1;
    end = i;
    return value;
  };
  // A count field: "0" or 1-9 digits without a leading zero.
  const count = (b: Uint8Array, p: number, limit: number): number => {
    let value = 0;
    let i = p;
    for (; i < limit && i - p < 10; i++) {
      const c = b[i] as number;
      if (c === PIPE) break;
      if (c < 48 || c > 57) return -1;
      value = value * 10 + c - 48;
    }
    const n = i - p;
    if (n === 0 || n > 9 || (n > 1 && b[p] === 48)) return -1;
    end = i;
    return value;
  };
  const two = (b: Uint8Array, p: number, max: number): number => {
    const h = (b[p] as number) - 48;
    const l = (b[p + 1] as number) - 48;
    if (h < 0 || h > 9 || l < 0 || l > 9) return -1;
    const v = h * 10 + l;
    return v > max ? -1 : v;
  };

  // Damage inputs of a 21/22 line, or false when the decoder must read it.
  const fast = (
    b: Uint8Array,
    from: number,
    limit: number,
    windowId: number,
  ): boolean => {
    if (b[from] !== 50 || (b[from + 1] !== 49 && b[from + 1] !== 50)) {
      return false;
    }
    if (b[from + 2] !== PIPE) return false;
    // Timestamp: the remembered date, then the time part of zod's iso.datetime({ offset: true }).
    let p = from + 3;
    if (date.length !== 11 || p + 19 > limit) return false;
    for (let i = 0; i < 11; i++) if (b[p + i] !== date[i]) return false;
    p += 11;
    const h = two(b, p, 23);
    const mi = two(b, p + 3, 59);
    const s = two(b, p + 6, 59);
    if (h < 0 || mi < 0 || s < 0 || b[p + 2] !== 58 || b[p + 5] !== 58) {
      return false;
    }
    p += 8;
    let ms = 0;
    if (b[p] === 46) {
      const start = ++p;
      while (p < limit && (b[p] as number) >= 48 && (b[p] as number) <= 57) {
        if (p - start < 3) ms = ms * 10 + (b[p] as number) - 48;
        p++;
      }
      if (p === start) return false;
      for (let k = p - start; k < 3; k++) ms *= 10;
    }
    let offset = 0;
    if (b[p] === 90) p++;
    else if (b[p] === 43 || b[p] === 45) {
      if (p + 6 > limit) return false;
      const oh = two(b, p + 1, 23);
      const om = two(b, p + 4, 59);
      if (oh < 0 || om < 0 || b[p + 3] !== 58) return false;
      offset = (b[p] === 45 ? -1 : 1) * (oh * 60 + om);
      p += 6;
    } else return false;
    if (b[p] !== PIPE) return false;
    const timeMs = dateMs + (h * 3600 + (mi - offset) * 60 + s) * 1000 + ms;

    let source = 0;
    let target = 0;
    let owner = 0;
    let targetIndex = 0;
    let field = 0;
    for (p++; ; field++) {
      let value = 0;
      if (
        field === 0 ||
        field === 2 ||
        field === 4 ||
        (field >= 6 && field < 22)
      ) {
        value = hex(b, p, limit);
        if (value < 0) return false;
        if (field === 0) source = value;
        else if (field === 4) target = value;
        else if (field >= 6) pairs[field - 6] = value;
        p = end;
      } else if (field === 43 || field === 44) {
        value = count(b, p, limit);
        if (value < 0) return false;
        if (field === 43) targetIndex = value;
        // 0/0 is what targetless E0000000 lines carry in the 3.0.3.7 logs; the guide shows count 1.
        else if (targetIndex >= value && (targetIndex !== 0 || value !== 0)) {
          return false;
        }
        p = end;
      } else if (field === 45) {
        if (b[p] !== PIPE && p < limit) {
          owner = hex(b, p, limit);
          if (owner < 0) return false;
          p = end;
        }
      } else {
        // Hex and count fields admit only ASCII, so checking the skipped fields covers the whole line.
        while (p < limit) {
          const c = b[p] as number;
          if (c === PIPE) break;
          if (c < 0x80) p++;
          else {
            p = utf8Sequence(b, p, limit);
            if (p < 0) return false;
          }
        }
      }
      if (p >= limit) break;
      if (b[p] !== PIPE) return false;
      p++;
    }
    if (field !== ACTION_FIELDS - 1) return false;

    const player = isPlayer(source) ? source : owner;
    if (player === 0 || !isPlayer(player) || isPlayer(target)) return true;
    for (let i = 0; i < 16; i += 2) {
      const f = pairs[i] as number;
      const v = pairs[i + 1] as number;
      const outcome = f & 0xff;
      if (outcome !== 3 && outcome !== 5 && outcome !== 6) continue;
      // LogGuide "Ability Damage", as damageOf in events.ts.
      if (v & 0x100) continue;
      const amount =
        v & 0x4000
          ? ((v & 0xff) << 16) |
            (((v >>> 24) & 0xff) << 8) |
            ((v >>> 16) & 0xff)
          : v >>> 16;
      const actor = player as ActorId;
      out.push({ type: "damage", windowId, actor, timeMs, amount });
    }
    return true;
  };

  for (const _ of eachLine(
    chunks,
    summaryKinds,
    (bytes, from, to, terminated, lineNumber, byteOffset) => {
      const window = scanner.window;
      const kind = bytes[from + 1];
      const action =
        bytes[from] === 50 && (kind === 49 || kind === 50) && lineNumber > 1;
      if (action && window === undefined) return;
      const limit = terminated && bytes[to - 1] === 13 ? to - 1 : to;
      if (
        action &&
        window !== undefined &&
        fast(bytes, from, limit, window.lineNumber)
      ) {
        return;
      }
      decode(bytes, from, to, terminated, lineNumber, byteOffset);
    },
  )) {
    yield* out;
    out.length = 0;
  }
  scanner.finish(encounters);
  yield* combatInput(encounters);
}
