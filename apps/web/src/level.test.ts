import { expect, test } from "vitest";
import { burstCheck, burstRecastMs } from "./burst";
import { defensiveUses } from "./cooldowns";
import { simulateGauges } from "./gauges";
import { gaugeSpecs } from "./job-gauges";
import { JOB_RULES, jobResult } from "./jobs";
import { jobInputOf } from "./jobs/fixture";
import { learned, MIN_LEVEL } from "./level";
import type { Patch } from "./patch";
import { personalAnalysis } from "./personal";
import type { OwnStatus } from "./report";
import { comboIssues } from "./rotation/combos";
import { dotCheck } from "./rotation/dots";
import { procCheck } from "./rotation/procs";
import { effect, skills } from "./rotation/test-fixtures";

// Casts that all land and continue their combo.
const landed = (casts: [number, number][]) =>
  skills(casts, []).map((s) => ({ ...s, combo: s.times.map(() => true) }));
const gauge = (
  job: string,
  key: string,
  level: number,
  casts: [number, number][],
  o: { patch?: Patch; effects?: ReturnType<typeof effect>[]; ms?: number } = {},
) =>
  simulateGauges(
    gaugeSpecs(job, o.patch, level) ?? [],
    landed(casts),
    o.effects ?? [],
    [],
    o.ms ?? 60000,
  ).find((t) => t.key === key);

test("an action counts as learned from its level", () => {
  expect([learned(36920, 91), learned(36920, 92)]).toEqual([false, true]);
  expect(learned(36920)).toBe(true);
  expect(learned(7, 1)).toBe(true);
  // Dark Missionary moved from level 76 to 66 in 7.1.
  expect([learned(16471, 70), learned(16471, 70, "7.05")]).toEqual([
    true,
    false,
  ]);
});

test("defensives a synced player has not learned are not listed as unused", () => {
  const ids = (job: string, level: number, patch?: Patch) =>
    defensiveUses(job, [], 60000, level, patch).map((d) => d.actionId);
  expect(ids("PLD", 100)).toContain(36920);
  // Sentinel stands in for Guardian; below its own level nothing does.
  expect(ids("PLD", 70)).toContain(17);
  expect(ids("PLD", 70)).not.toContain(36920);
  expect(ids("PLD", 30)).toEqual([7531, 7535]);
  expect(ids("WAR", 80)).toEqual([
    43, 44, 3551, 7388, 16464, 40, 3552, 7531, 7535,
  ]);
  expect(ids("WHM", 70)).toEqual([3569, 7432, 7433]);
  // Physis stands in for Physis II below level 60.
  expect(ids("SGE", 50)).toContain(24288);
  expect(ids("SGE", 60)).toContain(24302);
  expect(ids("DRK", 70, "7.05")).not.toContain(16471);
  expect(
    defensiveUses("PLD", [], 60000, 70).find((d) => d.actionId === 17)?.name,
  ).toBe("Sentinel");
});

test("gauges a level does not have are left out, and caps follow the level", () => {
  const keys = (job: string, level: number) =>
    gaugeSpecs(job, undefined, level)?.map((g) => g.key);
  expect([keys("DRG", 89), keys("DRG", 90)]).toEqual([[], ["focus"]]);
  expect([keys("WHM", 73), keys("WHM", 74)]).toEqual([
    ["lily"],
    ["lily", "blood-lily"],
  ]);
  expect([keys("SAM", 79), keys("RPR", 79)]).toEqual([["kenki"], ["soul"]]);
  expect([keys("VPR", 81), keys("VPR", 82), keys("VPR", 90)]).toEqual([
    [],
    ["coil"],
    ["coil", "offerings"],
  ]);
  expect(keys("PCT", 70)).toEqual(["palette"]);
  const cap = (job: string, level: number, patch?: Patch) =>
    gaugeSpecs(job, patch, level)?.[0]?.max;
  expect([70, 80, 98].map((l) => cap("BLM", l))).toEqual([1, 2, 3]);
  expect([82, 88].map((l) => cap("VPR", l))).toEqual([2, 3]);
  expect([87, 88].map((l) => cap("GNB", l))).toEqual([2, 3]);
});

test("gauge gains follow the level", () => {
  const mythril = (level: number) =>
    gauge("WAR", "beast", level, [[16462, 1000]])?.generated;
  expect([mythril(73), mythril(74)]).toEqual([0, 20]);
  const aeolian = (level: number) =>
    gauge("NIN", "ninki", level, [[2255, 1000]])?.generated;
  expect([77, 78, 84].map(aeolian)).toEqual([5, 10, 15]);
  // Hot Shot, Rook Autoturret, Edge of Darkness and Fuga stand in for later skills.
  expect(
    gauge("MCH", "battery", 70, [
      [2872, 1000],
      [2872, 2000],
      [2872, 3000],
      [2864, 4000],
    ]),
  ).toMatchObject({ generated: 60, spent: 60, shortfall: 0 });
  expect(gauge("DRK", "darkside", 70, [[16467, 1000]])?.down).toEqual([
    [31000, 60000],
  ]);
  expect(gauge("SAM", "kenki", 70, [[7483, 1000]])?.generated).toBe(5);
});

test("Delirium below level 96 frees Bloodspiller", () => {
  const at = (statuses: ReturnType<typeof effect>[]) =>
    gauge("DRK", "blood", 70, [[7392, 2000]], { effects: statuses })?.shortfall;
  expect(at([])).toBe(50);
  expect(at([effect(1972, [[1000, 16000]])])).toBe(0);
});

