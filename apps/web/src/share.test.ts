import { afterEach, expect, test, vi } from "vitest";
import { random, randomLog } from "../../../packages/source-act/src/random-log";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport, type NpcOwner, type Report } from "./report";
import { type SliceScope, sliceReport } from "./report-slice";
import {
  decodeShare,
  encodeShare,
  importShareKey,
  parsePayload,
  payloadText,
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
import laterBlob from "./share-fixtures/v2-window.blob.txt?raw";
import laterText from "./share-fixtures/v2-window.json?raw";
import laterKey from "./share-fixtures/v2-window.key.txt?raw";
import { shareEntry } from "./share-flow";
import { shown, swap, views } from "./slice-views";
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

// The log with every name a line gives a player id, or an NPC that the latest 03 line on it gives a player owner and
// BNpcNameID 0 (a name its owner typed), replaced by a marker that occurs nowhere else. Worked on bytes so lines that
// are not UTF-8 stay as they are. Returns the log, the markers and the player ids.
function markNames(log: Uint8Array) {
  const markers = new Set<string>();
  const ids = new Set<string>();
  const typed = new Set<string>();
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
    const field = (k: number) => decoder.decode(fields[k] ?? new Uint8Array());
    if (kind === "03" && !playerId.test(field(2))) {
      const npc = field(2).toUpperCase();
      if (playerId.test(field(6)) && field(9) === "0") typed.add(npc);
      else typed.delete(npc);
    }
    for (const [id, name] of NAME_FIELDS[kind] ?? []) {
      const text = field(id).toUpperCase();
      if ((fields[name]?.length ?? 0) === 0) continue;
      if (typed.has(text)) {
        markers.add(`QzPet${text}`);
        fields[name] = bytesOf(`QzPet${text}`);
        continue;
      }
      if (!playerId.test(text)) continue;
      ids.add(text);
      const marker = `QzName${text}`;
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
      // Without names the start moves (clock times), and nothing else any view shows.
      const start = slice.windows[0]?.startMs ?? 0;
      const moved = names
        ? local
        : {
            ...local,
            windows: local.windows.map((w) => ({
              ...w,
              startMs: w.startMs - start + dayOf(start),
            })),
          };
      expect(shared.windows[0]?.startMs).toBe(moved.windows[0]?.startMs);
      expect(views(shown(shared, pull.windowId), shared)).toEqual(
        swap(views(shown(moved, pull.windowId), moved), ids),
      );
    }
});

// Every number in a JSON text.
const numbersIn = (text: string) =>
  new Set(
    [...text.matchAll(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)].map((m) =>
      Number(m[0]),
    ),
  );

// 00:00 UTC of the day this machine's clock shows at a time.
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

test("without names, every time moves by one offset to 00:00 UTC of the sharer's day; with names, none moves", async () => {
  for (const { report, log } of logs) {
    // Every time the log's lines give.
    const logged = new Set(
      log.split("\n").flatMap((line) => {
        const ms = Date.parse(line.split("|")[1] ?? "");
        return Number.isNaN(ms) ? [] : [ms];
      }),
    );
    expect(logged.size).toBeGreaterThan(10);
    for (const scope of scopesOf(report)) {
      const starts = sliceReport(report, scope).windows.map((w) => w.startMs);
      for (const start of starts) expect(logged).toContain(start);
      const first = Math.min(...starts);
      const { text, decoded } = await roundTrip(
        sharePayload(report, scope, false),
      );
      for (const n of numbersIn(text)) expect(logged).not.toContain(n);
      expect(decoded.report.windows.map((w) => w.startMs)).toEqual(
        starts.map((ms) => ms - first + dayOf(first)),
      );
      const named = await roundTrip(sharePayload(report, scope, true));
      expect(named.decoded.report.windows.map((w) => w.startMs)).toEqual(
        starts,
      );
    }
  }
});

test("the day kept is the one the sharer's clock showed for the first pull", async () => {
  // 2026-12-13 12:00 at +08:00 is 2026-12-12 18:00 in Honolulu.
  vi.stubEnv("TZ", "Pacific/Honolulu");
  try {
    const { decoded } = await roundTrip(
      sharePayload(full, { kind: "file" }, false),
    );
    expect(decoded.report.windows[0]?.startMs).toBe(Date.UTC(2026, 11, 12));
  } finally {
    vi.unstubAllEnvs();
  }
});

