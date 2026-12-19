// Random ACT logs for tests: mostly well-formed lines of every kind summarizeLog reads, with broken fields, times,
// encodings and line ends mixed in. A seed gives the same log every time.

const encoder = new TextEncoder();

// Mulberry32: a small seeded generator so failures reproduce.
export function random(seed: number) {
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
export type Random = ReturnType<typeof random>;

export function split(bytes: Uint8Array, r: Random): Uint8Array[] {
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

// NPCs players own, added by the log's second and third lines: a chocobo companion, whose name its owner typed
// (BNpcNameID 0), and a pet named by the game's name table.
const CHOCOBO = "40000F01";
const PET = "40000F02";
// Where a line kind gives its source id and name (LogGuide layouts); the target id is at 6 after a source at 2, else
// at 2.
const SOURCE_FIELD: Readonly<Record<string, number>> = {
  "20": 2,
  "21": 2,
  "22": 2,
  "24": 17,
  "25": 4,
};

// Each hit, heal, tick, death or cast bar on a player again with a pet as its source, so reports name pets.
// It draws nothing, so the log's other lines stay as they were.
function petCopy(line: string, i: number, chocobo: string) {
  const parts = line.split("|");
  const at = SOURCE_FIELD[parts[0] ?? ""];
  const target = at === 2 ? 6 : 2;
  if (at === undefined || !parts[target]?.startsWith("10")) return undefined;
  const pet = i % 2 ? CHOCOBO : PET;
  parts[at] = pet;
  parts[at + 1] = pet === PET ? "Eos" : chocobo;
  return parts.join("|");
}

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

export function randomLog(r: Random): Uint8Array {
  const lines: string[] = [];
  const count = 20 + r.int(200);
  // The chocobo's name follows the log's length, so choosing it draws nothing.
  const chocobo = count % 2 ? "Boco" : "名\xff字";
  for (let i = 0; i < count; i++) {
    const next = line(r, Math.floor((i * 90) / count));
    lines.push(next);
    if (i === 0)
      for (const [id, name, owner, nameId] of [
        [CHOCOBO, chocobo, "10000002", "0"],
        [PET, "Eos", "10000001", "1398"],
      ] as const)
        lines.push(
          `03|2026-12-13T23:59:00.000+08:00|${id}|${name}|00|64|${owner}|FBF|W|${nameId}|952|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`,
        );
    const copy = petCopy(next, i, chocobo);
    if (copy) lines.push(copy);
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
