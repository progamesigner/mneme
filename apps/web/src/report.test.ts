import { expect, test } from "vitest";
import {
  cooldownUses,
  deadSpans,
  defensiveUses,
  mergeSpans,
} from "./cooldowns";
import { badWeaves, estimateGcdMs, gcdIdle } from "./gcd";
import { playerAdvice } from "./personal";
import {
  buildReport,
  type DeathReport,
  groupFiles,
  groupWindows,
  type RecapReport,
  type Report,
  type ReportRow,
  type SkillRow,
  type WindowReport,
} from "./report";
import { mitigationNames, personalStatuses } from "./statuses";
import {
  binSeries,
  cursorInfo,
  killingBlow,
  mergeCasts,
  rangeStats,
  statusesAt,
  timelineGaps,
  windowEvents,
  windowPhases,
} from "./timeline";

const encoder = new TextEncoder();
const T = (s: number, ms = 0) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}0000+08:00`;
const combatant = (id: string, job: number) =>
  `03|${T(0)}|${id}|Name|${job.toString(16)}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
// LogGuide line 21: ids, names, 8 flag/value pairs, 30 other fields; damage < 0x10000.
const hit = (s: number, src: string, damage: number, ms = 0) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = "00";
  const pairs = ["3", `${damage.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${T(s, ms)}|${src}|Caster|7|Ability|40001299|Target|${[...pairs, ...tail].join("|")}|c\n`;
};
const chunks = (text: string, size = 7) => {
  const bytes = encoder.encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size)
    out.push(bytes.subarray(i, i + size));
  return out;
};

const log = [
  combatant("10000001", 0x18),
  combatant("10000002", 0x15),
  combat(1, true),
  hit(2, "10000002", 3000),
  hit(3, "10000001", 1000),
  hit(5, "10000002", 1000, 400), // 400 ms after the end, inside the 500 ms grace
  combat(5, false),
  combat(7, true),
  combat(8, false),
  combat(9, true),
  hit(10, "10000001", 2000),
  combat(11, false),
].join("");

test("each window lists anonymous players with job abbreviation, share and DPS", () => {
  const report = buildReport(chunks(log));
  expect(report.windows.map((w) => w.status)).toEqual([
    "summary",
    "no-skill-data",
    "summary",
  ]);
  const [first, , third] = report.windows;
  expect(first?.durationMs).toBe(4000);
  expect(first?.damage).toBe(5000);
  expect(first?.dps).toBe(1250);
  expect(first?.rows).toEqual([
    {
      player: 1,
      abbreviation: "WAR",
      level: 100,
      damage: 4000,
      dps: 1000,
      share: 0.8,
      buffs: [],
      mergedBuffs: [],
      effects: [],
      taken: 0,
      healing: 0,
      overheal: 0,
      heals: [],
      external: 0,
      given: 0,
      single: 0,
      statusEvents: [],
      cancels: [],
      skills: [
        {
          actionId: 7,
          name: "Ability",
          pet: false,
          casts: 2,
          damage: 4000,
          heal: 0,
          times: [1000, 4400],
          starts: [1000, 4400],
          castMs: [0, 0],
          combo: [false, false],
          hit: [true, true],
          bonusPercent: [0, 0],
          mp: [0, 0],
          enemies: [["40001299"], ["40001299"]],
          kind: "other",
          recastMs: undefined,
          charges: undefined,
          gcdMs: undefined,
          group: undefined,
          levelCap: false,
        },
      ],
    },
    {
      player: 2,
      abbreviation: "WHM",
      level: 100,
      damage: 1000,
      dps: 250,
      share: 0.2,
      buffs: [],
      mergedBuffs: [],
      effects: [],
      taken: 0,
      healing: 0,
      overheal: 0,
      heals: [],
      external: 0,
      given: 0,
      single: 0,
      statusEvents: [],
      cancels: [],
      skills: [
        {
          actionId: 7,
          name: "Ability",
          pet: false,
          casts: 1,
          damage: 1000,
          heal: 0,
          times: [2000],
          starts: [2000],
          castMs: [0],
          combo: [false],
          hit: [true],
          bonusPercent: [0],
          mp: [0],
          enemies: [["40001299"]],
          kind: "other",
          recastMs: undefined,
          charges: undefined,
          gcdMs: undefined,
          group: undefined,
          levelCap: false,
        },
      ],
    },
  ]);
  // Numbers follow first appearance in the file, so the same player keeps one number.
  expect(third?.rows.map((r) => [r.player, r.abbreviation])).toEqual([
    [2, "WHM"],
  ]);
  expect(report.diagnostics).toBe(0);
});

test("the report and its rows are frozen, and the same input gives the same report", () => {
  const report = buildReport(chunks(log));
  expect(Object.isFrozen(report)).toBe(true);
  expect(Object.isFrozen(report.windows)).toBe(true);
  expect(report.windows.every(Object.isFrozen)).toBe(true);
  expect(report.windows.every((w) => w.rows.every(Object.isFrozen))).toBe(true);
  expect(buildReport(chunks(log, 4097))).toEqual(report);
});

test("a log without windows gives an empty report, and a cut-off window is invalid", () => {
  expect(buildReport(chunks(combatant("10000001", 0x18))).windows).toEqual([]);
  const open = buildReport(chunks(combat(1, true) + hit(2, "10000001", 10)));
  expect(open.windows.map((w) => [w.status, w.rows.length])).toEqual([
    ["invalid", 0],
  ]);
});

const status = (
  kind: "26" | "30",
  s: number,
  eff: string,
  tgt: string,
  name: string,
) =>
  `${kind}|${T(s)}|${eff}|${name}|${kind === "26" ? "20.00" : "0.00"}|10000003|S|${tgt}|T|00|1|1|c\n`;

test("party buffs become columns in cactbot order; every status is listed per player", () => {
  const report = buildReport(
    chunks(
      [
        combatant("10000001", 0x18),
        combatant("10000002", 0x1e),
        status("26", 0, "31", "10000001", "Food"),
        combat(1, true),
        status("26", 1, "A27", "10000001", "Circle"),
        status("26", 1, "4D7", "10000002", "Embolden"),
        status("26", 2, "511", "10000001", "Embolden"),
        status("30", 3, "511", "10000001", "Embolden"),
        status("26", 1, "8D", "40000001", "Voice"),
        hit(2, "10000001", 1000),
        hit(2, "10000002", 1000),
        combat(5, false),
      ].join(""),
    ),
  );
  const [w] = report.windows;
  expect(w?.partyBuffs).toEqual([
    { effectId: 0x511, name: "Embolden（511）" },
    { effectId: 0x4d7, name: "Embolden（4D7）" },
    { effectId: 0xa27, name: "Circle" },
  ]);
  expect(w?.rows.map((r) => r.buffs)).toEqual([
    [0.25, 0, 1],
    [0, 1, 0],
  ]);
  // Merged by default: embolden's two ids are one column, named after its first.
  expect(w?.mergedBuffs).toEqual([
    { group: "embolden", name: "Embolden" },
    { group: "arcaneCircle", name: "Circle" },
  ]);
  expect(w?.rows.map((r) => r.mergedBuffs)).toEqual([
    [0.25, 1],
    [1, 0],
  ]);
  // Bands per merged column: embolden on anyone from 1 s (4D7, 30 s duration) clipped to the window end.
  expect(w?.buffBands).toEqual([
    { name: "Embolden", spans: [[0, 4000]] },
    { name: "Circle", spans: [[0, 4000]] },
  ]);
  expect(w?.rows[0]?.effects).toEqual([
    {
      effectId: 0x31,
      name: "Food",
      share: 1,
      party: false,
      spans: [[0, 4000]],
    },
    {
      effectId: 0xa27,
      name: "Circle",
      share: 1,
      party: true,
      spans: [[0, 4000]],
      own: [],
    },
    {
      effectId: 0x511,
      name: "Embolden",
      share: 0.25,
      party: true,
      spans: [[1000, 2000]],
      own: [],
    },
  ]);
});

