import { expect, test } from "vitest";
import { burstCheck } from "./burst";
import { cooldownUses } from "./cooldowns";
import { simulateGauges } from "./gauges";
import { gaugeSpecs, playerGauges } from "./job-gauges";
import { aoeUsage } from "./jobs/common/aoe";
import { jobInputOf } from "./jobs/fixture";
import { ammo } from "./jobs/gnb";
import { type Patch, reportAt, rulesFor, since } from "./patch";
import { personalAnalysis } from "./personal";
import type { Report, ReportRow, SkillRow, WindowReport } from "./report";
import { buildReport } from "./report";
import { jobWindowRules } from "./rotation/jobs";
import { effect, skills } from "./rotation/test-fixtures";
import { syntheticLog } from "./synthetic-log";

const GNASHING_FANG = 16146;
const BLOODFEST = 16164;
const DOUBLE_DOWN = 25760;
const READY_TO_RAISE = 5051;
const CONFESSION = 1219;
const COLLECTIVE_CASTER = 848;
const REPRISAL = 1193;

const synthetic = () => buildReport([new TextEncoder().encode(syntheticLog())]);
const report = (window: object) =>
  ({ names: {}, windows: [{ raidwides: [], ...window }] }) as unknown as Report;
const player = (n: number, o: Partial<ReportRow>) => ({
  player: n,
  abbreviation: "GNB",
  level: 100,
  effects: [],
  skills: [],
  ...o,
});
const skillsAt = (version: string, list: readonly SkillRow[]) =>
  reportAt(report({ rows: [player(1, { skills: list })] }), version).windows[0]
    ?.rows[0]?.skills as readonly SkillRow[];

test("the personal page and the gauges follow the version the report is shown for", () => {
  const read = report({
    durationMs: 60000,
    deaths: [],
    revives: [],
    downtime: [],
    rows: [
      player(1, { abbreviation: "RDM", statusEvents: [], cancels: [] }),
      player(2, { abbreviation: "WHM", statusEvents: [] }),
    ],
  });
  const at = (version: string) => {
    const window = reportAt(read, version).windows[0] as WindowReport;
    const rdm = personalAnalysis(window, 1);
    return {
      windows: rdm?.jobWindows,
      burst: rdm?.burst?.statuses.map((s) => s.effectId),
      lilies: playerGauges(window, 2)?.tracks.map((t) => t.steps[0]?.[1]),
    };
  };
  expect(at("7.3")).toMatchObject({ burst: [1239, 1971], lilies: [0, 0] });
  expect(at("7.3").windows).toBeInstanceOf(Array);
  expect(at("7.4")).toEqual({
    windows: undefined,
    burst: [1239],
    lilies: [3, 3],
  });
});

test("only a version with other rules changes a report, and the one read stays as it was", () => {
  const read = synthetic();
  const before = JSON.stringify(read);
  for (const version of ["", "7.3", "6.5", "other"])
    expect(reportAt(read, version)).toBe(read);
  for (const version of ["7.0", "7.2", "7.4", " 7.5 "]) {
    const shown = reportAt(read, version);
    expect(shown.windows.every((w) => w.patch === version.trim())).toBe(true);
    // The page keeps identities between renders by asking for the same report again.
    expect(reportAt(read, version)).toBe(shown);
  }
  expect(JSON.stringify(read)).toBe(before);
  expect(since(undefined, "7.3")).toBe(true);
  expect(since("7.4", "7.5")).toBe(false);
});

test("Gnashing Fang holds two charges and Bloodfest is back after 60 s since 7.4", () => {
  const cast = (
    id: number,
    times: number[],
    recastMs: number,
    gcd = false,
  ) => ({
    ...(skills(
      times.map((t) => [id, t]),
      gcd ? [id] : [],
    )[0] as SkillRow),
    recastMs,
    charges: 0,
  });
  const read = [
    cast(GNASHING_FANG, [30000, 32500], 30000, true),
    cast(BLOODFEST, [0, 60000], 120000),
  ];
  const uses = (version: string) =>
    cooldownUses(skillsAt(version, read), 120000, []);
  expect(uses("7.3")).toMatchObject([
    { actionId: GNASHING_FANG, charges: 1, early: 1 },
    { actionId: BLOODFEST, possible: 2, early: 1 },
  ]);
  expect(uses("7.4")).toMatchObject([
    { actionId: GNASHING_FANG, charges: 2, possible: 6, early: 0 },
    { actionId: BLOODFEST, possible: 3, early: 0 },
  ]);
  // A pet's action is never a player's.
  const pet = [{ ...(read[1] as SkillRow), pet: true }];
  expect(skillsAt("7.4", pet)[0]?.recastMs).toBe(120000);
});

