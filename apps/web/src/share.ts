import { ANALYSIS_VERSION } from "./analysis-version";
import { PATCHES, type Patch, rulesFor } from "./patch";
import type { DeathSource, Report } from "./report";
import { type SliceScope, sliceReport } from "./report-slice";
import { APP_VERSION } from "./version";

// The share format this code writes. Every earlier format must keep decoding: links to it are already out there.
export const SHARE_FORMAT = 2;
// Format 1 without a game version: a share shown by 7.3 rules needs none, and any page can open it.
type ShareFormat = 1 | typeof SHARE_FORMAT;

export type SharePayload = Readonly<{
  format: ShareFormat;
  // The analysis and app that built the report, so a viewer can tell a share made by older rules.
  analysisVersion: number;
  appVersion: string;
  scope: SliceScope;
  // Whether the report keeps character names; without them it holds none anywhere, nor the time of day: window
  // starts are moved so the date shows only in UTC (shareSlice).
  names: boolean;
  // A pull share's number on the sharer's page, counted across every log they had open. Shares made before this
  // field have none, and the viewer counts from 1.
  pullNumber?: number;
  // Format 2: the version whose rules the sharer's page used (patch.ts), when not 7.3.
  gameVersion?: Patch;
  report: Report;
}>;

export type ShareErrorKind =
  // The page has no crypto.subtle or CompressionStream (crypto.subtle needs HTTPS or localhost).
  | "unsupported"
  // The link's key is cut short, changed, or belongs to another share.
  | "wrong-key"
  // The blob or the data inside it is not what the key's share wrote.
  | "damaged"
  // Not a share blob at all.
  | "unknown-format"
  // Written by a later version of Mneme.
  | "newer-format";

