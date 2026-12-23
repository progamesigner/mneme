import { actionInfo } from "@review/source-act";
import { expect, test } from "vitest";
import { designSoulGains, JOB_GAUGES, playerGauges } from "./job-gauges";
import type { WindowReport } from "./report";

// Auto attack (7) is not a player action in the XIVAPI sheet but is logged as one; Oath counts it.
const AUTO_ATTACK = 7;
// Red Mage's ranged combo, new in 7.4: the action table is the 7.3 one.
const NEW_IN_7_4 = [45960, 45961, 45962];
test("every rule names actions from the player action table", () => {
  const unknown = Object.entries(JOB_GAUGES).flatMap(([job, g]) =>
    g.gauges.flatMap((s) =>
      s.rules.flatMap((r) =>
        r.on.startsWith("pet")
          ? []
          : r.ids
              .filter(
                (id) =>
                  id !== AUTO_ATTACK &&
                  !NEW_IN_7_4.includes(id) &&
                  !actionInfo(id),
              )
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
  expect(playerGauges(window("BRD", 10000), 1)?.missing).toEqual({
    key: "brd",
  });
});

test("a player below level 70 gets no gauges, only the reason; an unknown level is treated as 100", () => {
  expect(playerGauges(window("WAR", 10000, 50), 1)).toEqual({
    tracks: [],
    missing: { key: "synced", level: 50 },
  });
  expect(playerGauges(window("WAR", 10000, undefined), 1)?.tracks).toHaveLength(
    1,
  );
});

const dd = (
  kind: "add" | "remove",
  targetId: string,
  at: number,
  durationMs?: number,
) =>
  ({
    kind,
    effectId: 2586,
    self: false,
    targetId,
    at,
    durationMs,
    count: 0,
  }) as const;

test("Death's Design on an enemy that dies gives 10 Soul when the debuff ends early or at the death", () => {
  const events = [
    // A: removed at 10 s with 21 s left, dies at 13 s: gain at 10 s.
    dd("add", "4000000A", 1000, 30000),
    dd("remove", "4000000A", 10000),
    // B: still on at its death at 20 s: gain at 20 s.
    dd("add", "4000000B", 15000, 30000),
    // C: ran out (removed at its natural end), dies 2 s later: no gain.
    dd("add", "4000000C", 1000, 30000),
    dd("remove", "4000000C", 31000),
    // D: removed early, but dies 6 s later (past 5 s): no gain.
    dd("add", "4000000D", 1000, 30000),
    dd("remove", "4000000D", 20000),
  ];
  const deaths = [
    { targetId: "4000000A", offsetMs: 13000 },
    { targetId: "4000000B", offsetMs: 20000 },
    { targetId: "4000000C", offsetMs: 33000 },
    { targetId: "4000000D", offsetMs: 26000 },
    // A second death line for A gives nothing more.
    { targetId: "4000000A", offsetMs: 14000 },
  ];
  expect(designSoulGains(events, deaths)).toEqual([
    { at: 10000, key: "soul", delta: 10 },
    { at: 20000, key: "soul", delta: 10 },
  ]);
});

test("playerGauges adds the Death's Design gains to the RPR Soul replay", () => {
  const w = {
    durationMs: 30000,
    deaths: [],
    enemyDeaths: [{ targetId: "4000000A", offsetMs: 13000 }],
    rows: [
      {
        player: 1,
        abbreviation: "RPR",
        level: 100,
        effects: [],
        statusEvents: [
          dd("add", "4000000A", 1000, 30000),
          dd("remove", "4000000A", 10000),
        ],
        skills: [],
      },
    ],
  } as unknown as WindowReport;
  expect(playerGauges(w, 1)?.tracks[0]?.steps).toEqual([
    [0, 0],
    [10000, 10],
  ]);
});

test("a Spinning Scythe that hits nothing gives no Soul", () => {
  const w = {
    durationMs: 30000,
    deaths: [],
    enemyDeaths: [],
    rows: [
      {
        player: 1,
        abbreviation: "RPR",
        level: 100,
        effects: [],
        statusEvents: [],
        skills: [
          {
            actionId: 24376,
            pet: false,
            kind: "gcd",
            times: [1000, 4000],
            combo: [false, false],
            hit: [false, true],
          },
        ],
      },
    ],
  } as unknown as WindowReport;
  expect(playerGauges(w, 1)?.tracks[0]?.steps).toEqual([
    [0, 0],
    [4000, 10],
  ]);
});