test("Red Mage's ranged combo counts as GCDs from 7.4", () => {
  const read = skills([[45960, 0]], []).map((s) => ({
    ...s,
    kind: "other" as const,
  }));
  expect(skillsAt("7.3", read)[0]?.kind).toBe("other");
  expect(skillsAt("7.4", read)[0]).toMatchObject({ kind: "gcd", gcdMs: 1500 });
});

const cartridges = (
  patch: Patch,
  casts: [number, number][],
  spans: [number, number][],
  durationMs = 60000,
) =>
  simulateGauges(
    gaugeSpecs("GNB", patch) ?? [],
    skills(casts, [DOUBLE_DOWN, GNASHING_FANG]).map((s) => ({
      ...s,
      combo: s.times.map(() => true),
    })),
    [effect(READY_TO_RAISE, spans)],
    [],
    durationMs,
  )[0];

test("Bloodfest raises the cartridge cap to 6 while its status lasts, and the rest is lost", () => {
  // Three combos fill the gauge; Bloodfest adds 3; Double Down spends 2; one is over the cap at the end.
  const casts: [number, number][] = [
    [16145, 1000],
    [16145, 2000],
    [16145, 3000],
    [BLOODFEST, 4000],
    [DOUBLE_DOWN, 10000],
  ];
  const track = cartridges("7.4", casts, [[4100, 34100]]);
  expect(track?.max).toBe(6);
  expect(track?.steps).toEqual([
    [0, 0],
    [1000, 1],
    [2000, 2],
    [3000, 3],
    [4100, 6],
    [10000, 4],
    [34100, 3],
  ]);
  expect(track?.wasted).toBe(1);
  expect(track?.wastes).toEqual([[34100, 1]]);
  // The pull ending first loses nothing.
  expect(cartridges("7.4", casts, [[4100, 20000]], 20000)?.wasted).toBe(0);
  // 7.3 rules know neither the status nor the higher cap.
  expect(cartridges("7.3", casts, [])?.max).toBe(3);
});

test("the cartridge check follows the version", () => {
  const input = (patch?: Patch) =>
    jobInputOf({
      job: "GNB",
      skills: skills(
        [
          [16145, 1000],
          [16145, 2000],
          [16145, 3000],
          [BLOODFEST, 4000],
        ],
        [16145],
      ).map((s) => ({ ...s, combo: s.times.map(() => true) })),
      effects: [effect(READY_TO_RAISE, [[4000, 34000]])],
      ...(patch && { patch }),
    });
  // Bloodfest on a full gauge: all 3 lost at the cast before 7.4, at the end of the raised cap since.
  expect(ammo(input()).findings[0]).toMatchObject({ fromMs: 4000 });
  expect(ammo(input("7.4")).findings[0]).toMatchObject({ fromMs: 34000 });
});

test("White Mage starts with full lilies since 7.4", () => {
  const start = (patch?: Patch) =>
    Object.fromEntries(
      (gaugeSpecs("WHM", patch) ?? []).map((g) => [g.key, g.initial ?? 0]),
    );
  expect(start()).toEqual({ lily: 0, "blood-lily": 0 });
  expect(start("7.4")).toEqual({ lily: 3, "blood-lily": 3 });
});

test("Manafication is a damage window until 7.4 only", () => {
  expect(jobWindowRules("RDM")?.map((r) => r.key)).toContain("manafication");
  expect(jobWindowRules("RDM", "7.4")).toEqual([]);
  const row = {
    abbreviation: "RDM",
    level: 100,
    effects: [],
    skills: [],
  };
  const ids = (patch?: Patch) =>
    burstCheck(row, 60000, [], patch)?.statuses.map((s) => s.effectId);
  expect(ids()).toEqual([1239, 1971]);
  expect(ids("7.4")).toEqual([1239]);
});

test("every No Mercy expects Lion Heart since 7.4; other jobs keep their rules", () => {
  const lionHeart = (patch?: Patch) =>
    jobWindowRules("GNB", patch)
      ?.find((r) => r.key === "noMercy")
      ?.expect?.find((g) => g.actions[0] === 36939)?.per;
  expect(lionHeart()).toBe(0);
  expect(lionHeart("7.4")).toBe(1);
  expect(jobWindowRules("PLD", "7.5")).toBe(jobWindowRules("PLD"));
});