export class ShareError extends Error {
  override readonly name = "ShareError";
  constructor(
    readonly kind: ShareErrorKind,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

// The secret from the link, ready to decrypt: the AES key cannot be exported again, and check is what the blob's
// header must hold for this key.
export type ShareKey = Readonly<{ key: CryptoKey; check: Uint8Array }>;

// Header: "MNEM", the format byte, the 12-byte IV and a 16-byte key check. AES-GCM authenticates it as additional
// data, so a changed header fails like changed ciphertext.
const MAGIC = [0x4d, 0x4e, 0x45, 0x4d];
const IV_BYTES = 12;
const CHECK_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES + CHECK_BYTES;
const TAG_BYTES = 16;
// A whole-file report is a few MB of JSON; a blob that unpacks to more than this is refused, not read into memory.
const MAX_PLAIN_BYTES = 64 * 1024 * 1024;
const CHECK_LABEL = new TextEncoder().encode("mneme share key check");
// Times within a pull (keys ending in Ms, except the clock time startMs, and the lists below) stay within 30 days of
// its start: pages step through a pull's time, so a link claiming years would hang them. Real pulls last minutes.
const MAX_SPAN_MS = 30 * 86_400_000;
const SPAN_KEYS: ReadonlySet<string> = new Set([
  "at",
  "times",
  "starts",
  "spans",
  "downtime",
]);
// Bounds on everything else a share holds, for the same reason: the pages' work grows with the lists and some loops
// with the numbers. Each is far beyond what real logs reach (ten times or more, except nesting) and what random test
// logs make.
// The most items in a list under each key.
const MAX_WINDOWS = 1_000;
const MAX_ITEMS: Readonly<Record<string, number>> = {
  windows: MAX_WINDOWS,
  rows: 500,
  players: 500,
  skills: 1_000,
  effects: 1_000,
  times: 20_000,
  starts: 20_000,
  castMs: 20_000,
  combo: 20_000,
  hit: 20_000,
  bonusPercent: 20_000,
  mp: 20_000,
  enemies: 20_000,
  heals: 20_000,
  enemyCasts: 20_000,
  statusEvents: 50_000,
  spans: 10_000,
  cancels: 5_000,
  raidwides: 5_000,
  enemyDeaths: 5_000,
  downtime: 5_000,
  downtimeLikely: 5_000,
  deaths: 1_000,
  recap: 1_000,
  revives: 1_000,
  coverage: 500,
  // A raidwide's members hit, and the statuses on each: no more than the rows and the coverage.
  targets: 500,
  mitigation: 500,
  open: 500,
  partyBuffs: 500,
  mergedBuffs: 500,
  buffBands: 500,
  buffs: 500,
  // One a second of the pull.
  curve: 400_000,
  total: 400_000,
  buckets: 400_000,
};
// A list under any other key, and one inside a list (a span's two ends, the enemies one hit struck).
const MAX_OTHER_ITEMS = 500;
// Characters in a string or a key.
const MAX_TEXT = 1_000;
// Keys in one object: the names table has one a player.
const MAX_KEYS = 20_000;
// Objects and lists inside each other, below a pull.
const MAX_DEPTH = 12;
// Numbers, strings and other single values in one pull: the pages work through one pull at a time.
const MAX_WINDOW_VALUES = 2_000_000;
// Largest size of a number by key; damage, HP and the rest stay within MAX_NUMBER of zero.
const MAX_NUMBER = 1e12;
const MAX_NUMBERS: Readonly<Record<string, number>> = {
  // Cooldown timelines step charge by charge.
  charges: 100,
  // The last moment a Date can hold.
  startMs: 8.64e15,
};

// 00:00 UTC of the day this machine's clock shows at a time.
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

// The report a share holds: the slice the page shows for that scope. Player actor ids (which stay the same for a
// character across logs) become stand-ins in the same order, as status targets only need "10" and equality.
// Without names, the share holds no name a player chose:
// - the names table is empty, as 03 lines are the only place the report takes character names from (deaths and
//   recaps give a player's number);
// - an NPC a player owns and named (NpcOwner.custom, a chocobo companion) gets "" for its name, which the page
//   shows as a label; pets keep the game's names;
// - the time of day goes: every window start moves by one offset that puts the first on 00:00 UTC of the day the
//   sharer's clock showed for it. Shown in UTC, the date is the sharer's and the time is not, and pulls keep their
//   spacing. Window starts are the report's only clock times; the rest are offsets from them.
export function shareSlice(
  report: Report,
  scope: SliceScope,
  names: boolean,
): Report {
  const slice = sliceReport(report, scope);
  const first = slice.windows.reduce(
    (min, w) => Math.min(min, w.startMs),
    Number.POSITIVE_INFINITY,
  );
  const shift = names || !Number.isFinite(first) ? 0 : dayOf(first) - first;
  const unnamed = (source: DeathSource): DeathSource =>
    !names && source.kind === "enemy" && source.owner?.custom
      ? Object.freeze({ ...source, name: "" })
      : source;
  const ids = new Map<string, string>();
  const standIn = (id: string) => {
    if (!id.startsWith("10")) return id;
    let found = ids.get(id);
    if (found === undefined) {
      found = `10FF${(ids.size + 1).toString(16).toUpperCase().padStart(4, "0")}`;
      ids.set(id, found);
    }
    return found;
  };
  return Object.freeze({
    ...slice,
    names: names ? slice.names : Object.freeze({}),
    windows: Object.freeze(
      slice.windows.map((window) =>
        Object.freeze({
          ...window,
          startMs: window.startMs + shift,
          rows: Object.freeze(
            window.rows.map((row) =>
              Object.freeze({
                ...row,
                statusEvents: Object.freeze(
                  row.statusEvents.map((s) =>
                    Object.freeze({ ...s, targetId: standIn(s.targetId) }),
                  ),
                ),
              }),
            ),
          ),
          deaths: Object.freeze(
            window.deaths.map((d) =>
              Object.freeze({
                ...d,
                source: unnamed(d.source),
                recap: Object.freeze(
                  d.recap.map((e) =>
                    Object.freeze({ ...e, source: unnamed(e.source) }),
                  ),
                ),
              }),
            ),
          ),
          enemyCasts: Object.freeze(
            window.enemyCasts.map((c) =>
              !names && c.owner?.custom
                ? Object.freeze({ ...c, source: "" })
                : c,
            ),
          ),
        }),
      ),
    ),
  });
}

// analysisVersion is the one that computed the report: an earlier one for a saved report from an older version.
export function sharePayload(
  report: Report,
  scope: SliceScope,
  names: boolean,
  analysisVersion = ANALYSIS_VERSION,
  pullNumber?: number,
  // The rule version, "" for 7.3 rules.
  gameVersion = "",
): SharePayload {
  const patch = rulesFor("", gameVersion);
  const other = patch !== undefined && patch !== "7.3";
  return Object.freeze({
    format: other ? SHARE_FORMAT : 1,
    analysisVersion,
    appVersion: APP_VERSION,
    scope,
    names,
    ...(scope.kind === "window" && pullNumber !== undefined
      ? { pullNumber }
      : {}),
    ...(other ? { gameVersion: patch } : {}),
    report: shareSlice(report, scope, names),
  });
}

function supported() {
  if (
    globalThis.crypto?.subtle === undefined ||
    typeof CompressionStream !== "function" ||
    typeof DecompressionStream !== "function"
  )
    throw new ShareError(
      "unsupported",
      "This page cannot encrypt or decrypt shares: it needs HTTPS (or localhost) and a current browser.",
    );
  return globalThis.crypto.subtle;
}

// JSON with the values it cannot hold written as {"$": name}: undefined (JSON drops it from objects and makes it
// null in arrays, as in SkillRow.mp), NaN, the infinities and -0. Report objects have no "$" key.
const SPECIAL = {
  undefined: undefined,
  NaN: Number.NaN,
  Infinity: Number.POSITIVE_INFINITY,
  "-Infinity": Number.NEGATIVE_INFINITY,
  "-0": -0,
} as const;

export function payloadText(payload: SharePayload): string {
  return JSON.stringify(payload, (_, value: unknown) => {
    if (value === undefined) return { $: "undefined" };
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) || Object.is(value, -0))
    )
      return { $: String(Object.is(value, -0) ? "-0" : value) };
    return value;
  });
}

