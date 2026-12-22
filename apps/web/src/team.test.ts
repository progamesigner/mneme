import { expect, test } from "vitest";
import {
  countedRaidwides,
  type RaidwideReport,
  wipeAttacks,
  wipeTaken,
} from "./raidwides";
import {
  buildReport,
  type DeathReport,
  type FileWindow,
  type SkillRow,
} from "./report";
import { syntheticLog } from "./synthetic-log";
import {
  burstAligned,
  damageSources,
  findingSpan,
  gcdUptime,
  memberScale,
  missedBursts,
  pullStanding,
  pullSummary,
  standout,
  teamFindings,
} from "./team";
import { rangeStats } from "./timeline";

const death = (player: number, afterEnd = false) =>
  ({
    player,
    offsetMs: 1000 * player,
    afterEnd,
    recap: [],
  }) as unknown as DeathReport;
const raid = (offsetMs: number, unmitigated: boolean) =>
  ({ offsetMs, unmitigated }) as unknown as RaidwideReport;

test("GCD uptime is the rolling share of the active time between the first and last GCD", () => {
  expect(gcdUptime(undefined)).toBeUndefined();
  expect(
    gcdUptime({ idleMs: 0, spanMs: 0, activeMs: 0 } as never),
  ).toBeUndefined();
  // Downtime and dead time are out of activeMs, as they are out of idleMs.
  expect(
    gcdUptime({ idleMs: 5000, spanMs: 130000, activeMs: 100000 } as never),
  ).toBe(0.95);
});

test("missed burst windows add up over statuses", () => {
  expect(missedBursts(undefined)).toBe(0);
  expect(
    missedBursts({ statuses: [{ missed: [1, 2] }, { missed: [3] }] } as never),
  ).toBe(3);
});

test("findings: first death inside the window, bare raidwides, most missed bursts, lowest uptime under 95%, three at most", () => {
  const members = [
    { player: 1, uptime: 0.99, idleMs: 100, missed: 1 },
    { player: 2, uptime: 0.9, idleMs: 9000, missed: 2 },
    { player: 4, uptime: 0.93, idleMs: 7000, missed: 2 },
  ];
  const found = teamFindings(
    {
      deaths: [death(3, true), death(5), death(2)],
      raidwides: [raid(10, false), raid(20, true), raid(30, true)],
    },
    members,
  );
  expect(found.map((f) => f.kind)).toEqual(["death", "raidwide", "burst"]);
  expect(found[0]).toMatchObject({ deathIndex: 1 });
  expect(found[1]).toMatchObject({ count: 2, offsetMs: 20 });
  expect(found[2]).toMatchObject({ player: 2, missed: 2 });
  const noDeaths = teamFindings(
    { deaths: [], raidwides: [raid(20, true)] },
    members,
  );
  expect(noDeaths.map((f) => f.kind)).toEqual(["raidwide", "burst", "gcd"]);
  expect(noDeaths[2]).toMatchObject({ player: 2, uptime: 0.9 });
});

test("a clean pull has no findings", () => {
  expect(
    teamFindings({ deaths: [death(1, true)], raidwides: [raid(1, false)] }, [
      { player: 1, uptime: 0.97, idleMs: 0, missed: 0 },
      { player: 2, uptime: undefined, idleMs: 0, missed: 0 },
    ]),
  ).toEqual([]);
});

test("burst alignment counts overlapped windows over all statuses", () => {
  expect(burstAligned(undefined)).toEqual({ hit: 0, total: 0 });
  const burst = {
    statuses: [
      { windows: 4, missed: [{}] },
      { windows: 3, missed: [] },
    ],
  } as never;
  expect(burstAligned(burst)).toEqual({ hit: 6, total: 7 });
});

test("damage sources keep the top skills and sum the rest", () => {
  const skill = (actionId: number, damage: number, casts: number) =>
    ({ actionId, damage, casts }) as unknown as SkillRow;
  const { top, rest } = damageSources(
    [
      skill(1, 10, 1),
      skill(2, 0, 5),
      skill(3, 30, 2),
      skill(4, 20, 3),
      skill(5, 5, 4),
    ],
    2,
  );
  expect(top.map((k) => k.actionId)).toEqual([3, 4]);
  expect(rest).toEqual({ count: 2, damage: 15, casts: 5 });
});

const synthetic = buildReport([new TextEncoder().encode(syntheticLog())]);
const pulled = synthetic.windows.filter(
  (w) => w.status === "summary" && w.raidwides.length > 0,
);

// With a range, the members table's DPS is the range's, exactly as rangeStats counts it, and its order follows it.
test("the members table on a range counts only that range, like rangeStats", () => {
  expect(pulled.length).toBeGreaterThan(0);
  for (const w of pulled) {
    const series = w.series;
    if (!series) continue;
    const span = w.durationMs ?? 0;
    for (const range of [
      [0, span],
      [span / 4, span / 2],
      [12345, 23456],
    ] as const) {
      const stats = rangeStats(series, span, range[0], range[1]);
      const rows = memberScale(w, "dps", range);
      for (const r of rows)
        expect(r.value).toBe(
          stats.rows.find((s) => s.player === r.player)?.dps ?? 0,
        );
      expect(rows.map((r) => r.value)).toEqual(
        [...rows.map((r) => r.value)].sort((a, b) => b - a),
      );
    }
    // Without a range it is the pull's DPS; the other scales never change with a range.
    expect(
      memberScale(w, "dps")
        .map((r) => r.value)
        .sort(),
    ).toEqual(w.rows.map((r) => r.dps).sort());
    expect(memberScale(w, "taken", [0, 1000])).toEqual(memberScale(w, "taken"));
  }
});

