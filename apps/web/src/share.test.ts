import { afterEach, expect, test, vi } from "vitest";
import { random, randomLog } from "../../../packages/source-act/src/random-log";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport, type Report } from "./report";
import { type SliceScope, sliceReport } from "./report-slice";
import {
  decodeShare,
  encodeShare,
  importShareKey,
  parsePayload,
  ShareError,
  type ShareErrorKind,
  type SharePayload,
  sharePayload,
  sharePlaintext,
  shareSlice,
} from "./share";
import fileBlob from "./share-fixtures/v1-file.blob.txt?raw";
import fileText from "./share-fixtures/v1-file.json?raw";
import fileKey from "./share-fixtures/v1-file.key.txt?raw";
import windowBlob from "./share-fixtures/v1-window.blob.txt?raw";
import windowText from "./share-fixtures/v1-window.json?raw";
import windowKey from "./share-fixtures/v1-window.key.txt?raw";
import { shown, views } from "./slice-views";
import { syntheticLog, syntheticTownLog } from "./synthetic-log";
import { APP_VERSION } from "./version";

afterEach(() => {
  vi.unstubAllGlobals();
});

const encoder = new TextEncoder();
const bytesOf = (text: string) => encoder.encode(text);

// Where log lines name an actor: [id field, name field] by line type (LogGuide layouts).
const NAME_FIELDS: Readonly<
  Record<string, readonly (readonly [number, number])[]>
> = {
  "03": [[2, 3]],
  "04": [[2, 3]],
  "20": [
    [2, 3],
    [6, 7],
  ],
  "21": [
    [2, 3],
    [6, 7],
  ],
  "22": [
    [2, 3],
    [6, 7],
  ],
  "23": [[2, 3]],
  "24": [
    [2, 3],
    [17, 18],
  ],
  "25": [
    [2, 3],
    [4, 5],
  ],
  "26": [
    [5, 6],
    [7, 8],
  ],
  "30": [
    [5, 6],
    [7, 8],
  ],
  "34": [
    [2, 3],
    [4, 5],
  ],
};
const playerId = /^10[0-9A-Fa-f]{6}$/;

// The log with every name a line gives a player id replaced by a marker that occurs nowhere else, worked on bytes
// so lines that are not UTF-8 stay as they are. Returns the log, the markers and the player ids.
function markNames(log: Uint8Array) {
  const markers = new Set<string>();
  const ids = new Set<string>();
  const out: number[] = [];
  const decoder = new TextDecoder();
  let start = 0;
  for (let i = 0; i <= log.length; i++) {
    if (i < log.length && log[i] !== 0x0a) continue;
    const fields: Uint8Array[] = [];
    let from = start;
    for (let j = start; j <= i; j++)
      if (j === i || log[j] === 0x7c) {
        fields.push(log.subarray(from, j));
        from = j + 1;
      }
    const kind = decoder.decode(fields[0]);
    for (const [id, name] of NAME_FIELDS[kind] ?? []) {
      const text = decoder.decode(fields[id] ?? new Uint8Array());
      if (!playerId.test(text) || (fields[name]?.length ?? 0) === 0) continue;
      ids.add(text.toUpperCase());
      const marker = `QzName${text.toUpperCase()}`;
      markers.add(marker);
      fields[name] = bytesOf(marker);
    }
    fields.forEach((f, k) => {
      if (k > 0) out.push(0x7c);
      out.push(...f);
    });
    if (i < log.length) out.push(0x0a);
    start = i + 1;
  }
  return { log: Uint8Array.from(out), markers, ids };
}

// Every name the log gives a player id, and those ids.
function namesIn(log: string) {
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const line of log.split("\n")) {
    const fields = line.split("|");
    for (const [id, name] of NAME_FIELDS[fields[0] ?? ""] ?? []) {
      if (!playerId.test(fields[id] ?? "") || !fields[name]) continue;
      ids.add(fields[id] as string);
      names.add(fields[name] as string);
    }
  }
  return { names, ids };
}

const scopesOf = (report: Report): SliceScope[] => [
  { kind: "file" },
  ...report.windows.map((w) => ({
    kind: "window" as const,
    windowId: w.windowId,
  })),
];