const damaged = (what: string, cause?: unknown) =>
  new ShareError("damaged", `The share is damaged: ${what}.`, { cause });

function restore(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = restore(value[i]);
    return value;
  }
  if (value === null || typeof value !== "object") return value;
  const object = value as Record<string, unknown>;
  if ("$" in object) {
    const name = object["$"];
    if (
      Object.keys(object).length !== 1 ||
      typeof name !== "string" ||
      !Object.hasOwn(SPECIAL, name)
    )
      throw damaged("an unknown value");
    return SPECIAL[name as keyof typeof SPECIAL];
  }
  for (const key of Object.keys(object)) object[key] = restore(object[key]);
  return object;
}

// Whether a value fits the bounds above. values counts single values; key is the one that holds the value (for an
// item, its list's key), and time says whether that or a key above it is a time within the pull.
function fits(
  value: unknown,
  values: { count: number },
  key = "",
  time = false,
  depth = 0,
  item = false,
): boolean {
  if (Array.isArray(value)) {
    if (depth > MAX_DEPTH) return false;
    const max = item ? MAX_OTHER_ITEMS : (MAX_ITEMS[key] ?? MAX_OTHER_ITEMS);
    return (
      value.length <= max &&
      value.every((v) => fits(v, values, key, time, depth + 1, true))
    );
  }
  if (value !== null && typeof value === "object") {
    if (depth > MAX_DEPTH) return false;
    const entries = Object.entries(value);
    return (
      entries.length <= MAX_KEYS &&
      entries.every(
        ([k, v]) =>
          k.length <= MAX_TEXT &&
          fits(
            v,
            values,
            k,
            time || (k !== "startMs" && (k.endsWith("Ms") || SPAN_KEYS.has(k))),
            depth + 1,
          ),
      )
    );
  }
  if (++values.count > MAX_WINDOW_VALUES) return false;
  if (typeof value === "string") return value.length <= MAX_TEXT;
  if (typeof value !== "number") return true;
  const max = time ? MAX_SPAN_MS : MAX_NUMBERS[key];
  if (max !== undefined) return !(Math.abs(value) > max);
  // The format keeps infinities, and a number that is only shown may be one.
  return !(Math.abs(value) > MAX_NUMBER) || Math.abs(value) === Infinity;
}