test("Bloodfest gives two cartridges below level 88, over a cap of four since 7.4", () => {
  const casts: [number, number][] = [
    [16145, 1000],
    [16145, 2000],
    [16164, 3000],
  ];
  expect(gauge("GNB", "cartridge", 80, casts)).toMatchObject({
    max: 2,
    wasted: 2,
  });
  expect(
    gauge("GNB", "cartridge", 80, casts, {
      patch: "7.4",
      effects: [effect(5051, [[3000, 33000]])],
      ms: 20000,
    }),
  ).toMatchObject({ max: 4, generated: 4, wasted: 0 });
});

test("burst lists what the level has", () => {
  const ids = (abbreviation: string, level: number, patch?: Patch) =>
    burstCheck(
      { abbreviation, level, effects: [], skills: [] },
      60000,
      [],
      patch,
    )?.statuses.map((s) => s.effectId);
  expect(ids("NIN", 100)).toEqual([3906]);
  expect(ids("NIN", 70)).toEqual([3254]);
  expect(ids("DRK", 70)).toEqual([742, 1972]);
  expect(ids("BRD", 70)).toEqual([141, 125]);
  expect(ids("RPR", 70)).toEqual([]);
  expect([ids("RDM", 77), ids("RDM", 78)]).toEqual([[1239], [1239, 1971]]);
  expect(ids("NIN", 69)).toBeUndefined();
  expect(burstRecastMs(3254, 70)).toBe(60000);
});

test("a combo ends at the last step the level has", () => {
  const at = (level: number, casts: [number, number][], job = "DRG") =>
    comboIssues(job, landed(casts), [], [], [], level).map((i) => i.type);
  // Doom Spike, Sonic Thrust, Doom Spike: Coerthan Torment follows only from level 72.
  const spikes: [number, number][] = [
    [86, 1000],
    [7397, 3500],
    [86, 6000],
  ];
  expect(at(70, spikes)).toEqual([]);
  expect(at(72, spikes)).toEqual(["break"]);
  // Fuga starts Samurai's area combo until Fuko replaces it.
  const fuga: [number, number][] = [
    [7483, 1000],
    [7484, 3500],
    [7483, 6000],
    [7485, 8500],
  ];
  expect(at(70, fuga, "SAM")).toEqual([]);
});

const own = (
  kind: "add" | "remove",
  effectId: number,
  at: number,
  self: boolean,
): OwnStatus => ({
  kind,
  effectId,
  self,
  targetId: self ? "10000001" : "40000001",
  at,
  durationMs: kind === "add" ? 30000 : undefined,
  count: 0,
});

test("DoTs are the ones the level has", () => {
  const ids = (job: string, level: number) =>
    dotCheck(job, [], 60000, level)?.rows.map((r) => r.statusId);
  expect([ids("AST", 71), ids("AST", 72)]).toEqual([[843], [1881]]);
  expect([ids("SGE", 71), ids("SGE", 72), ids("SGE", 82)]).toEqual([
    [2614],
    [2615],
    [2616, 3897],
  ]);
  expect(ids("BLM", 91)).toEqual([163, 1210]);
  expect(ids("BRD", 70)).toEqual(ids("BRD", 100));
  // Chaos Thrust lasts 24 s: open at the end, it runs that long.
  expect(dotCheck("DRG", [own("add", 118, 0, false)], 48000, 70)?.percent).toBe(
    50,
  );
});

test("Wide Volley uses Hawk's Eye", () => {
  const check = procCheck(
    "BRD",
    skills([[36974, 2000]], [36974]),
    [own("add", 3861, 1000, true), own("remove", 3861, 2000, true)],
    [],
    [],
    [],
    60000,
  );
  expect(check?.rows).toMatchObject([{ gained: 1, used: 1, dropped: 0 }]);
});

test("a synced player gets only the job checks that hold at the level", () => {
  const goals = (job: string, level: number, patch?: Patch) => {
    const i = jobInputOf({ job, level, ...(patch && { patch }) });
    const row = { ...i.row, cancels: [], heals: [] };
    return jobResult(i.window, row)?.goals.map((g) => g.key);
  };
  expect(goals("DRG", 69)).toBeUndefined();
  expect(goals("DRG", 70)).toEqual(["job.DRG.powerSurge", "job.DRG.tincture"]);
  expect(goals("DRG", 72)).toContain("job.DRG.lifeSurge");
  expect(goals("SAM", 70, "7.01")).toBeUndefined();
  for (const [job, rules] of Object.entries(JOB_RULES))
    for (const [module, level] of rules.synced ?? []) {
      expect(rules.modules, job).toContain(module);
      expect(level).toBeGreaterThanOrEqual(MIN_LEVEL);
    }
});

test("the personal page judges a synced player by level and says what is left out", () => {
  const at = (level: number) => {
    const i = jobInputOf({ job: "WHM", level });
    const row = { ...i.row, player: 1, cancels: [], heals: [] };
    return personalAnalysis({ ...i.window, rows: [row] } as never, 1);
  };
  expect(at(70)).toMatchObject({ partial: "synced", jobVerified: [] });
  expect(at(70)?.dots).toBeDefined();
  expect(at(70)?.gauges?.tracks.map((t) => t.key)).toEqual(["lily"]);
  expect(at(69)).toMatchObject({
    partial: "synced",
    job: undefined,
    dots: undefined,
    burst: undefined,
    gauges: { tracks: [], missing: { key: "synced", level: 69 } },
  });
  expect(at(100)?.partial).toBeUndefined();
});
