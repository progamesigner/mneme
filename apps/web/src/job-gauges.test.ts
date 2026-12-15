import { actionInfo } from "@review/source-act";
import { expect, test } from "vitest";
import { JOB_GAUGES, playerGauges } from "./job-gauges";
import type { WindowReport } from "./report";

// Auto attack (7) is not a player action in the XIVAPI sheet but is logged as one; Oath counts it.
const AUTO_ATTACK = 7;
test("every rule names actions from the player action table", () => {
  const unknown = Object.entries(JOB_GAUGES).flatMap(([job, g]) =>
    g.gauges.flatMap((s) =>
      s.rules.flatMap((r) =>
        r.on.startsWith("pet")
          ? []
          : r.ids
              .filter((id) => id !== AUTO_ATTACK && !actionInfo(id))
              .map((id) => `${job} ${s.key} ${id}`),
      ),
    ),
  );
  expect(unknown).toEqual([]);
});

test("all 21 jobs have a table, and a job without gauges says why", () => {
  expect(Object.keys(JOB_GAUGES).sort()).toHaveLength(21);
  for (const g of Object.values(JOB_GAUGES))
    if (g.gauges.length === 0) expect(g.missing).toBeTruthy();
});

const window = (
  abbreviation: string,
  durationMs: number | undefined,
  level: number | undefined = 100,
) =>
  ({
    durationMs,
    deaths: [{ player: 1, offsetMs: 3000 }],
    rows: [
      {
        player: 1,
        abbreviation,
        level,
        effects: [],
        skills: [
          {
            actionId: 52,
            pet: false,
            kind: "ogcd",
            times: [1000, 5000],
            combo: [false, false],
            hit: [false, false],
          },
        ],
      },
    ],
  }) as unknown as WindowReport;

test("playerGauges replays a row with its deaths; other jobs and open windows give nothing", () => {
  const g = playerGauges(window("WAR", 10000), 1);
  // Infuriate +50, death at 3 s empties it, Infuriate again.
  expect(g?.tracks[0]?.steps).toEqual([
    [0, 0],
    [1000, 50],
    [3000, 0],
    [5000, 50],
  ]);
  expect(playerGauges(window("WAR", undefined), 1)).toBeUndefined();
  expect(playerGauges(window("unknown", 10000), 1)).toBeUndefined();
  expect(playerGauges(window("BRD", 10000), 1)?.missing).toBeTruthy();
});

test("a player below level 100 gets no gauges, only the reason; an unknown level is treated as 100", () => {
  expect(playerGauges(window("WAR", 10000, 50), 1)).toEqual({
    tracks: [],
    missing:
      "這場同步到 50 級；量譜規則是 100 級的（低等級的技能與增量不同），因此不推算。",
  });
  expect(playerGauges(window("WAR", 10000, undefined), 1)?.tracks).toHaveLength(
    1,
  );
});
