import { expect, test, vi } from "vitest";
import { gcdIdle } from "./gcd";
import { playerGauges } from "./job-gauges";
import { jobResult, verifiedKeys } from "./jobs";
import { personalAnalysis, playerAdvice } from "./personal";
import { buildReport } from "./report";

vi.mock("./job-gauges", async (load) => {
  const real = await load<typeof import("./job-gauges")>();
  return { ...real, playerGauges: vi.fn(real.playerGauges) };
});

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const combatant = (id: string, job: number) =>
  `03|${T(0)}|${id}|Name|${job.toString(16)}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
// Infuriate (52) on an enemy, so the warrior has a gauge.
const hit = (s: number) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  const pairs = ["3", "100000", ...Array(14).fill("0")];
  return `21|${T(s)}|10000001|A|34|Infuriate|40000001|B|${[...pairs, ...tail].join("|")}|c\n`;
};
const report = buildReport([
  new TextEncoder().encode(
    combatant("10000001", 21) +
      combat(1, true) +
      hit(2) +
      hit(9) +
      combat(20, false),
  ),
]);
const window = report.windows[0];
const never = (): never => {
  throw Error("no row");
};

test("a player's analysis is computed once per window object and matches the single analyses", () => {
  if (!window) throw Error("no window");
  const a = personalAnalysis(window, 1);
  expect(personalAnalysis(window, 1)).toBe(a);
  expect(personalAnalysis(window, 7)).toBeUndefined();
  expect(a?.idle).toEqual(gcdIdle(a?.row.skills ?? [], [], window.downtime));
  expect(a?.advice).toEqual(playerAdvice(window, 1));
  expect(a?.gauges).toEqual(playerGauges(window, 1));
  expect(a?.gauges?.tracks).toHaveLength(1);
  expect(a?.gauges).toBe(a?.gauges);
  // Job goals and findings (jobs/), with the job's list of rules checked on real logs.
  expect(a?.job).toEqual(jobResult(window, a?.row ?? never()));
  expect(a?.job?.goals.map((g) => g.key)).toContain("job.WAR.surgingTempest");
  expect(a?.jobVerified).toEqual(verifiedKeys("WAR"));
  // Another window object (a new snapshot) gets its own analysis.
  expect(personalAnalysis({ ...window }, 1)).not.toBe(a);
});

test("gauges are simulated only when read, and once", () => {
  if (!window) throw Error("no window");
  const copy = { ...window };
  vi.mocked(playerGauges).mockClear();
  const a = personalAnalysis(copy, 1);
  void [
    a?.advice,
    a?.idle,
    a?.weaves,
    a?.cooldowns,
    a?.defensives,
    a?.statuses,
  ];
  expect(playerGauges).not.toHaveBeenCalled();
  void [a?.gauges, a?.gauges];
  expect(playerGauges).toHaveBeenCalledTimes(1);
});

test("a PvP match skips job checks, burst, gauges and defensives, and says why", () => {
  // Heavy Swing (PvP, 29074): an action the game data marks IsPvP.
  const pvpHit = (s: number) =>
    hit(s).replace("|34|Infuriate|", "|7192|Heavy Swing|");
  const pvp = buildReport([
    new TextEncoder().encode(
      combatant("10000001", 21) +
        combat(1, true) +
        pvpHit(2) +
        pvpHit(9) +
        combat(20, false),
    ),
  ]).windows[0];
  if (!pvp || !window) throw Error("no window");
  const a = personalAnalysis(pvp, 1);
  expect(a?.pvp).toBe(true);
  expect(a?.jobWindows).toBe("pvp");
  expect([a?.job, a?.burst, a?.burstRows, a?.procs, a?.dots]).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
  expect(a?.defensives).toEqual([]);
  expect(a?.gauges).toEqual({ tracks: [], missing: { key: "pvp" } });
  // Damage and deaths stay: they are read the same way in PvP.
  expect(a?.row.damage).toBeGreaterThan(0);
  // A PvE window of the same player is unchanged.
  expect(personalAnalysis(window, 1)?.pvp).toBe(false);
});