test("DPS over the whole pull splits into own, others' buffs and buffs given, with rDPS beside it", () => {
  let given = 0;
  for (const w of pulled) {
    const seconds = (w.durationMs ?? 0) / 1000;
    for (const m of memberScale(w, "dps")) {
      const row = w.rows.find((r) => r.player === m.player);
      if (!row) throw new Error("no row");
      const [own = 0, gained = 0, out = 0] = m.parts;
      expect(own + gained).toBeCloseTo(row.dps, 6);
      expect(gained).toBeCloseTo(row.external / seconds, 6);
      expect(out).toBeCloseTo(row.given / seconds, 6);
      expect(m.rdps).toBeCloseTo(
        (row.damage - row.external + row.given) / seconds,
        6,
      );
      given += out;
    }
    // A range has no buff split, so it shows no rDPS rather than the whole pull's.
    for (const m of memberScale(w, "dps", [0, 10000]))
      expect([m.parts.length, m.rdps]).toEqual([1, undefined]);
  }
  expect(given).toBeGreaterThan(0);
});

test("damage taken splits each member's total past wipe attacks into raidwides and the rest, from the targets", () => {
  expect(pulled.some((w) => wipeAttacks(w.raidwides).length > 0)).toBe(true);
  for (const w of pulled) {
    const rows = memberScale(w, "taken");
    const counted = countedRaidwides(w.raidwides);
    for (const r of rows) {
      const row = w.rows.find((x) => x.player === r.player);
      const taken = (row?.taken ?? 0) - wipeTaken(w.raidwides, r.player);
      const mine = counted.flatMap((x) =>
        (x.targets ?? []).filter((t) => t.player === r.player),
      );
      expect(r.value).toBe(taken);
      expect(r.parts.reduce((a, b) => a + b, 0)).toBe(taken);
      expect(r.raidwides?.hits).toBe(mine.length);
      expect(r.raidwides?.damage).toBe(mine.reduce((a, t) => a + t.damage, 0));
      expect(r.raidwides?.mitigated).toBe(
        counted.filter((x) =>
          (x.targets ?? []).some(
            (t) =>
              t.player === r.player &&
              (t.mitigation.length > 0 ||
                x.coverage.some((c) => c.kind === "d")),
          ),
        ).length,
      );
      expect(r.raidwides?.biggest?.damage).toBe(
        mine.length ? Math.max(...mine.map((t) => t.damage)) : undefined,
      );
    }
  }
  // A report from before targets were kept has none of these figures, for anyone, rather than zeros.
  const old = pulled.map((w) => ({
    ...w,
    raidwides: w.raidwides.map(({ targets: _, ...r }) => r),
  }));
  for (const w of old)
    for (const r of memberScale(w, "taken")) {
      expect(r.raidwides).toBeUndefined();
      expect(r.parts).toEqual([r.value]);
    }
});

// Reprisal or Feint is on the enemy, not on anyone hit, yet it lowers every hit of that raidwide.
test("a raidwide under a debuff on the enemy counts as mitigated for everyone it hit", () => {
  const debuffed = pulled.flatMap((w) =>
    w.raidwides.filter((r) => r.coverage.some((c) => c.kind === "d")),
  );
  expect(debuffed.length).toBeGreaterThan(0);
  for (const w of pulled) {
    const scale = memberScale(w, "taken");
    for (const r of w.raidwides.filter((x) =>
      x.coverage.some((c) => c.kind === "d"),
    ))
      for (const t of r.targets ?? []) {
        const mine = scale.find((m) => m.player === t.player)?.raidwides;
        const hitBy = countedRaidwides(w.raidwides).filter((x) =>
          x.targets?.some((y) => y.player === t.player),
        ).length;
        expect(mine?.hits).toBe(hitBy);
        expect(mine?.mitigated).toBeGreaterThan(0);
      }
  }
});

test("a pull with no raidwides has no share of them, so it is not ranked by it", () => {
  const none = pullSummary({ dps: 1, deaths: [], raidwides: [] });
  expect(none).toMatchObject({ bare: 0, raidwides: 0, bareShare: undefined });
  const some = pullSummary({
    dps: 1,
    deaths: [death(1), death(2, true)],
    raidwides: [
      raid(1, true),
      raid(2, false),
      raid(3, false),
      raid(4, true),
      raid(5, false),
    ],
  });
  expect(some).toMatchObject({
    deaths: 1,
    bare: 2,
    raidwides: 5,
    bareShare: 0.4,
  });
});

