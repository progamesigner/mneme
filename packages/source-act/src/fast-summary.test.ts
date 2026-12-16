import { expect, test } from "vitest";
import { type LogItem, summarizeLog, type WindowParts } from "./fast-summary";
import type { JobWindowResult } from "./jobs";
import { validUtf8 } from "./lines";
import { logItems } from "./test-log";

const encoder = new TextEncoder();

// Mulberry32: a small seeded generator so failures reproduce.
function random(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(items: readonly T[]) => items[int(items.length)] as T;
  return { next, int, pick };
}
type Random = ReturnType<typeof random>;

// cyrb53 of the JSON (undefined kept apart from a missing key): a short, stable digest for the golden outputs.
function digest(value: unknown): string {
  // Keep the old golden outputs; full fast/general comparisons also cover direct heals and the bonus byte.
  const text = JSON.stringify(value, (key, v) =>
    key === "heals" || key === "bonusPercent"
      ? undefined
      : v === undefined
        ? "\u0000u"
        : v,
  );
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// 31 and A27 share a group, as embolden's two ids do; 312 has one of its own.
const groups = new Map([
  [0x31, "pair"],
  [0xa27, "pair"],
  [0x312, "litany"],
]);

// The reference: every line through the decoder, then the same trackers.
const general = (bytes: Uint8Array) =>
  unpack([...summarizeLog([bytes], groups, true)]);
const fast = (chunks: Iterable<Uint8Array>) =>
  unpack([...summarizeLog(chunks, groups)]);
// Per kind, in order, as the general pipelines once gave them; kept so the golden digests stay comparable.
function unpack(items: LogItem[]) {
  const windows = items.flatMap((i) => (i.type === "window" ? [i] : []));
  const parts = <K extends keyof WindowParts>(key: K) =>
    windows.flatMap((w) =>
      w[key] ? [w[key] as NonNullable<WindowParts[K]>] : [],
    );
  return {
    summary: items.flatMap(
      (
        i,
      ): (
        | { type: "result"; result: JobWindowResult }
        | Extract<LogItem, { type: "diagnostic" }>
      )[] =>
        i.type === "window"
          ? [{ type: "result", result: i.result }]
          : i.type === "diagnostic"
            ? [i]
            : [],
    ),
    uptime: parts("uptime"),
    deaths: items.flatMap((i) => (i.type === "death" ? [i.death] : [])),
    healing: parts("healing"),
    series: parts("series"),
    outcomes: items.flatMap((i) => (i.type === "outcome" ? [i.outcome] : [])),
    progress: parts("progress"),
    casts: parts("casts"),
    bars: parts("bars"),
    targetable: parts("targetable"),
    names: items.flatMap((i) => (i.type === "name" ? [i.name] : [])),
    revives: parts("revives"),
  };
}

function split(bytes: Uint8Array, r: Random): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let at = 0; at < bytes.length; ) {
    const size = 1 + r.int(r.next() < 0.5 ? 8 : 400);
    chunks.push(bytes.slice(at, at + size));
    at += size;
  }
  return chunks;
}

function time(r: Random, second: number): string {
  if (r.next() < 0.02) return r.pick(["2026-02-30T00:00:00Z", "x", ""]);
  const day = second >= 60 ? "14" : "13";
  const s = second % 60;
  const colon = () => (r.next() < 0.02 ? "-" : ":");
  const hour = r.next() < 0.02 ? "24" : "23";
  const hms = `${hour}${colon()}59${colon()}${String(s).padStart(2, "0")}`;
  const fraction = r.pick(["", ".1", ".12", ".1234567", ".123456789"]);
  const zone = r.pick([
    "+08:00",
    "+08:00",
    "Z",
    "-05:30",
    "+0800",
    "+08-00",
    "+24:00",
  ]);
  return `2026-12-${day}T${hms}${fraction}${zone}`;
}

