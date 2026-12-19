import { expect, test } from "vitest";
import { type LogItem, summarizeLog, type WindowParts } from "./fast-summary";
import type { JobWindowResult } from "./jobs";
import { validUtf8 } from "./lines";
import { random, randomLog, split } from "./random-log";
import { logItems } from "./test-log";

const encoder = new TextEncoder();

// cyrb53 of the JSON (undefined kept apart from a missing key): a short, stable digest for the golden outputs.
function digest(value: unknown): string {
  // Heals and bonusPercent stay out of the digest; the fast/general comparisons check them directly.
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
// Items grouped by kind in stream order, so the golden digests stay stable.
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
  // Frozen digest per seed (vitest snapshot), to catch any change in summarizeLog output.
  const golden: string[] = [];
  for (let seed = 1; seed <= 300; seed++) {
    const r = random(seed);
    const bytes = randomLog(r);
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