// The payload from its text, checked as far as a viewer needs to trust it is a share report.
export function parsePayload(text: string): SharePayload {
  let value: unknown;
  try {
    value = restore(JSON.parse(text));
  } catch (error) {
    throw error instanceof ShareError
      ? error
      : damaged("unreadable data", error);
  }
  const p = value as Partial<Record<keyof SharePayload, unknown>> | null;
  const scope = p?.scope as Partial<SliceScope> | undefined;
  const report = p?.report as Partial<Report> | undefined;
  if (
    p === null ||
    typeof p !== "object" ||
    (p.format !== 1 && p.format !== SHARE_FORMAT) ||
    (p.format === 1
      ? p.gameVersion !== undefined
      : !PATCHES.some((v) => v === p.gameVersion && v !== "7.3")) ||
    !Number.isInteger(p.analysisVersion) ||
    typeof p.appVersion !== "string" ||
    typeof p.names !== "boolean" ||
    !(
      scope?.kind === "file" ||
      (scope?.kind === "window" && Number.isInteger(scope.windowId))
    ) ||
    (p.pullNumber !== undefined &&
      (scope?.kind !== "window" ||
        !Number.isInteger(p.pullNumber) ||
        (p.pullNumber as number) < 1)) ||
    p.appVersion.length > MAX_TEXT ||
    !Array.isArray(report?.windows) ||
    report.names === null ||
    typeof report.names !== "object" ||
    report.windows.length > MAX_WINDOWS ||
    // Each pull counts its values apart; the rest of the report holds the names table and a few numbers.
    !report.windows.every((w) => fits(w, { count: 0 })) ||
    !fits({ ...report, windows: [] }, { count: 0 })
  )
    throw damaged("its data is not a report");
  return p as SharePayload;
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

async function checkOf(raw: Uint8Array): Promise<Uint8Array> {
  const data = new Uint8Array(CHECK_LABEL.length + raw.length);
  data.set(CHECK_LABEL);
  data.set(raw, CHECK_LABEL.length);
  const hash = await supported().digest("SHA-256", data);
  data.fill(0);
  return new Uint8Array(hash, 0, CHECK_BYTES);
}

// The key text from a link's fragment, imported so it cannot be read back out. Nothing keeps the text.
export async function importShareKey(text: string): Promise<ShareKey> {
  const subtle = supported();
  if (!/^[A-Za-z0-9_-]{43}$/.test(text))
    throw new ShareError(
      "wrong-key",
      "The link's key is incomplete or changed.",
    );
  const raw = Uint8Array.from(
    atob(text.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  try {
    const key = await subtle.importKey("raw", raw, "AES-GCM", false, [
      "decrypt",
    ]);
    return Object.freeze({ key, check: await checkOf(raw) });
  } finally {
    raw.fill(0);
  }
}

async function through(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
  limit = Number.POSITIVE_INFINITY,
): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  let length = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw damaged("it unpacks to more data than any report");
    }
    parts.push(value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// Encrypts a payload under a new random key. The blob is for the server; the key goes only into the link's
// fragment, which browsers do not send to servers.
export async function encodeShare(
  payload: SharePayload,
): Promise<Readonly<{ blob: Uint8Array<ArrayBuffer>; key: string }>> {
  const subtle = supported();
  const packed = await through(
    new TextEncoder().encode(payloadText(payload)),
    new CompressionStream("gzip"),
  );
  const key = await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
  ]);
  const raw = new Uint8Array(await subtle.exportKey("raw", key));
  try {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const header = new Uint8Array(HEADER_BYTES);
    header.set(MAGIC);
    header[MAGIC.length] = payload.format;
    header.set(iv, MAGIC.length + 1);
    header.set(await checkOf(raw), MAGIC.length + 1 + IV_BYTES);
    const sealed = new Uint8Array(
      await subtle.encrypt(
        { name: "AES-GCM", iv, additionalData: header },
        key,
        packed,
      ),
    );
    const blob = new Uint8Array(HEADER_BYTES + sealed.length);
    blob.set(header);
    blob.set(sealed, HEADER_BYTES);
    return Object.freeze({ blob, key: toBase64Url(raw) });
  } finally {
    raw.fill(0);
  }
}

// The payload's JSON text from a blob and its key, before it is parsed.
export async function sharePlaintext(
  blob: Uint8Array<ArrayBuffer>,
  key: ShareKey,
): Promise<string> {
  const subtle = supported();
  if (blob.length < MAGIC.length + 1 || MAGIC.some((b, i) => blob[i] !== b))
    throw new ShareError("unknown-format", "This is not a Mneme share.");
  const format = blob[MAGIC.length] ?? 0;
  if (format > SHARE_FORMAT)
    throw new ShareError(
      "newer-format",
      "This share was made by a newer version of Mneme. Reload the page to update it.",
    );
  if (format < 1)
    throw new ShareError("unknown-format", "This is not a Mneme share.");
  if (blob.length < HEADER_BYTES + TAG_BYTES) throw damaged("it is cut short");
  const header = blob.subarray(0, HEADER_BYTES);
  const check = header.subarray(MAGIC.length + 1 + IV_BYTES);
  if (check.some((b, i) => b !== key.check[i]))
    throw new ShareError(
      "wrong-key",
      "The link's key does not open this share.",
    );
  let packed: Uint8Array<ArrayBuffer>;
  try {
    packed = new Uint8Array(
      await subtle.decrypt(
        {
          name: "AES-GCM",
          iv: header.subarray(MAGIC.length + 1, MAGIC.length + 1 + IV_BYTES),
          additionalData: header,
        },
        key.key,
        blob.subarray(HEADER_BYTES),
      ),
    );
  } catch (error) {
    throw damaged("it does not match what was encrypted", error);
  }
  try {
    const plain = await through(
      packed,
      new DecompressionStream("gzip"),
      MAX_PLAIN_BYTES,
    );
    return new TextDecoder("utf-8", { fatal: true }).decode(plain);
  } catch (error) {
    throw error instanceof ShareError
      ? error
      : damaged("unreadable data", error);
  }
}

export async function decodeShare(
  blob: Uint8Array<ArrayBuffer>,
  key: ShareKey,
): Promise<SharePayload> {
  return parsePayload(await sharePlaintext(blob, key));
}