const players = ["10000001", "10000002", "1000ABCD", "10FF0001"];
const others = ["40000001", "400000AA", "E0000000", "1", "0", "100000001"];

function actionLine(r: Random, at: string): string {
  const pairs: string[] = [];
  for (let i = 0; i < 8; i++) {
    pairs.push(
      r.pick([
        "0",
        "3",
        "750003",
        "5",
        "6",
        "1B",
        "2003",
        "4006",
        "103",
        "e",
        "4",
        "2004",
      ]),
      r.pick(["0", "4620000", "F678000", "1000100", "12344000", "ffffffff"]),
    );
  }
  const tail = Array<string>(30).fill("0");
  tail[0] = r.pick(["78754", "0", "", "1.5", "129484"]);
  tail[1] = r.pick(["129484", ""]);
  tail[20] = r.pick(["0000DB6E", "0000DB6E", "db6e", "", "x", "123456789"]);
  tail[21] = r.pick(["0", "0", "1", "2", "01", ""]);
  tail[22] = r.pick(["1", "1", "2", "0", "1234567890"]);
  tail[23] = r.pick(["", "0", "00000000", ...players, ...others, "G1"]);
  const fields = [
    r.pick([...players, ...players, ...others, "10000001x"]),
    r.pick(["Caster", "測試者", "名\xff字", "a\rb"]),
    r.pick(["7", "4A1", "123456789", ""]),
    "Ability",
    r.pick([...others, ...others, ...players]),
    "Target",
    ...pairs,
    ...tail,
    "checksum",
  ];
  if (r.next() < 0.03) fields.splice(r.int(fields.length), 1);
  if (r.next() < 0.03) fields.push("extra");
  return `${r.pick(["21", "22"])}|${at}|${fields.join("|")}`;
}

function statusLine(r: Random, at: string): string {
  const fields = [
    r.pick(["31", "A27", "312", "G1", "123456789", "94", "1A2"]),
    r.pick(["Buff", "神秘環", "名\xff字", "\ufeffB", ""]),
    r.pick([
      "15.00",
      "9.97",
      "NaN",
      "",
      "1.",
      "0015.50",
      "12345678901234567",
      "423.824039104342205",
      "0.30000000000000004441",
      "3",
    ]),
    r.pick([...players, ...others, "0000"]),
    r.pick(["S", ""]),
    r.pick([...players, ...players, ...others]),
    "T",
    r.pick(["00", "01", "0104", "", "x"]),
    "1",
    "1",
    "c",
  ];
  if (r.next() < 0.03) fields.splice(r.int(fields.length), 1);
  if (r.next() < 0.03) fields.push("extra");
  return `${r.pick(["26", "26", "30"])}|${at}|${fields.join("|")}`;
}