test("party members without damage are listed with 0 DPS and their buff uptime", () => {
  const report = buildReport(
    chunks(
      [
        combatant("10000003", 0x18),
        `11|${T(0)}|3|10000001|10000002|10000003|c\n`,
        combat(1, true),
        status("26", 1, "A27", "10000003", "Circle"),
        hit(2, "10000001", 1000),
        combat(5, false),
      ].join(""),
    ),
  );
  const [w] = report.windows;
  expect(
    w?.rows.map((r) => [
      r.player,
      r.abbreviation,
      r.damage,
      r.dps,
      r.share,
      r.mergedBuffs,
    ]),
  ).toEqual([
    [1, "unknown", 1000, 250, 1, [0]],
    [2, "unknown", 0, 0, 0, [0]],
    [3, "WHM", 0, 0, 0, [1]],
  ]);
  expect(w?.dps).toBe(250);
});

const death = (s: number, target: string, source: string, name = "Boss") =>
  `25|${T(s)}|${target}|Name|${source}|${name}|c\n`;

test("deaths are listed per window with anonymous players, including those just after the end", () => {
  const report = buildReport(
    chunks(
      [
        combat(1, true),
        hit(2, "10000002", 3000),
        death(3, "10000001", "40001299"),
        death(3, "40001299", "10000002"),
        combat(5, false),
        // A wipe's deaths come after the end line; this one is 3 s later.
        death(8, "10000002", "E0000000", ""),
        death(8, "10000003", "10000002"),
        combat(20, true),
        hit(21, "10000003", 10),
        combat(22, false),
      ].join(""),
    ),
  );
  const [first, second] = report.windows;
  expect(first?.deaths).toEqual([
    {
      player: 3,
      offsetMs: 2000,
      source: { kind: "enemy", name: "Boss" },
      afterEnd: false,
      recap: [],
    },
    {
      player: 1,
      offsetMs: 7000,
      source: { kind: "none" },
      afterEnd: true,
      recap: [],
    },
    {
      player: 2,
      offsetMs: 7000,
      source: { kind: "player", player: 1 },
      afterEnd: true,
      recap: [],
    },
  ]);
  expect(second?.deaths).toEqual([]);
  // Damage rows keep their numbers; players seen only in deaths are numbered after them.
  expect(first?.rows.map((r) => r.player)).toEqual([1]);
  expect(second?.rows.map((r) => r.player)).toEqual([2]);
});

test("windows list revives with the raiser's number and the Raise time", () => {
  const status = (s: number, effect: string, source: string, target: string) =>
    `26|${T(s)}|${effect}|E|5.00|${source}|S|${target}|P|00|1|1|c\n`;
  const report = buildReport(
    chunks(
      [
        combat(1, true),
        hit(2, "10000002", 3000),
        death(3, "10000001", "40001299"),
        status(4, "94", "10000002", "10000001"),
        status(6, "1A2", "E0000000", "10000001"),
        death(7, "10000002", "40001299"),
        status(8, "1A2", "E0000000", "10000002"),
        combat(9, false),
      ].join(""),
    ),
  );
  expect(report.windows[0]?.revives).toEqual([
    { player: 2, offsetMs: 5000, raiser: 1, raiseOffsetMs: 3000 },
    { player: 1, offsetMs: 7000, raiser: undefined, raiseOffsetMs: undefined },
  ]);
});

test("each death lists what hit or healed the player before it, sources anonymized", () => {
  const onPlayer = (
    s: number,
    src: string,
    flags: string,
    value: string,
    hp: string,
  ) => {
    const tail = Array<string>(30).fill("0");
    [tail[0], tail[1]] = [hp, "100000"];
    tail[22] = "1";
    const pairs = [flags, value, ...Array(14).fill("0")];
    return `21|${T(s)}|${src}|Caster|ABD4|Strike|10000001|Name|${[...pairs, ...tail].join("|")}|c\n`;
  };
  const report = buildReport(
    chunks(
      [
        combat(1, true),
        hit(2, "10000002", 3000),
        onPlayer(3, "10000002", "4", "1BE90000", "50000"),
        onPlayer(4, "40001299", "3", "C3500000", "57145"),
        death(7, "10000001", "40001299"),
        combat(9, false),
      ].join(""),
    ),
  );
  expect(report.windows[0]?.deaths[0]?.recap).toEqual([
    {
      offsetMs: -4000,
      kind: "action",
      actionId: 43988,
      name: "Strike",
      source: { kind: "player", player: 1 },
      damage: 0,
      heal: 7145,
      hp: 50000,
      maxHp: 100000,
    },
    {
      offsetMs: -3000,
      kind: "action",
      actionId: 43988,
      name: "Strike",
      source: { kind: "enemy", name: "Caster" },
      damage: 50000,
      heal: 0,
      hp: 57145,
      maxHp: 100000,
    },
  ]);
});