async function roundTrip(payload: SharePayload) {
  const { blob, key } = await encodeShare(payload);
  const shareKey = await importShareKey(key);
  return {
    blob,
    key,
    decoded: await decodeShare(blob, shareKey),
    text: await sharePlaintext(blob, shareKey),
  };
}

async function failure(promise: Promise<unknown>): Promise<ShareErrorKind> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ShareError) return error.kind;
    throw error;
  }
  throw new Error("expected a ShareError");
}

const full = buildReport([bytesOf(syntheticLog())]);
const pulls = full.windows.filter((w) => w.status === "summary");
// The town log read after the synthetic log with one player map: it numbers bystanders that never fight.
const players = new Map<number, number>();
const first = buildReport([bytesOf(syntheticLog())], players);
const town = buildReport([bytesOf(syntheticTownLog())], players);
const logs = [
  { report: full, log: syntheticLog() },
  { report: first, log: syntheticLog() },
  { report: town, log: syntheticTownLog() },
];

test("a share decodes to the report the page shows, for each scope and name mode", async () => {
  for (const { report } of logs)
    for (const scope of scopesOf(report))
      for (const names of [true, false]) {
        const payload = sharePayload(report, scope, names);
        expect(payload).toStrictEqual({
          format: 1,
          analysisVersion: ANALYSIS_VERSION,
          appVersion: APP_VERSION,
          scope,
          names,
          report: shareSlice(report, scope, names),
        });
        expect((await roundTrip(payload)).decoded).toStrictEqual(payload);
      }
});

test("undefined, NaN, the infinities and -0 come back as they were, which plain JSON does not do", async () => {
  // The real case: synthetic skills with casts that logged no MP.
  expect(
    full.windows.some((w) =>
      w.rows.some((r) => r.skills.some((s) => s.mp.includes(undefined))),
    ),
  ).toBe(true);
  const [pull] = pulls;
  const [row] = pull?.rows ?? [];
  const [skill] = row?.skills ?? [];
  if (!pull || !row || !skill) throw new Error("no pull");
  const odd = {
    ...skill,
    mp: [1, undefined, null, 0],
    bonusPercent: [undefined, Number.NaN, -0, Infinity, -Infinity],
    recastMs: undefined,
  };
  const report = {
    ...full,
    windows: [{ ...pull, rows: [{ ...row, skills: [odd] }] }],
  } as unknown as Report;
  const payload = sharePayload(report, { kind: "file" }, true);
  const { decoded } = await roundTrip(payload);
  expect(decoded).toStrictEqual(payload);
  const back = decoded.report.windows[0]?.rows[0]?.skills[0];
  expect(back?.mp).toStrictEqual([1, undefined, null, 0]);
  expect(1 in (back?.mp ?? [])).toBe(true);
  expect(Object.is(back?.bonusPercent?.[2], -0)).toBe(true);
  expect("recastMs" in (back ?? {})).toBe(true);
  expect(JSON.parse(JSON.stringify(payload))).not.toStrictEqual(payload);
});

test("without names, the shared data holds no character name or player id from the log", async () => {
  for (const { report, log } of logs) {
    const { names, ids } = namesIn(log);
    expect(names.size).toBeGreaterThan(1);
    for (const scope of scopesOf(report)) {
      const { text, decoded } = await roundTrip(
        sharePayload(report, scope, false),
      );
      expect(decoded.report.names).toStrictEqual({});
      for (const name of names) expect(text).not.toContain(name);
      for (const id of ids) expect(text).not.toContain(id);
      // With names, the names of the players the slice shows are there.
      const named = await roundTrip(sharePayload(report, scope, true));
      const kept = Object.values(sliceReport(report, scope).names);
      for (const name of kept) expect(named.text).toContain(name);
      for (const id of ids) expect(named.text).not.toContain(id);
    }
  }
});

// Strings swapped for their stand-ins, anywhere in a value.
function swap(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => swap(v, ids));
  if (value instanceof Map)
    return new Map([...value].map(([k, v]) => [swap(k, ids), swap(v, ids)]));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, swap(v, ids)]),
    );
  return value;
}