function line(r: Random, second: number): string {
  const at = time(r, second);
  const kind = r.next();
  if (kind < 0.04) return `01|${at}|${r.pick(["31F", "G"])}|zone|c`;
  if (kind < 0.16) {
    const flag = () => r.pick(["0", "1"]);
    return `260|${at}|${flag()}|${flag()}|${flag()}|${flag()}|c`;
  }
  if (kind < 0.22) {
    const id = r.pick([...players, ...others]);
    const job = r.pick(["0", "13", "18", "2B", "2C", "7F"]);
    // The name follows the job, so names change without another draw; "" is skipped.
    const name = job === "0" ? "" : job === "2B" || job === "13" ? "名" : "N";
    // Job 7F lines are 04 removals (same layout), which downtime reads for enemies; no extra draw.
    const kind = job === "7F" ? "04" : "03";
    return `${kind}|${at}|${id}|${name}|${job}|64|0000|FBF|W|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`;
  }
  if (kind < 0.26) {
    const ids = Array.from({ length: r.int(5) }, () =>
      r.pick([...players, ...players, ...others, "G"]),
    );
    return `11|${at}|${r.pick(["0", "4", "8", "x"])}|${[...ids, "c"].join("|")}`;
  }
  if (kind < 0.28) {
    const command = r.pick([
      "40000003",
      "40000002",
      "40000005",
      "4000000F",
      "4000000f",
      "8000000C",
      "40000003x",
    ]);
    const tail = r.pick(["00|00|00|00|c", "00|00|00|00|c", "00|c"]);
    return `33|${at}|${r.pick(["80030516", "8003"])}|${command}|${tail}`;
  }
  if (kind < 0.295) {
    // A cast bar from an enemy or a player; NaN casts and bad ids too.
    const cast = r.pick(["3.700", "0.000", "NaN", "12"]);
    return `20|${at}|${r.pick([...players, ...others, ...others, "G1"])}|S|${r.pick(["ABBA", "ABBA", "x"])}|A|${r.pick(players)}|T|${cast}|1|2|3|4|c`;
  }
  if (kind < 0.297)
    return `${r.pick(["00", "26", "251", "2", "21x"])}|${at}|x|y`;
  if (kind < 0.3 || kind >= 0.985) {
    // Targetable toggles, mostly on an enemy; bad toggles and ids too.
    const id = r.pick(["40000001", "40000001", "400000AA", ...players, "G1"]);
    return `34|${at}|${id}|N|${id}|N|${r.pick(["00", "01", "01", "2"])}|c`;
  }
  if (kind >= 0.33 && kind < 0.34) {
    // Raise and Transcendent, mostly on the player that dies most, so revives reach closed windows with a raiser.
    const effect = kind < 0.336 ? "94" : "1A2";
    const target = r.next() < 0.7 ? "10000001" : r.pick(players);
    return `26|${at}|${effect}|E|5.00|${r.pick(players)}|S|${target}|T|00|1|1|c`;
  }
  if (kind < 0.34) {
    const id = () => r.pick([...players, ...players, ...others, "G1"]);
    const tail = r.pick(["c", "c", "", "c|x"]);
    const dead = r.next() < 0.5 ? "10000001" : id();
    return `25|${at}|${dead}|${r.pick(["T", "名\xff字"])}|${id()}|S|${tail}`.replace(
      /\|$/,
      "",
    );
  }
  if (kind < 0.4) {
    const fields = [
      r.pick([...players, ...players, ...players, ...others]),
      "T",
      r.pick(["DoT", "HoT", "HoT", "Other", "HoTT"]),
      r.pick(["0", "4A1", "G"]),
      r.pick(["1A", "4386", "x", ""]),
      r.pick(["64934", "", "1.5"]),
      "129484",
      ...Array<string>(8).fill("0"),
      r.pick([...players, ...others]),
      r.pick(["S", "名\xff字"]),
      ...Array<string>(11).fill("0"),
      "c",
    ];
    if (r.next() < 0.05) fields.pop();
    return `24|${at}|${fields.join("|")}`;
  }
  if (kind < 0.48) {
    // A well-formed hit or heal on a player, so recaps have entries.
    const tail = Array<string>(30).fill("0");
    // 125000 and 129484 leave less room than one heal, so overheal is estimated.
    tail[0] = r.pick(["78754", "", "0", "125000", "129484", "129484"]);
    tail[1] = "129484";
    // Index 1 of 2 with a sequence the line before may share, so AoE lines join a cast.
    tail[20] = r.pick(["0000DB6E", "0000DB6F", "名"]);
    [tail[21], tail[22]] = r.pick([
      ["0", "1"],
      ["0", "1"],
      ["0", "2"],
      ["1", "2"],
    ]);
    const pair = r.pick([
      ["3", "4620000"],
      ["4", "1BE90000"],
      ["4", "1BE90000"],
      ["4", "1BE90100"],
      ["2004", "423F4000"],
      ["3", "1000100"],
    ]);
    const pairs = [...pair, ...Array<string>(14).fill("0")];
    // Enemies too, so windows have a main target for progress.
    const target = r.pick([
      "10000001",
      "10000001",
      ...players,
      "40000001",
      "400000AA",
    ]);
    return `${r.pick(["21", "22"])}|${at}|${r.pick([...players, ...players, ...others])}|S|ABD4|${r.pick(["Hit", "名\xff字"])}|${target}|T|${[...pairs, ...tail].join("|")}|c`;
  }
  if (kind < 0.55) return statusLine(r, at);
  return actionLine(r, at);
}