test("sources and cast bars of NPCs a player owns carry the owner's number and whether the name is custom", () => {
  const npc = (
    s: number,
    id: string,
    name: string,
    owner: string,
    nameId: string,
  ) =>
    `03|${T(s)}|${id}|${name}|00|64|${owner}|FBF|World|${nameId}|952|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
  const onPlayer = (s: number, src: string, name: string) => {
    const tail = Array<string>(30).fill("0");
    [tail[0], tail[1]] = ["50000", "100000"];
    tail[22] = "1";
    const pairs = ["4", "1BE90000", ...Array(14).fill("0")];
    return `21|${T(s)}|${src}|${name}|ABD4|Strike|10000001|Name|${[...pairs, ...tail].join("|")}|c\n`;
  };
  const bar = (s: number, source: string, name: string) =>
    `20|${T(s)}|${source}|${name}|ABBA|大技|10000001|T|3.700|0|0|0|0|c\n`;
  const report = buildReport(
    chunks(
      [
        npc(0, "40000020", "Choco", "10000002", "0"),
        npc(0, "40000021", "Eos", "10000002", "1398"),
        combat(1, true),
        hit(2, "10000001", 3000),
        hit(2, "10000002", 3000),
        onPlayer(3, "40000020", "Choco"),
        onPlayer(3, "40000021", "Eos"),
        bar(3, "40000020", "Choco"),
        // The id comes back as an NPC no player owns.
        npc(4, "40000020", "Wolf", "0000", "0"),
        onPlayer(4, "40000020", "Wolf"),
        bar(4, "40000020", "Wolf"),
        death(5, "10000001", "40000021", "Eos"),
        combat(6, false),
      ].join(""),
    ),
  );
  const [window] = report.windows;
  const [dead] = window?.deaths ?? [];
  const chocobo = { player: 2, custom: true };
  expect(dead?.source).toStrictEqual({
    kind: "enemy",
    name: "Eos",
    owner: { player: 2, custom: false },
  });
  expect(dead?.recap.map((e) => e.source)).toStrictEqual([
    { kind: "enemy", name: "Choco", owner: chocobo },
    { kind: "enemy", name: "Eos", owner: { player: 2, custom: false } },
    { kind: "enemy", name: "Wolf" },
  ]);
  expect(
    window?.enemyCasts.map(({ source, owner }) => ({ source, owner })),
  ).toStrictEqual([
    { source: "Choco", owner: chocobo },
    { source: "Wolf", owner: undefined },
  ]);
  expect("owner" in (window?.enemyCasts[1] ?? {})).toBe(false);
});

test("rows carry damage taken and direct healing; the window carries HoT ticks", () => {
  const on = (
    s: number,
    src: string,
    target: string,
    flags: string,
    value: string,
    hp = "0",
  ) => {
    const tail = Array<string>(30).fill("0");
    tail[0] = hp;
    tail[1] = "100000";
    tail[22] = "1";
    const pairs = [flags, value, ...Array(14).fill("0")];
    return `21|${T(s)}|${src}|Caster|7|A|${target}|Name|${[...pairs, ...tail].join("|")}|c\n`;
  };
  const tick = (s: number, which: string, amount: number) =>
    `24|${T(s)}|10000002|T|${which}|0|${amount.toString(16)}|1|2|0|0|||1|2|3|4|10000001|S|0|1|1|1|1|||1|2|3|4|c\n`;
  const report = buildReport(
    chunks(
      [
        combat(1, true),
        hit(2, "10000001", 3000),
        hit(2, "10000002", 1000),
        on(3, "40001299", "10000002", "3", "C3500000"),
        on(3, "10000001", "10000002", "4", "1BE90000", "95000"),
        tick(4, "DoT", 0x30),
        tick(4, "HoT", 0x500),
        combat(9, false),
      ].join(""),
    ),
  );
  const [w] = report.windows;
  expect(
    w?.rows.map((r) => [r.player, r.taken, r.healing, r.overheal]),
  ).toEqual([
    [1, 0, 7145, 2145],
    [2, 50000 + 0x30, 0, 0],
  ]);
  expect(w?.rows[0]?.heals).toEqual([
    {
      offsetMs: 2000,
      actionId: 7,
      target: 2,
      pet: false,
      amount: 7145,
      overheal: 2145,
      hpKnown: true,
    },
  ]);
  expect(Object.isFrozen(w?.rows[0]?.heals[0])).toBe(true);
  expect(w?.hot).toBe(0x500);
});

test("each summarized window has per-second damage per player and for the team", () => {
  const report = buildReport(chunks(log));
  // Window 1 runs 1 s to 5 s; the hit 400 ms after the end lands in the last bucket.
  expect(report.windows[0]?.series).toEqual({
    bucketMs: 1000,
    total: [0, 3000, 1000, 1000],
    players: [
      { player: 1, buckets: [0, 3000, 0, 1000] },
      { player: 2, buckets: [0, 0, 1000, 0] },
    ],
  });
  expect(report.windows[1]?.series).toBeUndefined();
});

test("binSeries merges buckets into at most maxBars bars of DPS; a short last bar uses its own length", () => {
  const buckets = [1000, 2000, 3000, 4000, 5000, 6000, 7000];
  expect(binSeries(buckets, 1000, 6500, 3)).toEqual({
    binMs: 3000,
    dps: [2000, 5000, 7000 / 0.5],
  });
  expect(binSeries(buckets, 1000, 6500, 10)).toEqual({
    binMs: 1000,
    dps: [1000, 2000, 3000, 4000, 5000, 6000, 7000 / 0.5],
  });
});

test("windows carry their zone, visit and outcome from 33 signals", () => {
  const zone = (s: number, id: string, name: string) =>
    `01|${T(s)}|${id}|${name}|c\n`;
  const signal = (s: number, command: string) =>
    `33|${T(s, 300)}|80030516|${command}|00|00|00|00|c\n`;
  const report = buildReport(
    chunks(
      [
        zone(0, "516", "Arena"),
        combat(1, true),
        hit(2, "10000001", 1000),
        signal(3, "40000005"),
        combat(3, false),
        combat(4, true),
        hit(5, "10000001", 1000),
        signal(6, "40000003"),
        combat(6, false),
        zone(7, "1B0", "Field"),
        combat(8, true),
        combat(9, false),
      ].join(""),
    ),
  );
  expect(
    report.windows.map((w) => [w.windowId, w.zone?.name, w.visit, w.outcome]),
  ).toEqual([
    [2, "Arena", 1, "wipe"],
    [6, "Arena", 1, "clear"],
    [11, "Field", 10, "unknown"],
  ]);
});

test("groupWindows puts consecutive windows of one visit together and counts outcomes", () => {
  const w = (
    windowId: number,
    visit: number,
    outcome: string,
    startMs = windowId,
  ) =>
    ({
      windowId,
      visit,
      outcome,
      startMs,
      zone: visit ? { id: visit, name: `Z${visit}` } : undefined,
    }) as unknown as WindowReport;
  const groups = groupWindows([
    w(2, 1, "wipe"),
    w(6, 1, "clear"),
    w(9, 1, "wipe"),
    w(11, 10, "unknown"),
    w(15, 0, "unknown"),
  ]);
  expect(
    groups.map((g) => [
      g.visit,
      g.zone?.name,
      g.startMs,
      g.windows.map((x) => x.windowId),
      g.clears,
      g.wipes,
    ]),
  ).toEqual([
    [1, "Z1", 2, [2, 6, 9], 1, 2],
    [10, "Z10", 11, [11], 0, 0],
    [0, undefined, 15, [15], 0, 0],
  ]);
});

test("summarized windows carry the main target's remaining HP; groups keep the best wipe", () => {
  const on = (s: number, target: string, name: string, hp: number) => {
    const tail = Array<string>(30).fill("0");
    tail[0] = String(hp);
    tail[1] = "1000";
    tail[22] = "1";
    const pairs = ["3", "10000", ...Array(14).fill("0")];
    return `21|${T(s)}|10000001|P|7|A|${target}|${name}|${[...pairs, ...tail].join("|")}|c\n`;
  };
  const report = buildReport(
    chunks(
      [
        combat(1, true),
        on(2, "40000010", "Boss", 900),
        on(3, "40000010", "Boss", 250),
        combat(4, false),
        combat(5, true),
        combat(6, false),
      ].join(""),
    ),
  );
  expect(report.windows[0]?.progress).toEqual({
    name: "Boss",
    hp: 250,
    maxHp: 1000,
    curve: [1000, 900, 250],
  });
  expect(report.windows[1]?.progress).toBeUndefined();
  const w = (outcome: string, hp?: number) =>
    ({
      visit: 1,
      zone: undefined,
      startMs: 0,
      outcome,
      progress: hp === undefined ? undefined : { name: "B", hp, maxHp: 100 },
    }) as unknown as WindowReport;
  const [g] = groupWindows([
    w("wipe", 40),
    w("wipe", 12),
    w("clear", 1),
    w("unknown", 5),
    w("wipe"),
  ]);
  expect(g?.bestWipe).toBe(0.12);
  expect(groupWindows([w("clear", 1)])[0]?.bestWipe).toBeUndefined();
});

test("files share player numbers when given the same map", () => {
  const players = new Map<number, number>();
  const second = [
    combat(1, true),
    hit(2, "10000003", 500),
    hit(3, "10000001", 500),
    combat(4, false),
  ].join("");
  buildReport(chunks(log), players);
  const report = buildReport(chunks(second), players);
  expect(report.windows[0]?.rows.map((r) => r.player)).toEqual([3, 2]);
  expect([...players]).toEqual([
    [0x10000002, 1],
    [0x10000001, 2],
    [0x10000003, 3],
  ]);
  expect(
    buildReport(chunks(second)).windows[0]?.rows.map((r) => r.player),
  ).toEqual([1, 2]);
});

test("groupFiles groups each file's windows apart and orders groups by start time", () => {
  const w = (windowId: number, visit: number, startMs: number) =>
    ({
      windowId,
      visit,
      startMs,
      outcome: "unknown",
      zone: undefined,
    }) as unknown as WindowReport;
  const later = {
    windows: [w(3, 1, 500), w(8, 1, 600)],
    diagnostics: 0,
    names: {},
  };
  const earlier = {
    windows: [w(3, 1, 100), w(9, 5, 900)],
    diagnostics: 0,
    names: {},
  };
  const groups = groupFiles([later, undefined, earlier]);
  expect(
    groups.map((g) =>
      g.windows.map((x) => [x.key, x.file, x.index, x.windowId, x.startMs]),
    ),
  ).toEqual([
    [["2:3", 2, 1, 3, 100]],
    [
      ["0:3", 0, 1, 3, 500],
      ["0:8", 0, 2, 8, 600],
    ],
    [["2:9", 2, 2, 9, 900]],
  ]);
  // The same report gives the same window objects, so per-window memos survive progress updates.
  const again = groupFiles([later, undefined, earlier]);
  expect(again[1]?.windows[0]).toBe(groups[1]?.windows[0]);
  expect(groupFiles([earlier])[0]?.windows[0]).not.toBe(groups[0]?.windows[0]);
});

test("rows list damage and casts per skill, summing to the row's damage", () => {
  const report = buildReport(chunks(log));
  const [first] = report.windows;
  expect(first?.rows.find((r) => r.player === 1)?.skills).toEqual([
    {
      actionId: 7,
      name: "Ability",
      pet: false,
      casts: 2,
      damage: 4000,
      heal: 0,
      times: [1000, 4400],
      starts: [1000, 4400],
      castMs: [0, 0],
      combo: [false, false],
      hit: [true, true],
      bonusPercent: [0, 0],
      mp: [0, 0],
      enemies: [["40001299"], ["40001299"]],
      kind: "other",
      recastMs: undefined,
      charges: undefined,
      gcdMs: undefined,
      group: undefined,
      levelCap: false,
    },
  ]);
  for (const w of report.windows)
    for (const row of w.rows)
      expect(row.skills.reduce((sum, s) => sum + s.damage, 0)).toBe(row.damage);
});

test("skill rows say whether the action is a GCD or an ability and give its base recast", () => {
  const as = (line: string, id: number, name: string) =>
    line.replace("|7|Ability|", `|${id.toString(16)}|${name}|`);
  const report = buildReport(
    chunks(
      [
        combatant("10000001", 0x18),
        combat(1, true),
        as(hit(2, "10000001", 100), 25859, "Glare III"),
        as(hit(3, "10000001", 100), 3570, "Tetragrammaton"),
        hit(4, "10000001", 100),
        combat(5, false),
      ].join(""),
    ),
  );
  const skills = report.windows[0]?.rows[0]?.skills ?? [];
  expect(
    skills.map((k) => [k.actionId, k.kind, k.recastMs, k.charges]),
  ).toEqual([
    [7, "other", undefined, undefined],
    [3570, "ogcd", 60000, 2],
    [25859, "gcd", 2500, 0],
  ]);
});

test("windows list enemies' cast bars from the window start; players' bars are left out", () => {
  const bar = (s: number, source: string, cast: string) =>
    `20|${T(s)}|${source}|Boss|ABBA|大技|10000001|T|${cast}|0|0|0|0|c\n`;
  const report = buildReport(
    chunks(
      combat(1, true) +
        bar(2, "40000010", "3.700") +
        bar(3, "10000001", "2.500") +
        bar(4, "40000010", "NaN") +
        hit(4, "10000001", 100) +
        combat(6, false),
    ),
  );
  expect(report.windows[0]?.enemyCasts).toEqual([
    {
      offsetMs: 1000,
      source: "Boss",
      actionId: 43962,
      action: "大技",
      castMs: 3700,
    },
    {
      offsetMs: 3000,
      source: "Boss",
      actionId: 43962,
      action: "大技",
      castMs: undefined,
    },
  ]);
});

test("rows list the player's own cancelled casts with the cast time lost; other sources are left out", () => {
  const bar = (s: number, source: string, ms = 0) =>
    `20|${T(s, ms)}|${source}|P|5EF8|注藥III|40001299|T|3.000|0|0|0|0|c\n`;
  const cancel = (s: number, source: string, ms = 0) =>
    `23|${T(s, ms)}|${source}|P|5EF8|注藥III|Cancelled|c\n`;
  const text =
    combatant("10000001", 0x18) +
    combat(1, true) +
    bar(2, "10000001") +
    cancel(3, "10000001", 200) +
    bar(3, "40000010") +
    cancel(4, "40000010") +
    hit(4, "10000001", 100) +
    combat(6, false);
  const same = buildReport(chunks(text));
  expect(same.windows[0]?.rows[0]?.cancels).toEqual([
    { offsetMs: 2200, actionId: 0x5ef8, name: "注藥III", missedMs: 1200 },
  ]);
  expect(buildReport(chunks(text, 5)).windows[0]?.rows[0]?.cancels).toEqual(
    same.windows[0]?.rows[0]?.cancels,
  );
});

test("mergeCasts joins one source's same action started within 500 ms", () => {
  const c = (offsetMs: number, action = "A", source = "Boss") => ({
    offsetMs,
    source,
    actionId: 1,
    action,
    castMs: 3000,
  });
  expect(
    mergeCasts([
      c(0),
      c(100),
      c(100, "B"),
      c(500),
      c(501),
      c(900),
      c(900, "A", "Add"),
    ]).map((g) => [g.offsetMs, g.action, g.source, g.count]),
  ).toEqual([
    [0, "A", "Boss", 3],
    [100, "B", "Boss", 1],
    [501, "A", "Boss", 2],
    [900, "A", "Add", 1],
  ]);
});

test("rangeStats sums whole buckets in a range and divides by the range's own length", () => {
  const series = {
    bucketMs: 1000,
    total: [10, 20, 30, 40],
    players: [
      { player: 2, buckets: [10, 0, 30, 0] },
      { player: 1, buckets: [0, 20, 0, 40] },
    ],
  };
  // 1.2 s to 2.5 s widens to whole buckets 1 and 2.
  expect(rangeStats(series, 3500, 1200, 2500)).toEqual({
    startMs: 1000,
    endMs: 3000,
    damage: 50,
    dps: 25,
    rows: [
      { player: 2, damage: 30, dps: 15, share: 0.6 },
      { player: 1, damage: 20, dps: 10, share: 0.4 },
    ],
  });
  // The last bucket is cut at the window end (3.5 s), so the range is 0.5 s long.
  expect(rangeStats(series, 3500, 3000, 9000).dps).toBe(80);
  const empty = rangeStats(series, 3500, 2000, 2000);
  expect([empty.damage, empty.dps, empty.rows[0]?.share]).toEqual([0, 0, 0]);
});

test("the report keeps each numbered player's latest name from 03 lines", () => {
  const named = (id: string, name: string) =>
    `03|${T(0)}|${id}|${name}|18|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
  const report = buildReport(
    chunks(
      named("10000001", "甲") +
        named("10000009", "不在場") +
        log +
        named("10000001", "乙"),
    ),
  );
  expect(report.names).toEqual({ 1: "Name", 2: "乙" });
});