test("Painflare pays off from three targets since 7.5", () => {
  const on3 = (patch?: Patch) =>
    aoeUsage(
      jobInputOf({
        job: "SMN",
        skills: skills([[3578, 1000]], []).map((s) => ({
          ...s,
          enemies: [["40000001", "40000002", "40000003"]],
        })),
        ...(patch && { patch }),
      }),
    ).findings.length;
  expect([on3(), on3("7.4"), on3("7.5")]).toEqual([1, 1, 0]);
});

const raidwide = (
  coverage: { id: number; kind: string; count: number }[],
  mitigation: number[][],
) => ({
  offsetMs: 10000,
  hit: 4,
  coverage: coverage.map((c) => ({ ...c, name: String(c.id) })),
  unmitigated: !coverage.some((c) => c.count >= 2),
  targets: mitigation.map((m, i) => ({
    player: i + 1,
    damage: 1,
    left: 1,
    mitigation: m,
  })),
});
const raidwideAt = (version: string, r: object, confessed: number[]) =>
  reportAt(
    report({
      rows: [1, 2, 3, 4].map((n) =>
        player(n, {
          effects: confessed.includes(n)
            ? [{ ...effect(CONFESSION, [[9000, 19000]]), name: "Confession" }]
            : [effect(CONFESSION, [[10001, 19000]])],
        }),
      ),
      raidwides: [r],
    }),
    version,
  ).windows[0]?.raidwides[0] as WindowReport["raidwides"][number];

test("Confession counts as mitigation since 7.4, for the members who had it at the hit", () => {
  const read = raidwide(
    [{ id: REPRISAL, kind: "d", count: 1 }],
    [[REPRISAL], [], [], []],
  );
  expect(raidwideAt("7.3", read, [1, 2])).toBe(read);
  const at = raidwideAt("7.4", read, [1, 2]);
  expect(at.coverage).toEqual([
    { id: REPRISAL, name: "1193", kind: "d", count: 1 },
    { id: CONFESSION, name: "Confession", kind: "t", count: 2 },
  ]);
  expect(at.unmitigated).toBe(false);
  expect(at.targets?.map((t) => t.mitigation)).toEqual([
    [REPRISAL, CONFESSION],
    [CONFESSION],
    [],
    [],
  ]);
});

test("Collective Unconscious on its caster no longer mitigates since 7.4", () => {
  const read = raidwide(
    [{ id: COLLECTIVE_CASTER, kind: "t", count: 2 }],
    [[COLLECTIVE_CASTER], [COLLECTIVE_CASTER], [], []],
  );
  const at = raidwideAt("7.4", read, []);
  expect(at.coverage).toEqual([]);
  expect(at.unmitigated).toBe(true);
  expect(at.targets?.flatMap((t) => t.mitigation)).toEqual([]);
});

test("a region's version stands for the Global patch whose skills it ships", () => {
  expect(rulesFor("TraditionalChinese", "7.0")).toBe("7.2");
  expect(rulesFor("TraditionalChinese", "7.1")).toBe("7.2");
  expect(rulesFor("TraditionalChinese", "7.2")).toBe("7.3");
  expect(rulesFor("TraditionalChinese", "7.4")).toBeUndefined();
  for (const region of ["Chinese", "Korean"]) {
    expect(rulesFor(region, "7.0")).toBe("7.05");
    expect(rulesFor(region, "7.1")).toBe("7.1");
  }
  expect(rulesFor("Global", "7.0")).toBe("7.0");
  expect(rulesFor("elsewhere", "7.4")).toBeUndefined();
  // A shared report has no region: its version is already the one whose rules apply.
  expect(rulesFor("", "7.2")).toBe("7.2");
  const read = synthetic();
  expect(reportAt(read, "7.2", "TraditionalChinese")).toBe(read);
  expect(
    reportAt(read, "7.0", "TraditionalChinese").windows.every(
      (w) => w.patch === "7.2",
    ),
  ).toBe(true);
});