function log(r: Random): Uint8Array {
  const lines: string[] = [];
  const count = 20 + r.int(200);
  for (let i = 0; i < count; i++) {
    const next = line(r, Math.floor((i * 90) / count));
    lines.push(next);
    // The second target of a two-target action: same source and sequence, index 1.
    const parts = next.split("|");
    if (
      (parts[0] === "21" || parts[0] === "22") &&
      parts[45] === "0" &&
      parts[46] === "2" &&
      r.next() < 0.7
    ) {
      parts[45] = "1";
      parts[6] = r.pick(["40000001", "400000AA", "10000002"]);
      lines.push(parts.join("|"));
    }
    // A Raise is followed by the target getting up, as in real logs. One cast by 10000002 goes stale: the target
    // dies again first, so the revive after that has no raiser.
    const raise = next.split("|");
    if (raise[0] === "26" && raise[2] === "94" && raise[4] === "5.00") {
      if (raise[5] === "10000002")
        lines.push(`25|${raise[1]}|${raise[7]}|T|40000001|S|c`);
      lines.push(next.replace("|94|E|", "|1A2|E|"));
    }
    // A signal stamped as the end 260, as victories and fades follow it in real logs.
    const [kind, at, , game] = next.split("|");
    if (kind === "260" && game === "0" && r.next() < 0.6) {
      const command = r.pick(["40000003", "40000002", "40000005", "4000000F"]);
      lines.push(`33|${at}|80030516|${command}|00|00|00|00|c`);
    }
  }
  const eol = () => (r.next() < 0.5 ? "\r\n" : "\n");
  let text = lines.map((l) => l + eol()).join("");
  if (r.next() < 0.3) text = text.slice(0, -1);
  if (r.next() < 0.1) text = `﻿${text}`;
  const bytes = encoder.encode(text);
  // "\xff" stands for a byte that is not UTF-8.
  return bytes.map((b, i) =>
    b === 0xc3 && bytes[i + 1] === 0xbf && r.next() < 0.5 ? 0xff : b,
  );
}