test("snapshots after each window hold the windows so far and leave the final report unchanged", () => {
  const text = [
    combat(1, true),
    hit(2, "10000002", 3000),
    combat(5, false),
    // Player 3 is seen only in a death: a snapshot must not give it a number before the final report does.
    death(6, "10000003", "40001299"),
    combat(7, true),
    hit(8, "10000004", 1000),
    combat(9, false),
  ].join("");
  const counts: number[] = [];
  const snapshots: Report[] = [];
  const players = new Map<number, number>();
  const report = buildReport(chunks(text), players, (snapshot) => {
    const r = snapshot().report;
    counts.push(r.windows.length);
    snapshots.push(r);
  });
  expect(counts).toEqual([1, 2]);
  expect(report).toEqual(buildReport(chunks(text)));
  expect([...players]).toEqual([
    [0x10000002, 1],
    [0x10000004, 2],
    [0x10000003, 3],
  ]);
  expect(snapshots[1]?.windows[1]).toEqual(report.windows[1]);
});

test("a snapshot carries the player map its numbers come from, so reading can stop and go on with it", () => {
  const first = [
    combat(1, true),
    hit(2, "10000002", 3000),
    death(3, "10000003", "40001299"),
    combat(5, false),
    combat(7, true),
    hit(8, "10000004", 1000),
    combat(9, false),
  ].join("");
  let kept:
    | ReturnType<Parameters<NonNullable<Parameters<typeof buildReport>[2]>>[0]>
    | undefined;
  buildReport(chunks(first), new Map(), (snapshot) => {
    kept ??= snapshot();
  });
  if (!kept) throw Error("no snapshot");
  // Stopped after the first window: its numbers, death-only player 3 included, are the ones shown.
  expect(kept.report.windows[0]?.deaths.map((d) => d.player)).toEqual([2]);
  expect([...kept.players]).toEqual([
    [0x10000002, 1],
    [0x10000003, 2],
  ]);
  const next = buildReport(
    chunks(
      [
        combat(1, true),
        hit(2, "10000003", 10),
        hit(3, "10000005", 10),
        combat(5, false),
      ].join(""),
    ),
    new Map(kept.players),
  );
  expect(next.windows[0]?.rows.map((r) => r.player).sort()).toEqual([2, 3]);
});