test("player ids become stand-ins, and every view of a pull stays as the page shows it", async () => {
  for (const pull of pulls)
    for (const names of [true, false]) {
      const scope = { kind: "window" as const, windowId: pull.windowId };
      const slice = sliceReport(full, scope);
      const local = names ? slice : { ...slice, names: {} };
      const { decoded } = await roundTrip(sharePayload(full, scope, names));
      const shared = decoded.report;
      const ids = new Map<string, string>();
      for (const [i, w] of slice.windows.entries())
        for (const [j, r] of w.rows.entries())
          for (const [k, s] of r.statusEvents.entries()) {
            const to =
              shared.windows[i]?.rows[j]?.statusEvents[k]?.targetId ?? "";
            if (s.targetId.startsWith("10")) {
              expect(to).toMatch(/^10FF[0-9A-F]{4}$/);
              expect(ids.get(s.targetId) ?? to).toBe(to);
              ids.set(s.targetId, to);
            } else expect(to).toBe(s.targetId);
          }
      expect(ids.size).toBeGreaterThan(1);
      expect(new Set(ids.values()).size).toBe(ids.size);
      expect(views(shown(shared, pull.windowId), shared)).toEqual(
        swap(views(shown(local, pull.windowId), local), ids),
      );
    }
});

test("random logs share and decode exactly, and without names hold none of their names", async () => {
  let markers = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const marked = markNames(randomLog(random(seed)));
    markers += marked.markers.size;
    const report = buildReport([marked.log]);
    for (const scope of scopesOf(report))
      for (const names of [true, false]) {
        const payload = sharePayload(report, scope, names);
        const { decoded, text } = await roundTrip(payload);
        expect(decoded, `seed ${seed}`).toStrictEqual(payload);
        // Player ids in the text are only stand-ins, numbered from 1 in order (the log may use one as a real id).
        const found = [...text.matchAll(/"(10[0-9A-Fa-f]{6})"/g)].map(
          (m) => m[1],
        );
        const standIns = [...new Set(found)];
        expect(standIns).toEqual(
          standIns.map(
            (_, i) =>
              `10FF${(i + 1).toString(16).toUpperCase().padStart(4, "0")}`,
          ),
        );
        if (!names) expect(text, `seed ${seed}`).not.toContain("QzName");
      }
  }
  expect(markers).toBeGreaterThan(100);
}, 120_000);

test("the key is new for each share, stays out of the blob, and cannot be exported again", async () => {
  const payload = sharePayload(full, { kind: "file" }, false);
  const a = await encodeShare(payload);
  const b = await encodeShare(payload);
  expect(a.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a.key).not.toBe(b.key);
  expect(a.blob.subarray(5, 17)).not.toEqual(b.blob.subarray(5, 17));
  expect(new TextDecoder("latin1").decode(a.blob)).not.toContain(a.key);
  const { key } = await importShareKey(a.key);
  expect(key.extractable).toBe(false);
  expect(key.usages).toEqual(["decrypt"]);
  await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
});

test("a wrong or cut key, a damaged blob and other formats each fail with their own error", async () => {
  const { blob, key } = await encodeShare(
    sharePayload(
      full,
      { kind: "window", windowId: pulls[0]?.windowId ?? 0 },
      false,
    ),
  );
  const other = await encodeShare(sharePayload(full, { kind: "file" }, false));
  const right = await importShareKey(key);
  const changed = (at: number, value?: number) => {
    const copy = blob.slice();
    copy[at] = value ?? (copy[at] as number) ^ 1;
    return copy;
  };
  expect(
    await failure(decodeShare(blob, await importShareKey(other.key))),
  ).toBe("wrong-key");
  for (const text of ["", key.slice(0, 42), `${key.slice(0, 42)}+`, `${key}A`])
    expect(await failure(importShareKey(text))).toBe("wrong-key");
  // The key check in the header; AES-GCM would refuse it too, as it authenticates the header.
  expect(await failure(decodeShare(changed(20), right))).toBe("wrong-key");
  for (const at of [5, 16, 33, blob.length - 1])
    expect(await failure(decodeShare(changed(at), right))).toBe("damaged");
  expect(
    await failure(decodeShare(blob.slice(0, blob.length - 1), right)),
  ).toBe("damaged");
  expect(await failure(decodeShare(blob.slice(0, 40), right))).toBe("damaged");
  expect(await failure(decodeShare(changed(4, 2), right))).toBe("newer-format");
  expect(await failure(decodeShare(changed(4, 0), right))).toBe(
    "unknown-format",
  );
  expect(await failure(decodeShare(changed(0), right))).toBe("unknown-format");
  expect(await failure(decodeShare(new Uint8Array(), right))).toBe(
    "unknown-format",
  );
});