test("summarizeLog yields what the general pipelines yield on random logs and splits", () => {
  let rows = 0;
  let zeroRows = 0;
  let uptimeRows = 0;
  let groupRows = 0;
  let deaths = 0;
  let late = 0;
  let recap = 0;
  let taken = 0;
  let healed = 0;
  let overhealed = 0;
  let hot = 0;
  let buckets = 0;
  const decided = { clear: 0, wipe: 0, unknown: 0 };
  let progressed = 0;
  let casts = 0;
  let joined = 0;
  let petCasts = 0;
  let barCount = 0;
  let toggles = 0;
  const lifecycle = { add: 0, death: 0, remove: 0 };
  let nameRows = 0;
  let revived = 0;
  let credited = 0;
  // Frozen outputs per seed (vitest snapshot): they stay the reference when the general pipelines go.
  const golden: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed);
    const bytes = log(r);
    const expected = general(bytes);
    for (const item of expected.summary)
      if (item.type === "result" && item.result.skills.status === "summary")
        for (const row of item.result.skills.summary.rows) {
          rows++;
          if (row.damage === 0) zeroRows++;
        }
    deaths += expected.deaths.filter((d) => d.windowId !== undefined).length;
    late += expected.deaths.filter((d) => d.afterEnd).length;
    for (const d of expected.deaths) recap += d.recap.length;
    for (const o of expected.outcomes) decided[o.outcome]++;
    progressed += expected.progress.length;
    for (const w of expected.bars) barCount += w.bars.length;
    for (const w of expected.targetable) {
      toggles += w.toggles.length;
      for (const e of w.lifecycle) lifecycle[e.kind]++;
    }
    nameRows += expected.names.length;
    for (const w of expected.revives)
      for (const v of w.revives) {
        revived++;
        if (v.raiser !== undefined) credited++;
      }
    for (const w of expected.casts)
      for (const c of w.casts) {
        casts++;
        if (c.targets > 1) joined++;
        if (c.pet) petCasts++;
      }
    for (const w of expected.series)
      for (const a of w.actors)
        buckets += a.buckets.filter((v) => v > 0).length;
    for (const w of expected.healing) {
      for (const row of w.rows) {
        const heals = w.heals.filter((h) => h.player === row.player);
        expect(heals.reduce((s, h) => s + h.amount, 0)).toBe(row.healing);
        expect(heals.reduce((s, h) => s + h.overheal, 0)).toBe(row.overheal);
      }
      hot += w.hot > 0 ? 1 : 0;
      for (const row of w.rows) {
        if (row.taken > 0) taken++;
        if (row.healing > 0) healed++;
        if (row.overheal > 0) overhealed++;
      }
    }
    for (const window of expected.uptime) {
      uptimeRows += window.rows.length;
      groupRows += window.groups.length;
    }
    const whole = fast([bytes]);
    expect(whole, `seed ${seed}`).toEqual(expected);
    expect(fast(split(bytes, r)), `seed ${seed}`).toEqual(whole);
    golden.push(`${seed} ${digest(whole)}`);
  }
  expect(golden).toMatchSnapshot();
  // The generator must reach the fast paths with credited damage and uptime, not just fallbacks.
  expect(rows).toBeGreaterThan(30);
  expect(uptimeRows).toBeGreaterThan(50);
  expect(zeroRows).toBeGreaterThan(20);
  expect(groupRows).toBeGreaterThan(50);
  expect(deaths).toBeGreaterThan(30);
  expect(late).toBeGreaterThan(5);
  expect(recap).toBeGreaterThan(15);
  expect(taken).toBeGreaterThan(10);
  expect(healed).toBeGreaterThan(50);
  expect(overhealed).toBeGreaterThan(20);
  expect(hot).toBeGreaterThan(2);
  expect(buckets).toBeGreaterThan(20);
  expect(decided.clear).toBeGreaterThan(20);
  expect(decided.wipe).toBeGreaterThan(20);
  expect(progressed).toBeGreaterThan(20);
  expect(casts).toBeGreaterThan(100);
  expect(joined).toBeGreaterThan(10);
  expect(petCasts).toBeGreaterThan(5);
  // 20 lines always go through the decoder, so a few windows with bars cover the routing.
  expect(barCount).toBeGreaterThan(10);
  expect(toggles).toBeGreaterThan(10);
  // Enemy deaths rarely land in closed windows here; targetable.test.ts covers them through summarizeLog.
  expect(lifecycle.add).toBeGreaterThan(10);
  expect(lifecycle.remove).toBeGreaterThan(0);
  expect(nameRows).toBeGreaterThan(100);
  expect(revived).toBeGreaterThan(20);
  expect(credited).toBeGreaterThan(10);
}, 30_000);

test("summarizeLog reads a 21 line on line 1 and an unterminated last line like the decoder", () => {
  const at = "2026-12-13T12:00:01.000+08:00";
  const hit = `21|${at}|10000001|A|7|B|40000001|C|3|10000|${Array(45).fill("0").join("|")}`;
  for (const text of [
    `260|${at}|1|1|1|1|c\n${hit}\n260|${at}|0|0|1|1|c`,
    `${hit}\n260|${at}|1|1|1|1|c\n${hit}`,
    `260|${at}|1|1|1|1|c\n${hit}\r`,
  ]) {
    const bytes = encoder.encode(text);
    expect(fast([bytes])).toEqual(general(bytes));
  }
});