test("gcdIdle sums time past each GCD's lock, skips pairs around a death and lists long gaps", () => {
  const skill = (kind: SkillRow["kind"], times: number[], recastMs?: number) =>
    ({ kind, times, recastMs }) as unknown as SkillRow;
  const skills = [
    skill("gcd", [0, 2500, 9000, 30000, 31000], 2500),
    skill("gcd", [5000], 120000), // a GCD with its own cooldown still locks 2.5 s
    skill("gcd", [50000, 51500], 1500),
    skill("ogcd", [1000, 3000], 40000),
    skill("other", [100, 200]),
  ];
  // Pairs: 0→2500 (0), 2500→5000 (0), 5000→9000 (1500), 9000→30000 (18500, long),
  // 30000→31000 (0, early), 31000→50000 (death inside, skipped), 50000→51500 (0 with a 1.5 s lock).
  expect(gcdIdle(skills, [40000])).toEqual({
    gcds: 8,
    idleMs: 20000,
    spanMs: 51500,
    // The span minus the skipped 31 → 50 s pair.
    activeMs: 32500,
    gaps: [{ offsetMs: 11500, idleMs: 18500, long: true }],
    skipped: 1,
    downtimeMs: 0,
  });
  // Downtime 15–25 s takes 10 s out of the 9 → 30 s gap (idle 11.5–30 s), leaving a part on each side.
  expect(gcdIdle(skills, [40000], [[15000, 25000]])).toMatchObject({
    idleMs: 10000,
    activeMs: 22500,
    gaps: [
      { offsetMs: 11500, idleMs: 3500, long: false },
      { offsetMs: 25000, idleMs: 5000, long: false },
    ],
    downtimeMs: 10000,
  });
  expect(gcdIdle([skill("gcd", [0])], [])).toBeUndefined();
  expect(
    gcdIdle(skills, [])?.gaps.map((g) => [g.offsetMs, g.idleMs, g.long]),
  ).toEqual([
    [11500, 18500, true],
    [33500, 16500, true],
  ]);
});

test("cooldownUses models charges from a full start and leaves out dead time", () => {
  const skill = (
    actionId: number,
    times: number[],
    recastMs: number,
    charges = 0,
    damage = 1,
  ) =>
    ({
      actionId,
      name: `a${actionId}`,
      kind: "ogcd",
      times,
      casts: times.length,
      recastMs,
      charges,
      damage,
    }) as unknown as SkillRow;
  const uses = cooldownUses(
    [
      // 60 s single charge in 200 s: ready 0 → used 10, ready 70 → used 100, ready 160 → end 200.
      skill(1, [10000, 100000], 60000),
      // Two 30 s charges: full at 0; uses at 5 and 6 (empty), back to 1 at 35, full at 65; used at 90 and 95.
      skill(2, [5000, 6000, 90000, 95000], 30000, 2, 0),
      // Used again before its recast: an early use.
      skill(3, [0, 1000], 120000),
      skill(4, [0], 2500), // a GCD-length recast is not checked
    ],
    200000,
    [[150000, 170000]],
  );
  expect(
    uses.map((u) => [
      u.actionId,
      u.uses,
      u.possible,
      u.heldMs,
      u.held,
      u.early,
      u.dealsDamage,
    ]),
  ).toEqual([
    // Held 0–10, 70–100, 160–200 minus dead 150–170 → 170–200: 10 + 30 + 30.
    [
      1,
      2,
      4,
      70000,
      [
        [0, 10000],
        [70000, 100000],
        [170000, 200000],
      ],
      0,
      true,
    ],
    // Held 0–5, 65–90, then back to 1 at 120, full at 150; 150–200 minus dead → 170–200: 5 + 25 + 30.
    [
      2,
      4,
      8,
      60000,
      [
        [0, 5000],
        [65000, 90000],
        [170000, 200000],
      ],
      0,
      false,
    ],
    // Held 0–0 (none), early at 1 s, ready again at 121 → end: 121–150 and 170–200.
    [
      3,
      2,
      2,
      59000,
      [
        [121000, 150000],
        [170000, 200000],
      ],
      1,
      true,
    ],
  ]);
});

test("cooldownUses accepts a use up to READY_TOLERANCE_MS before the charge is back", () => {
  const skill = (times: number[]) =>
    ({
      actionId: 9,
      name: "a",
      kind: "ogcd",
      times,
      casts: times.length,
      recastMs: 60000,
      charges: 0,
      damage: 1,
    }) as unknown as SkillRow;
  expect(cooldownUses([skill([0, 59500])], 100000, [])[0]?.early).toBe(0);
  expect(cooldownUses([skill([0, 59499])], 100000, [])[0]?.early).toBe(1);
});

test("cooldownUses models a shared group's charges once", () => {
  const skill = (actionId: number, times: number[]) =>
    ({
      actionId,
      name: `a${actionId}`,
      kind: "gcd",
      times,
      casts: times.length,
      recastMs: 20000,
      charges: 2,
      group: "MCH.DRILL",
      levelCap: true,
      damage: 1,
    }) as unknown as SkillRow;
  // Two charges shared: 1 s and 2 s empty both; 21 s gives one back, 41 s the second (full); used at 50 s.
  const [u, ...rest] = cooldownUses(
    [skill(16499, [2000]), skill(16498, [1000, 50000])],
    60000,
    [],
  );
  expect(rest).toEqual([]);
  expect([
    u?.actionId,
    u?.actionIds,
    u?.names,
    u?.uses,
    u?.possible,
    u?.held,
    u?.early,
  ]).toEqual([
    16498,
    [16498, 16499],
    ["a16498", "a16499"],
    3,
    5,
    [
      [0, 1000],
      [41000, 50000],
    ],
    0,
  ]);
});