test("without names, the name a player typed for an NPC is left empty for the page's label; pets keep theirs", async () => {
  const npc = (id: string, name: string, owner: string, nameId: string) =>
    `03|2026-12-13T12:00:00.0000000+08:00|${id}|${name}|00|64|${owner}|FBF|World|${nameId}|952|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`;
  const lines = syntheticLog().split("\n");
  // A chocobo of the first member, then two of its lines: a hit in the first death's recap, and a cast bar in the
  // first pull.
  const recap = lines.findIndex((l) => l.startsWith("25|"));
  const pull = lines.findIndex((l) => l.startsWith("260|"));
  const bar = lines.findIndex((l, i) => i > pull && l.startsWith("20|"));
  const hit = lines
    .slice(0, recap)
    .findLast(
      (l) =>
        /^2[12]\|/.test(l) && l.split("|")[6] === lines[recap]?.split("|")[2],
    );
  if (!hit || bar < 0) throw new Error("no hit or bar");
  const chocobo = (line: string) => {
    const f = line.split("|");
    [f[2], f[3]] = ["40000F01", "Qzボコ"];
    return f.join("|");
  };
  // From the last place to the first, so each index still points where it did.
  const inserts: [number, string][] = [
    [recap, chocobo(hit)],
    [bar, chocobo(lines[bar] ?? "")],
    [1, npc("40000F01", "Qzボコ", "10000001", "0")],
  ];
  for (const [index, line] of inserts.sort(([a], [b]) => b - a))
    lines.splice(index, 0, line);
  const report = buildReport([bytesOf(lines.join("\n"))]);
  const owned = (r: Report) =>
    r.windows.flatMap((w): (readonly [string, NpcOwner])[] => [
      ...w.enemyCasts.flatMap((c) =>
        c.owner ? [[c.source, c.owner] as const] : [],
      ),
      ...w.deaths.flatMap((d) =>
        [d.source, ...d.recap.map((e) => e.source)].flatMap((s) =>
          s.kind === "enemy" && s.owner ? [[s.name, s.owner] as const] : [],
        ),
      ),
    ]);
  const chocobos = (r: Report) => owned(r).filter(([, o]) => o.custom);
  expect(chocobos(report).length).toBe(2);
  expect(owned(report).length).toBeGreaterThan(2);
  const { text, decoded } = await roundTrip(
    sharePayload(report, { kind: "file" }, false),
  );
  expect(text).not.toContain("Qzボコ");
  expect(chocobos(decoded.report)).toEqual(
    chocobos(report).map(([, o]) => ["", o]),
  );
  // Eos and Demi-Bahamut have their name table rows, so their game names stay.
  expect(owned(decoded.report).filter(([, o]) => !o.custom)).toEqual(
    owned(report).filter(([, o]) => !o.custom),
  );
  const named = await roundTrip(sharePayload(report, { kind: "file" }, true));
  expect(owned(named.decoded.report)).toEqual(owned(report));
});

test("random logs share and decode exactly, and without names hold none of their names", async () => {
  let markers = 0;
  // Shares with names that hold a name a player typed for an NPC, and shares without names that hold a pet's.
  let typed = 0;
  let pets = 0;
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
        if (!names) expect(text, `seed ${seed}`).not.toContain("QzPet");
        if (names && text.includes("QzPet")) typed++;
        if (!names && text.includes('"Eos"')) pets++;
      }
  }
  expect(markers).toBeGreaterThan(100);
  expect(typed).toBeGreaterThan(10);
  expect(pets).toBeGreaterThan(10);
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
  expect(await failure(decodeShare(changed(4, 3), right))).toBe("newer-format");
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
    JSON.stringify({ ...good, format: 2, gameVersion: "7.3" }),
    JSON.stringify({ ...good, format: 2, gameVersion: "9.9" }),
    JSON.stringify({ ...good, format: 3, gameVersion: "7.4" }),
    JSON.stringify({ ...good, gameVersion: "7.4" }),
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