test("validUtf8 agrees with a fatal TextDecoder", () => {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const r = random(7);
  const interesting = [
    0x00, 0x41, 0x7f, 0x80, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xa0, 0xed,
    0x9f, 0xef, 0xf0, 0x90, 0xf4, 0x8f, 0xf5, 0xff,
  ];
  for (let n = 0; n < 20000; n++) {
    const bytes = Uint8Array.from({ length: 1 + r.int(6) }, () =>
      r.next() < 0.7 ? r.pick(interesting) : r.int(256),
    );
    let valid = true;
    try {
      decoder.decode(bytes);
    } catch {
      valid = false;
    }
    expect(validUtf8(bytes, 0, bytes.length), bytes.join(",")).toBe(valid);
  }
});

test("summarizeLog keeps a recap like the decoder for odd 24 and heal lines before a death", () => {
  const at = "2026-12-13T12:00:01.000+08:00";
  const tick = (which: string, target = "10000001") =>
    `24|${at}|${target}|T|${which}|0|4386|64934|129484|${Array(8).fill("0").join("|")}|40000001|S|${Array(11).fill("0").join("|")}|c`;
  const heal = (value: string) =>
    `21|${at}|10000002|H|7|Cure|10000001|T|4|${value}|${Array(14).fill("0").join("|")}|500|1000|${Array(28).fill("0").join("|")}|c`;
  const text = [
    `260|${at}|1|1|1|1|c`,
    tick("HoTT"),
    tick("DoT"),
    tick("HoT", "40000001"),
    tick("Ho"),
    heal("1BE90100"),
    heal("1BE94000"),
    `25|${at}|10000001|T|40000001|S|c`,
  ].join("\n");
  const bytes = encoder.encode(text);
  const expected = general(bytes);
  expect(expected.deaths[0]?.recap.map((e) => e.kind)).toEqual([
    "dot",
    "action",
    "action",
  ]);
  expect(fast([bytes])).toEqual(expected);
});

test("lines just after midnight count like any other, through the decoder or straight from bytes", () => {
  const at = (day: number, time: string) => `2026-12-${day}T${time}+08:00`;
  // One damage effect on an enemy; target count 1 (tail field 22).
  const hit = (stamp: string, amount: number) => {
    const pairs = ["3", (amount << 16).toString(16), ...Array(14).fill("0")];
    const tail = Array<string>(30).fill("0");
    tail[22] = "1";
    return `21|${stamp}|10000001|A|7|B|40000001|C|${[...pairs, ...tail].join("|")}|c`;
  };
  const tick = (stamp: string) =>
    `24|${stamp}|10000001|T|DoT|0|64|1|2|0|0|||1|2|3|4|40000001|S|0|1|1|1|1|||1|2|3|4|c`;
  const gain = (stamp: string) =>
    `26|${stamp}|31|Buff|30.00|10000002|S|10000001|P|00|1|1|c`;
  const items = logItems([
    `260|${at(13, "23:59:58.000")}|1|1|1|1|c`,
    hit(at(13, "23:59:59.000"), 100),
    hit(at(14, "00:00:01.000"), 20),
    tick(at(14, "00:00:01.500")),
    gain(at(14, "00:00:02.000")),
    hit(at(14, "00:00:03.000"), 3),
    `260|${at(14, "00:00:05.000")}|0|0|1|1|c`,
  ]);
  const window = items.find((i) => i.type === "window");
  if (window?.type !== "window" || window.result.skills.status !== "summary")
    throw Error("no summary");
  expect(window.result.skills.summary.damage).toBe(123);
  expect(window.healing?.rows[0]?.taken).toBe(0x64);
  expect(window.uptime?.rows.map((r) => r.uptimeMs)).toEqual([3000]);
});