test("mergeSpans joins overlapping and touching spans", () => {
  expect(
    mergeSpans(
      [
        [0, 10],
        [30, 40],
      ],
      [
        [5, 20],
        [40, 50],
        [60, 70],
      ],
    ),
  ).toEqual([
    [0, 20],
    [30, 50],
    [60, 70],
  ]);
});

test("deadSpans runs from each death to the next revive, else to the window end", () => {
  const w = {
    durationMs: 100000,
    deaths: [
      { player: 1, offsetMs: 10000 },
      { player: 2, offsetMs: 20000 },
      { player: 1, offsetMs: 50000 },
      { player: 1, offsetMs: 120000 },
    ],
    revives: [{ player: 1, offsetMs: 30000 }],
  } as unknown as WindowReport;
  expect(deadSpans(w, 1)).toEqual([
    [10000, 30000],
    [50000, 100000],
  ]);
  expect(deadSpans(w, 3)).toEqual([]);
});

test("windows give downtime when no hit enemy can be targeted", () => {
  // Target HP fields set so the boss counts as hit (progress needs a known HP and max HP).
  const hitBoss = (s: number) => {
    const tail = Array<string>(30).fill("0");
    [tail[0], tail[1], tail[22], tail[23]] = ["5000", "10000", "1", "00"];
    const pairs = ["3", "640000", ...Array(14).fill("0")];
    return `21|${T(s)}|10000001|Caster|7|Ability|40000001|Boss|${[...pairs, ...tail].join("|")}|c\n`;
  };
  const toggle = (s: number, flag: string) =>
    `34|${T(s)}|40000001|Boss|40000001|Boss|${flag}|c\n`;
  const report = buildReport(
    chunks(
      [
        combatant("10000001", 0x18),
        combat(1, true),
        hitBoss(2),
        toggle(10, "00"),
        toggle(20, "01"),
        hitBoss(21),
        toggle(30, "00"),
        combat(40, false),
      ].join(""),
    ),
  );
  expect(report.windows[0]?.progress?.name).toBe("Boss");
  expect(report.windows[0]?.downtime).toEqual([
    [9000, 19000],
    [29000, 39000],
  ]);
});

test("estimateGcdMs takes the 45 ms batches around the most common interval, as xivanalysis does", () => {
  const gcd = (times: number[], gcdMs = 2500) =>
    ({ kind: "gcd", times, gcdMs }) as unknown as SkillRow;
  const times: number[] = [0];
  // Six 2.42 s and five 2.44 s intervals, one 10 s gap, then a 1.5 s action whose next interval scales to 2.42 s.
  for (const d of [
    2420, 2420, 2420, 2420, 2420, 2420, 2440, 2440, 2440, 2440, 2440, 10000,
  ])
    times.push((times.at(-1) ?? 0) + d);
  const last = times.at(-1) ?? 0;
  const skills = [
    gcd(times),
    gcd([last + 2420], 1500),
    gcd([last + 2420 + 1452]),
  ];
  // Batches 53 (2385–2429 ms) × 8 and 54 × 5: (2407 × 8 + 2452 × 5) / 13 = 2424.3 → 2420.
  expect(estimateGcdMs(skills, [])).toBe(2420);
  // Too few intervals: no estimate.
  expect(estimateGcdMs([gcd([0, 2400, 4800])], [])).toBeUndefined();
  // With the 2.42 s lock the 10 s gap idles 7.58 s; the 1.5 s action locks 1452 ms, so its next interval idles 0.
  const idle = gcdIdle(skills, []);
  expect(idle?.estimateMs).toBe(2420);
  expect(idle?.gaps).toEqual([
    { offsetMs: last - 10000 + 2420, idleMs: 7580, long: false },
  ]);
  expect(idle?.idleMs).toBe(7680); // plus 20 ms in each of the five 2.44 s intervals
});

test("a cast's GCD starts at its own cast bar when one fits, else at the cast", () => {
  const bar = (s: number, cast: string) =>
    `20|${T(s)}|10000001|Caster|7|Ability|40001299|T|${cast}|0|0|0|0|c\n`;
  const report = buildReport(
    chunks(
      [
        combatant("10000001", 0x18),
        combat(1, true),
        bar(2, "1.50"),
        hit(3, "10000001", 100, 600), // 1.6 s after its 1.5 s bar: within the 1 s slack
        bar(5, "1.50"), // interrupted: no hit follows in time
        hit(8, "10000001", 100), // 3 s after the bar: too late, an instant cast
        bar(9, "NaN"), // no cast time: never matched
        hit(10, "10000001", 100),
        combat(12, false),
      ].join(""),
    ),
  );
  const [k] = report.windows[0]?.rows[0]?.skills ?? [];
  expect(k?.times).toEqual([2600, 7000, 9000]);
  expect(k?.starts).toEqual([1000, 7000, 9000]);
  expect(k?.castMs).toEqual([1500, 0, 0]);
});

test("playerAdvice keeps the worst death, GCD gap and damage cooldown hold, in that order", () => {
  const gcds = [0, 2500, 5000, 7500, 10000, 15000, 17500, 40000, 42500];
  const skills = [
    { actionId: 1, name: "g", kind: "gcd", gcdMs: 2500, times: gcds },
    // 60 s cooldown used at 0 and 75 s: ready at 60 s, held 15 s.
    {
      actionId: 2,
      name: "c",
      kind: "ogcd",
      recastMs: 60000,
      charges: 1,
      damage: 1,
      times: [0, 75000],
    },
    // Held as long but deals no damage: never advised.
    {
      actionId: 3,
      name: "h",
      kind: "ogcd",
      recastMs: 60000,
      charges: 1,
      damage: 0,
      times: [0, 75000],
    },
  ] as unknown as SkillRow[];
  const w = {
    durationMs: 90000,
    rows: [{ player: 1, skills }],
    deaths: [
      { player: 1, offsetMs: 20000 },
      { player: 2, offsetMs: 30000 },
    ],
    revives: [{ player: 1, offsetMs: 26000 }],
    downtime: [],
  } as unknown as WindowReport;
  // Gap 10–15 s idles 2.5 s from 12.5 s; 17.5–40 s has the death between, so it is skipped.
  // Death 20–26 s (6 s), the gap (2.5 s), then the cooldown hold 60–75 s although it is longest.
  expect(playerAdvice(w, 1)).toEqual([
    {
      kind: "death",
      fromMs: 20000,
      toMs: 26000,
      scoreMs: 6000,
      count: 1,
      deathIndex: 0,
    },
    { kind: "idle", fromMs: 12500, toMs: 15000, scoreMs: 2500, count: 1 },
    {
      kind: "cooldown",
      fromMs: 60000,
      toMs: 75000,
      scoreMs: 15000,
      count: 1,
      cooldown: expect.objectContaining({ actionId: 2 }),
    },
  ]);

  // Without the death the 17.5–40 s gap counts, but over LONG_GAP_MS it may be a mechanic and is not the advised one.
  expect(
    playerAdvice({ ...w, deaths: [], revives: [] }, 1).map((a) => a.kind),
  ).toEqual(["idle", "cooldown"]);
  expect(playerAdvice(w, 9)).toEqual([]);
});