test("skills keep the recast and charges they had before 7.3", () => {
  const at = (
    id: number,
    now: Partial<SkillRow>,
    version: string,
    level = 100,
  ) => {
    const k = { ...(skills([[id, 0]], [])[0] as SkillRow), charges: 0, ...now };
    const row = reportAt(
      report({ rows: [player(1, { level, skills: [k] })] }),
      version,
    ).windows[0]?.rows[0]?.skills[0];
    return [row?.recastMs, row?.charges];
  };
  const lightspeed = { recastMs: 60000, charges: 2 };
  expect(at(3606, lightspeed, "7.0")).toEqual([90000, 0]);
  expect(at(3606, lightspeed, "7.0", 60)).toEqual([120000, 0]);
  expect(at(3606, lightspeed, "7.01")).toEqual([60000, 2]);
  const leyLines = { recastMs: 120000, charges: 2 };
  expect(at(3573, leyLines, "7.05")).toEqual([120000, 0]);
  expect(at(3573, leyLines, "7.1")).toEqual([120000, 2]);
  expect(at(7492, { recastMs: 5000 }, "7.05")).toEqual([10000, 0]);
  expect(at(7492, { recastMs: 5000 }, "7.1")).toEqual([5000, 0]);
  expect(at(37017, { recastMs: 55000 }, "7.0")).toEqual([60000, 0]);
  expect(at(24394, { recastMs: 5000 }, "7.2")).toEqual([15000, 0]);
  expect(at(24394, { recastMs: 5000 }, "7.3")).toEqual([5000, 0]);
});

test("area skills keep the targets they needed before 7.3", () => {
  const wasted = (job: string, id: number, targets: number, patch?: Patch) =>
    aoeUsage(
      jobInputOf({
        job,
        skills: skills([[id, 1000]], [id]).map((s) => ({
          ...s,
          enemies: [
            Array.from({ length: targets }, (_, i) => `4000000${i + 1}`),
          ],
        })),
        ...(patch && { patch }),
      }),
    ).findings.length;
  // Two targets were enough for Bioblaster, three for Tri-disaster.
  expect([wasted("MCH", 16499, 2, "7.2"), wasted("MCH", 16499, 2)]).toEqual([
    0, 1,
  ]);
  expect([wasted("SMN", 25826, 3, "7.2"), wasted("SMN", 25826, 3)]).toEqual([
    0, 1,
  ]);
  // Painflare: three until 7.2, four in 7.2.
  expect([
    wasted("SMN", 3578, 3, "7.1"),
    wasted("SMN", 3578, 3, "7.2"),
  ]).toEqual([0, 1]);
});

test("job rules follow the version before 7.3 too", () => {
  const doubleDown = (patch?: Patch) =>
    simulateGauges(
      gaugeSpecs("GNB", patch) ?? [],
      skills(
        [
          [16145, 1000],
          [16145, 2000],
          [DOUBLE_DOWN, 3000],
        ],
        [16145, DOUBLE_DOWN],
      ).map((s) => ({ ...s, combo: s.times.map(() => true) })),
      [],
      [],
      10000,
    )[0]?.spent;
  expect(doubleDown("7.05")).toBe(2);
  expect(doubleDown("7.1")).toBe(1);
  const nastronds = (patch?: Patch) =>
    jobWindowRules("DRG", patch)
      ?.flatMap((r) => r.expect ?? [])
      .find((g) => g.actions[0] === 7400)?.per;
  expect(nastronds("7.05")).toBe(3);
  expect(nastronds("7.1")).toBe(1);
  expect(jobWindowRules("PCT", "7.1")).toHaveLength(1);
  expect(jobWindowRules("PCT", "7.2")).toEqual([]);
});

test("a job whose rules start later is left out, with the version it starts from", () => {
  const read = report({
    durationMs: 60000,
    deaths: [],
    revives: [],
    downtime: [],
    enemyDeaths: [],
    rows: ["MNK", "SAM", "VPR", "BLM", "WAR"].map((abbreviation, i) =>
      player(i + 1, { abbreviation, statusEvents: [], cancels: [], heals: [] }),
    ),
  });
  const at = (version: string, n: number) =>
    personalAnalysis(reportAt(read, version).windows[0] as WindowReport, n);
  expect(at("7.0", 1)).toMatchObject({
    partial: "version",
    checksFrom: "7.01",
    jobWindows: "version",
    job: undefined,
    gauges: { tracks: [], missing: { key: "version", from: "7.01" } },
  });
  expect(at("7.01", 1)?.partial).toBeUndefined();
  expect(at("7.01", 2)?.job).toBeUndefined();
  expect(at("7.05", 2)?.job).toBeDefined();
  expect(at("7.01", 3)?.partial).toBe("version");
  // Black Mage loses its cycles and DoTs only.
  expect(at("7.1", 4)).toMatchObject({
    partial: "version",
    checksFrom: "7.2",
    blm: undefined,
    triplecast: undefined,
    dots: undefined,
  });
  expect(at("7.1", 4)?.job?.goals.map((g) => g.key)).toContain(
    "job.BLM.tincture",
  );
  expect(at("7.2", 4)?.blm).toBeDefined();
  expect(at("7.0", 5)?.partial).toBeUndefined();
});