test("data inside a share that is not a format 1 report is refused as damaged", () => {
  const good = JSON.parse(fileText) as Record<string, unknown>;
  const bad = [
    "",
    "{",
    "null",
    "[]",
    JSON.stringify({ ...good, format: 2 }),
    JSON.stringify({ ...good, names: "no" }),
    JSON.stringify({ ...good, scope: { kind: "window" } }),
    JSON.stringify({ ...good, report: { windows: [] } }),
    JSON.stringify({ ...good, appVersion: { $: "infinity" } }),
    JSON.stringify({ ...good, appVersion: { $: "undefined", x: 1 } }),
  ];
  for (const text of bad) {
    let kind: string | undefined;
    try {
      parsePayload(text);
    } catch (error) {
      kind = error instanceof ShareError ? error.kind : "other";
    }
    expect(kind, text.slice(0, 40)).toBe("damaged");
  }
});

test("a blob that unpacks to more than any report is refused before it fills memory", async () => {
  const payload = sharePayload(full, { kind: "file" }, false);
  const huge = {
    ...payload,
    report: { ...payload.report, names: { 1: "x".repeat(65 * 1024 * 1024) } },
  };
  const { blob, key } = await encodeShare(huge);
  expect(blob.length).toBeLessThan(1024 * 1024);
  expect(await failure(decodeShare(blob, await importShareKey(key)))).toBe(
    "damaged",
  );
});

test("without crypto.subtle or CompressionStream, sharing fails with an error the page can show", async () => {
  const payload = sharePayload(full, { kind: "file" }, false);
  const { blob, key } = await encodeShare(payload);
  const shareKey = await importShareKey(key);
  vi.stubGlobal("CompressionStream", undefined);
  expect(await failure(encodeShare(payload))).toBe("unsupported");
  vi.unstubAllGlobals();
  vi.stubGlobal("DecompressionStream", undefined);
  expect(await failure(decodeShare(blob, shareKey))).toBe("unsupported");
  vi.unstubAllGlobals();
  vi.stubGlobal("crypto", {});
  expect(await failure(encodeShare(payload))).toBe("unsupported");
  expect(await failure(importShareKey(key))).toBe("unsupported");
});

// Format 1 blobs made once and committed. Links to them may exist, so every later version must keep opening them.
test("committed format 1 shares keep decoding to the same reports", async () => {
  const fixtures = [
    {
      blob: fileBlob,
      key: fileKey,
      text: fileText,
      scope: "file",
      names: true,
    },
    {
      blob: windowBlob,
      key: windowKey,
      text: windowText,
      scope: "window",
      names: false,
    },
  ];
  for (const f of fixtures) {
    const blob = Uint8Array.from(atob(f.blob.trim()), (c) => c.charCodeAt(0));
    const key = await importShareKey(f.key.trim());
    expect(await sharePlaintext(blob, key)).toBe(f.text);
    const decoded = await decodeShare(blob, key);
    expect(decoded).toStrictEqual(parsePayload(f.text));
    expect(decoded.format).toBe(1);
    expect(decoded.scope.kind).toBe(f.scope);
    expect(decoded.names).toBe(f.names);
    expect(Object.keys(decoded.report.names).length > 0).toBe(f.names);
    const skills = decoded.report.windows.flatMap((w) =>
      w.rows.flatMap((r) => r.skills),
    );
    expect(skills.some((s) => s.mp.includes(undefined))).toBe(true);
  }
});