test("cursorInfo reads every lane at one moment", () => {
  const w = {
    series: {
      bucketMs: 1000,
      total: [100, 300, 50],
      players: [{ player: 2, buckets: [0, 120, 0] }],
    },
    progress: { name: "B", hp: 10, maxHp: 1000, curve: [1000, 800, 10] },
    enemyCasts: [
      { offsetMs: 500, source: "B", actionId: 7, action: "Big", castMs: 2000 },
      { offsetMs: 600, source: "B", actionId: 7, action: "Big", castMs: 2000 },
      { offsetMs: 1200, source: "B", actionId: 8, action: "", castMs: 100 },
      {
        offsetMs: 1000,
        source: "B",
        actionId: 9,
        action: "Instant",
        castMs: undefined,
      },
    ],
    buffBands: [
      { name: "Divination", spans: [[1000, 2000]] },
      { name: "Embolden", spans: [[0, 1000]] },
    ],
    rows: [
      {
        player: 2,
        skills: [
          { actionId: 1, name: "a", times: [100, 1400] },
          { actionId: 2, name: "b", times: [1000, 1600] },
        ],
      },
    ],
  } as unknown as WindowReport;
  expect(cursorInfo(w, "team", 1250)).toEqual({
    bucket: 1,
    dps: 300,
    hpShare: 0.8,
    casting: [
      { source: "B", actionId: 7, action: "Big" },
      { source: "B", actionId: 8, action: "" },
    ],
    buffs: ["Divination"],
    last: undefined,
  });
  // A player's own buckets and latest cast; a span's end is open; HP holds the last value past the curve.
  expect(cursorInfo(w, 2, 2000)).toMatchObject({
    dps: 0,
    hpShare: 0.01,
    casting: [{ source: "B", actionId: 7, action: "Big" }],
    buffs: [],
    last: { actionId: 2, name: "b", offsetMs: 1600 },
  });
  expect(cursorInfo(w, 2, 50000).hpShare).toBe(0.01);
  expect(cursorInfo(w, 2, 50).last).toBeUndefined();
});

test("badWeaves flags more abilities than the leading GCD allows when the next GCD comes late", () => {
  const skills = [
    {
      kind: "gcd",
      gcdMs: 2500,
      times: [0, 2500, 5600, 10000, 12500, 16000, 30000, 33000],
      starts: [0, 2500, 5600, 8000, 12500, 16000, 30000, 33000],
      castMs: [0, 0, 0, 2000, 0, 0, 0, 0],
    },
    {
      kind: "ogcd",
      times: [
        700, 1400, 3000, 3700, 4400, 10600, 11300, 13000, 13600, 14200, 31000,
        31600, 32200,
      ],
    },
    { kind: "other", times: [6000, 6100, 6200] },
  ] as unknown as SkillRow[];
  expect(badWeaves(skills, [])).toEqual([
    // Three after an instant GCD, next one 600 ms late.
    {
      fromMs: 2500,
      toMs: 5600,
      weaves: 3,
      allowed: 2,
      delayMs: 600,
      long: false,
    },
    // A 2 s cast allows one; two came, 2 s late (the GCD starts at its bar).
    {
      fromMs: 8000,
      toMs: 12500,
      weaves: 2,
      allowed: 1,
      delayMs: 2000,
      long: false,
    },
    {
      fromMs: 12500,
      toMs: 16000,
      weaves: 3,
      allowed: 2,
      delayMs: 1000,
      long: false,
    },
    {
      fromMs: 30000,
      toMs: 33000,
      weaves: 3,
      allowed: 2,
      delayMs: 500,
      long: false,
    },
  ]);
  // A death between leaves the pair out; downtime removes its abilities and time.
  expect(badWeaves(skills, [31000]).map((w) => w.fromMs)).toEqual([
    2500, 8000, 12500,
  ]);
  expect(badWeaves(skills, [], [[31500, 32500]]).map((w) => w.fromMs)).toEqual([
    2500, 8000, 12500,
  ]);
  // Not late, so not flagged even with three weaves.
  const quick = [
    { kind: "gcd", gcdMs: 2500, times: [0, 2500] },
    { kind: "ogcd", times: [500, 1200, 1900] },
  ] as unknown as SkillRow[];
  expect(badWeaves(quick, [])).toEqual([]);
  // A delay of 10 s or more is marked long: more likely a mechanic.
  const slow = [
    { kind: "gcd", gcdMs: 2500, times: [0, 12500] },
    { kind: "ogcd", times: [500, 1200, 1900] },
  ] as unknown as SkillRow[];
  expect(badWeaves(slow, [])[0]).toMatchObject({ delayMs: 10000, long: true });
  // A recast under 1.8 s allows one fewer.
  const fast = [
    { kind: "gcd", gcdMs: 1500, times: [0, 2000] },
    { kind: "ogcd", times: [500, 1000] },
  ] as unknown as SkillRow[];
  expect(badWeaves(fast, [])).toEqual([
    { fromMs: 0, toMs: 2000, weaves: 2, allowed: 1, delayMs: 500, long: false },
  ]);
});

test("windowPhases splits at downtime and windowEvents lists phases, deaths and revives in order", () => {
  const hit = (offsetMs: number, damage: number, hp: number) =>
    ({
      offsetMs,
      kind: "action",
      name: `h${damage}`,
      damage,
      heal: 0,
      hp,
    }) as unknown as RecapReport;
  const w = {
    durationMs: 100000,
    downtime: [
      [30000, 40000],
      [95000, 100000],
    ],
    deaths: [
      {
        player: 2,
        offsetMs: 20000,
        recap: [hit(-3000, 9000, 8000), hit(-1000, 100, 50)],
      },
      { player: 3, offsetMs: 50000, recap: [hit(-2000, 10, 5000)] },
      { player: 4, offsetMs: 60000, recap: [] },
    ],
    revives: [{ player: 2, offsetMs: 40000, raiser: 5 }],
  } as unknown as WindowReport;
  expect(windowPhases(w)).toEqual([
    [0, 30000],
    [40000, 95000],
  ]);
  expect(windowPhases({ downtime: [], durationMs: 5000 })).toEqual([[0, 5000]]);
  const events = windowEvents(w);
  expect(events.map((e) => `${e.kind}@${e.offsetMs}`)).toEqual([
    "phase@0",
    "death@20000",
    "downtime@30000",
    "phase@40000",
    "revive@40000",
    "death@50000",
    "death@60000",
    "downtime@95000",
  ]);
  const blows = events.flatMap((e) =>
    e.kind === "death" ? [e.blow?.name] : [],
  );
  // The later lethal hit wins; without one the last damage; none without damage.
  expect(blows).toEqual(["h100", "h10", undefined]);
  // One phase: no phase events.
  expect(
    windowEvents({ ...w, downtime: [] }).some((e) => e.kind === "phase"),
  ).toBe(false);
});

test("defensiveUses lists the job's tracked defensives with uses and possible uses", () => {
  const skills = [
    {
      actionId: 7531,
      name: "鐵壁",
      pet: false,
      casts: 2,
      times: [1000, 95000],
    },
    { actionId: 7531, name: "pet", pet: true, casts: 9, times: [] },
  ] as unknown as SkillRow[];
  const rows = defensiveUses("WAR", skills, 200000);
  const rampart = rows.find((r) => r.actionId === 7531);
  // Rampart: 90 s, one charge: 1 + floor(200 / 90) = 3; the logged name wins.
  expect(rampart).toMatchObject({
    name: "鐵壁",
    uses: 2,
    possible: 3,
    times: [1000, 95000],
  });
  // Reprisal unused: English name from xivanalysis, 0 uses.
  expect(rows.find((r) => r.actionId === 7535)).toMatchObject({
    name: "Reprisal",
    uses: 0,
  });
  expect(rows.map((r) => r.actionId)).toContain(43); // Holmgang
  expect(defensiveUses("unknown", skills, 1000)).toEqual([]);
});