// The header and the fights page name a pull by the same rule, and only when the data says so.
test("the pull worth naming is the first clear, else the closest wipe whose HP the log shows", () => {
  const p = (key: string, outcome: string, hp?: number) =>
    ({
      key,
      outcome,
      progress: hp === undefined ? undefined : { hp, maxHp: 100 },
    }) as unknown as FileWindow;
  const wipes = [
    p("a", "wipe", 40),
    p("b", "wipe"),
    p("c", "wipe", 12),
    p("d", "wipe", 12),
  ];
  expect(standout(wipes)).toEqual({ key: "c", kind: "closestWipe" });
  expect(wipes.map((w) => pullStanding(wipes, w.key))).toEqual([
    undefined,
    undefined,
    "closestWipe",
    undefined,
  ]);
  const cleared = [p("a", "wipe", 5), p("b", "clear", 0), p("c", "clear", 0)];
  expect(cleared.map((w) => pullStanding(cleared, w.key))).toEqual([
    undefined,
    "firstClear",
    undefined,
  ]);
  // One pull is not "the closest" of anything; wipes without boss HP name nothing.
  expect(standout([p("a", "wipe", 40)])).toBeUndefined();
  expect(standout([p("a", "wipe"), p("b", "unknown")])).toBeUndefined();
  expect(standout([p("a", "clear")])).toEqual({ key: "a", kind: "firstClear" });
});

test("a key card points at the stretch its finding is about", () => {
  const d = death(30);
  expect(
    findingSpan({ kind: "death", death: d, deathIndex: 0 }, undefined),
  ).toEqual({
    fromMs: 20000,
    toMs: 30000,
  });
  expect(
    findingSpan({ kind: "death", death: death(3), deathIndex: 0 }, undefined),
  ).toEqual({
    fromMs: 0,
    toMs: 3000,
  });
  expect(
    findingSpan({ kind: "raidwide", count: 2, offsetMs: 9000 }, undefined),
  ).toEqual({
    fromMs: 9000,
    toMs: 9000,
  });
  const burst = {
    statuses: [
      { missed: [{ fromMs: 50000, toMs: 70000 }] },
      { missed: [{ fromMs: 20000, toMs: 40000 }] },
    ],
  } as never;
  const idle = {
    gaps: [
      { offsetMs: 5000, idleMs: 2000 },
      { offsetMs: 9000, idleMs: 4000 },
    ],
  } as never;
  expect(
    findingSpan({ kind: "burst", player: 1, missed: 2 }, { burst, idle }),
  ).toEqual({
    fromMs: 20000,
    toMs: 40000,
  });
  expect(
    findingSpan(
      { kind: "gcd", player: 1, uptime: 0.9, idleMs: 6000 },
      { burst, idle },
    ),
  ).toEqual({ fromMs: 9000, toMs: 13000 });
  expect(
    findingSpan({ kind: "burst", player: 1, missed: 1 }, undefined),
  ).toBeUndefined();
});

const hitOn = (
  offsetMs: number,
  damage: Record<number, number>,
  extra: Partial<RaidwideReport> = {},
): RaidwideReport => ({
  offsetMs,
  actionId: offsetMs,
  action: `Hit ${offsetMs}`,
  hit: Object.keys(damage).length,
  damage: Object.values(damage).reduce((a, b) => a + b, 0),
  lowest: undefined,
  coverage: [],
  unmitigated: true,
  targets: Object.entries(damage).map(([p, d]) => ({
    player: Number(p),
    damage: d,
    left: undefined,
    mitigation: [],
  })),
  ...extra,
});

test("wipe attacks stay out of the unmitigated count, the findings and each member's damage taken", () => {
  const plain = hitOn(1000, { 1: 100, 2: 200 });
  const wipe = hitOn(9000, { 1: 900000, 2: 800000 }, { wipe: true });
  const window = {
    dps: 1,
    deaths: [],
    raidwides: [plain, wipe],
    rows: [
      {
        player: 1,
        taken: 1000100,
        dps: 0,
        external: 0,
        given: 0,
        damage: 0,
        healing: 0,
        overheal: 0,
      },
      {
        player: 2,
        taken: 800300,
        dps: 0,
        external: 0,
        given: 0,
        damage: 0,
        healing: 0,
        overheal: 0,
      },
    ],
    series: undefined,
    durationMs: 10000,
  } as never;
  expect(pullSummary(window)).toMatchObject({ bare: 1, raidwides: 1 });
  expect(teamFindings(window, [])).toEqual([
    { kind: "raidwide", count: 1, offsetMs: 1000 },
  ]);
  const taken = memberScale(window, "taken");
  expect(taken.map((m) => [m.player, m.value, m.parts])).toEqual([
    [1, 100100, [100, 100000]],
    [2, 300, [200, 100]],
  ]);
  expect(taken[0]?.raidwides).toMatchObject({
    hits: 1,
    damage: 100,
    biggest: { damage: 100 },
  });
  expect(wipeAttacks([plain, wipe])).toEqual([wipe]);
  // A report from before wipe attacks has no such field and reads as it did.
  expect(pullSummary({ dps: 1, deaths: [], raidwides: [plain] })).toMatchObject(
    { bare: 1, raidwides: 1 },
  );
});