// Pages step through a pull's time (gauge ticks, axis labels), so a link with a pull lasting years would hang them.
test("a share with times beyond 30 days is refused as damaged", () => {
  const limit = 30 * 86_400_000;
  const set = (key: string, value: number) =>
    fileText.replace(new RegExp(`"${key}":-?[\\d.e+]+`), `"${key}":${value}`);
  for (const key of ["durationMs", "offsetMs", "at", "castMs", "recastMs"]) {
    expect(fileText).toMatch(new RegExp(`"${key}":`));
    expect(() => parsePayload(set(key, limit))).not.toThrow();
    expect(() => parsePayload(set(key, -limit))).not.toThrow();
    for (const bad of [limit + 1, -limit - 1, 1e15])
      expect(() => parsePayload(set(key, bad)), `${key} ${bad}`).toThrowError(
        expect.objectContaining({ kind: "damaged" }),
      );
  }
  const times = fileText.replace(/"times":\[[\d.]+/, `"times":[${limit + 1}`);
  expect(times).not.toBe(fileText);
  expect(() => parsePayload(times)).toThrowError(
    expect.objectContaining({ kind: "damaged" }),
  );
  // Window starts are clock times, not spans.
  expect(fileText).toMatch(/"startMs":\d{13}/);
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
    expect(decoded.pullNumber).toBeUndefined();
    expect(Object.keys(decoded.report.names).length > 0).toBe(f.names);
    const skills = decoded.report.windows.flatMap((w) =>
      w.rows.flatMap((r) => r.skills),
    );
    expect(skills.some((s) => s.mp.includes(undefined))).toBe(true);
  }
});

test("a share carries the game version only when its rules differ from 7.3, as format 2", async () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const of = (version: string) =>
    sharePayload(
      report,
      { kind: "file" },
      false,
      undefined,
      undefined,
      version,
    );
  for (const version of ["", "7.3", "other"]) {
    expect(of(version).format).toBe(1);
    expect("gameVersion" in of(version)).toBe(false);
  }
  const payload = of(" 7.5 ");
  expect(payload).toMatchObject({ format: 2, gameVersion: "7.5" });
  const { blob, key } = await encodeShare(payload);
  expect(blob[4]).toBe(2);
  expect(await decodeShare(blob, await importShareKey(key))).toStrictEqual(
    payload,
  );
  // The shared report itself is the one read from the log, whatever the version.
  expect(payload.report).toStrictEqual(of("").report);
  expect(shareEntry(payload).version).toBe("7.5");
  expect(shareEntry(of("")).version).toBe("");
});

// A format 2 blob made once and committed, like the format 1 ones above.
test("a committed format 2 share keeps decoding to the same report and game version", async () => {
  const blob = Uint8Array.from(atob(laterBlob.trim()), (c) => c.charCodeAt(0));
  const key = await importShareKey(laterKey.trim());
  expect(await sharePlaintext(blob, key)).toBe(laterText);
  const decoded = await decodeShare(blob, key);
  expect(decoded).toStrictEqual(parsePayload(laterText));
  expect(decoded).toMatchObject({ format: 2, gameVersion: "7.4" });
});

test("a share of a report made by an earlier analysis version records that version", () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  expect(sharePayload(report, { kind: "file" }, false).analysisVersion).toBe(
    ANALYSIS_VERSION,
  );
  expect(
    sharePayload(report, { kind: "file" }, false, ANALYSIS_VERSION - 1)
      .analysisVersion,
  ).toBe(ANALYSIS_VERSION - 1);
});

test("a pull share may carry the pull's number; a file share or a bad number is damaged", () => {
  const report = buildReport([new TextEncoder().encode(syntheticLog())]);
  const windowId = report.windows[0]?.windowId ?? 0;
  const pull = sharePayload(
    report,
    { kind: "window", windowId },
    false,
    undefined,
    3,
  );
  expect(pull.pullNumber).toBe(3);
  expect(parsePayload(payloadText(pull)).pullNumber).toBe(3);
  const file = sharePayload(report, { kind: "file" }, false);
  expect("pullNumber" in file).toBe(false);
  expect(parsePayload(payloadText(file)).pullNumber).toBeUndefined();
  const text = payloadText(pull);
  for (const bad of [0, -1, 1.5, "3", null])
    expect(() =>
      parsePayload(
        text.replace('"pullNumber":3', `"pullNumber":${JSON.stringify(bad)}`),
      ),
    ).toThrow(ShareError);
  const filed = JSON.parse(payloadText(file));
  expect(() =>
    parsePayload(JSON.stringify({ ...filed, pullNumber: 2 })),
  ).toThrow(ShareError);
});