const effect = (
  effectId: number,
  name: string,
  share: number,
  spans: [number, number][],
  party = false,
) => ({ effectId, name, share, party, spans });
const statusRow = {
  abbreviation: "WAR",
  skills: [
    { actionId: 7531, name: "鐵壁", pet: false, casts: 1, times: [1000] },
  ],
  effects: [
    effect(1, "食物", 1, [[0, 100000]]),
    effect(2, "戰嚎", 0.3, [[5000, 35000]]),
    effect(3, "鐵壁", 0.2, [[1000, 21000]]),
    effect(4, "連環計", 0.25, [[2000, 22000]], true),
    effect(5, "原初的解放", 0.1, [[60000, 70000]]),
    effect(6, "聖光幕簾", 0.05, [[20000, 30000]]),
  ],
} as unknown as ReportRow;

// The paladin's veil lands on the warrior: any member's used defensive counts.
const paladin = {
  abbreviation: "PLD",
  skills: [
    { actionId: 3540, name: "聖光幕簾", pet: false, casts: 1, times: [0] },
  ],
} as unknown as ReportRow;
const guards = mitigationNames([statusRow, paladin]);

test("mitigationNames collects the logged names of defensives any member used", () => {
  expect([...guards].sort()).toEqual(["聖光幕簾", "鐵壁"]);
});

test("personalStatuses leaves out party buffs and whole-window statuses; mitigation first", () => {
  const { list, hidden } = personalStatuses(statusRow, guards);
  expect(list.map((s) => [s.name, s.mitigation])).toEqual([
    ["鐵壁", true],
    ["聖光幕簾", true],
    ["戰嚎", false],
    ["原初的解放", false],
  ]);
  expect(list[0]?.spans).toEqual([[1000, 21000]]);
  expect(hidden).toBe(0);
  expect(personalStatuses(statusRow, guards, 1).hidden).toBe(3);
});

test("statusesAt lists statuses held just before a moment, mitigation first", () => {
  expect(statusesAt(statusRow, 21000, guards).map((s) => s.name)).toEqual([
    "鐵壁",
    "聖光幕簾",
    "戰嚎",
    "連環計",
  ]);
  // A status that ends at the moment still counts; one that starts there does not.
  expect(statusesAt(statusRow, 60000, guards).map((s) => s.name)).toEqual([]);
  expect(statusesAt(statusRow, 70000, guards).map((s) => s.name)).toEqual([
    "原初的解放",
  ]);
});

test("killingBlow is the last hit at least the HP before it, else the last hit", () => {
  const hit = (offsetMs: number, damage: number, hp?: number) =>
    ({ offsetMs, damage, heal: 0, hp }) as unknown as RecapReport;
  const death = (recap: RecapReport[]) => ({ recap }) as unknown as DeathReport;
  expect(
    killingBlow(death([hit(-3000, 900, 800), hit(-1000, 100, 50)]))?.offsetMs,
  ).toBe(-1000);
  expect(
    killingBlow(death([hit(-3000, 900, 800), hit(-1000, 10, 50)]))?.offsetMs,
  ).toBe(-3000);
  expect(killingBlow(death([hit(-2000, 5, 50)]))?.offsetMs).toBe(-2000);
  expect(killingBlow(death([]))).toBeUndefined();
});

test("cooldownUses shortens a recovering charge for each own reducing cast", () => {
  const row = (actionId: number, kind: string, times: number[]) =>
    ({
      actionId,
      name: `a${actionId}`,
      kind,
      times,
      casts: times.length,
      recastMs: actionId === 52 ? 60000 : 2500,
      charges: actionId === 52 ? 2 : 0,
      damage: 1,
      pet: false,
    }) as unknown as SkillRow;
  // Infuriate (60 s, 2 charges) at 0, 1 and 40 s; four Fell Cleaves by 40 s bring the charge back 20 s early.
  const [infuriate] = cooldownUses(
    [
      row(52, "ogcd", [0, 1000, 40000]),
      row(3549, "gcd", [10000, 20000, 30000, 35000]),
    ],
    50000,
    [],
  );
  expect(infuriate?.early).toBe(0);
  // Without the casts the third use is early.
  expect(
    cooldownUses([row(52, "ogcd", [0, 1000, 40000])], 50000, [])[0]?.early,
  ).toBe(1);
  // One use, then an Inner Chaos each second: the tenth (10 s) brings the charge to 60 - 50 = 10 s, so held from there.
  const [held] = cooldownUses(
    [
      row(52, "ogcd", [0]),
      row(
        16463,
        "gcd",
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((s) => s * 1000),
      ),
    ],
    20000,
    [],
  );
  expect(held?.held).toEqual([[10000, 20000]]);
  // A pet's cast does not count.
  const pet = { ...row(3549, "gcd", [10000, 20000, 30000, 35000]), pet: true };
  expect(
    cooldownUses([row(52, "ogcd", [0, 1000, 40000]), pet], 50000, [])[0]?.early,
  ).toBe(1);
});

test("timelineGaps names every timeline row left out and why", () => {
  const w = {
    progress: undefined,
    enemyCasts: [],
    downtime: [],
    buffBands: [],
    rows: [{ player: 1, skills: [], effects: [] }],
  } as unknown as WindowReport;
  expect(timelineGaps(w)).toEqual(["hpNone", "casts", "downtime", "buffs"]);
  expect(timelineGaps(w, 1)).toEqual([
    ...timelineGaps(w),
    "playerCasts",
    "statuses",
  ]);
  const full = {
    ...w,
    progress: { curve: undefined },
    enemyCasts: [{}],
    downtime: [[0, 1]],
    buffBands: [{}],
  } as unknown as WindowReport;
  expect(timelineGaps(full)).toEqual(["hpCurve"]);
});

test("skill rows take recast and charges at the player's level", () => {
  const synced = (id: string, level: number) =>
    combatant(id, 0x21).replace("|21|64|", `|21|${level.toString(16)}|`);
  const cast = (s: number, src: string) =>
    hit(s, src, 100).replace("|7|Ability|", "|E16|Lightspeed|");
  const report = buildReport(
    chunks(
      [
        synced("10000001", 60),
        synced("10000002", 100),
        combat(1, true),
        cast(2, "10000001"),
        cast(2, "10000002"),
        combat(9, false),
      ].join(""),
    ),
  );
  const lightspeed = (level: number) =>
    report.windows[0]?.rows
      ?.find((r) => r.level === level)
      ?.skills.find((k) => k.actionId === 0xe16);
  expect([lightspeed(60)?.recastMs, lightspeed(60)?.charges]).toEqual([
    90000, 2,
  ]);
  expect([lightspeed(100)?.recastMs, lightspeed(100)?.charges]).toEqual([
    60000, 2,
  ]);
});

test("skill bonus bytes stay aligned with casts, including a zero bonus", () => {
  const text =
    combatant("10000001", 39) +
    combat(0, true) +
    hit(1, "10000001", 100).replace("|3|", "|7710003|") +
    hit(2, "10000001", 100) +
    combat(3, false);
  expect(
    buildReport(chunks(text)).windows[0]?.rows[0]?.skills[0]?.bonusPercent,
  ).toEqual([7, 0]);
});
