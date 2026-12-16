import { expect, test } from "vitest";
import { comboIssues } from "./combos";
import { effect, skills } from "./test-fixtures";

// SAM: Hakaze 7477 -> Jinpu 7478 -> Gekko 7481; Shifu 7479 -> Kasha 7482; Yukikaze 7480 from Hakaze.
const GCDS = [7477, 7478, 7479, 7480, 7481, 7482, 7490];
const sam = (
  casts: [number, number][],
  options: {
    deaths?: number[];
    downtime?: [number, number][];
    meikyo?: [number, number][];
  } = {},
) =>
  comboIssues(
    "SAM",
    skills(casts, GCDS),
    options.meikyo ? [effect(1233, options.meikyo)] : [],
    options.deaths ?? [],
    options.downtime ?? [],
  ).map((i) => `${i.type}:${i.actionId}@${i.at}`);

test("finished combos raise nothing", () => {
  expect(
    sam([
      [7477, 1000],
      [7478, 3500],
      [7481, 6000],
      [7477, 8500],
      [7479, 11000],
      [7482, 13500],
    ]),
  ).toEqual([]);
});

test("a later step with no combo is uncomboed; a starter mid-combo breaks it", () => {
  expect(sam([[7481, 1000]])).toEqual(["uncomboed:7481@1000"]);
  expect(
    sam([
      [7477, 1000],
      [7478, 3500],
      [7477, 6000],
      [7478, 8500],
      [7481, 11000],
    ]),
  ).toEqual(["break:7477@6000"]);
  // A step from the wrong combo also breaks.
  expect(
    sam([
      [7477, 1000],
      [7478, 3500],
      [7482, 6000],
    ]),
  ).toEqual(["break:7482@6000"]);
});

test("a combo left for 30 s times out, unless downtime ran up to that moment", () => {
  expect(
    sam([
      [7477, 1000],
      [7478, 3500],
      [7481, 40000],
    ]),
  ).toEqual(["timeout:7481@40000", "uncomboed:7481@40000"]);
  expect(
    sam(
      [
        [7477, 1000],
        [7478, 3500],
        [7477, 40000],
      ],
      { downtime: [[20000, 33000]] },
    ),
  ).toEqual([]);
});

test("a death drops the combo without an issue; a step that hit nothing fails it", () => {
  expect(
    sam(
      [
        [7477, 1000],
        [7478, 3500],
        [7477, 9000],
      ],
      { deaths: [5000] },
    ),
  ).toEqual([]);
  const missed = skills(
    [
      [7477, 1000],
      [7478, 3500],
    ],
    GCDS,
  ).map((s) => (s.actionId === 7478 ? { ...s, hit: [false] } : s));
  expect(comboIssues("SAM", missed, [], [], []).map((i) => i.type)).toEqual([
    "failed",
  ]);
});

test("SAM: steps under Meikyo Shisui need no combo; Meikyo itself breaks a running combo", () => {
  expect(
    sam(
      [
        [7481, 1000],
        [7482, 3500],
        [7480, 6000],
      ],
      { meikyo: [[500, 8000]] },
    ),
  ).toEqual([]);
  // The third step is stamped with the status removal.
  expect(
    sam(
      [
        [7481, 1000],
        [7482, 3500],
        [7480, 6000],
      ],
      { meikyo: [[500, 6000]] },
    ),
  ).toEqual([]);
  expect(
    sam([
      [7477, 1000],
      [7499, 2000],
      [7478, 3500],
    ]),
  ).toEqual(["break:7499@2000", "uncomboed:7478@3500"]);
  // Other jobs do not treat Meikyo as a breaker (xivanalysis only hooks it for SAM); it deals no damage.
  const drg = skills(
    [
      [7477, 1000],
      [7499, 2000],
      [7478, 3500],
    ],
    GCDS,
  ).map((s) => (s.actionId === 7499 ? { ...s, hit: [false] } : s));
  expect(comboIssues("DRG", drg, [], [], [])).toEqual([]);
});

test("RDM: Manafication and the start of a hard cast break the melee combo", () => {
  // Enchanted Riposte 7527 -> Zwerchhau 7528; Jolt III 37004 is hard-cast for 2 s.
  const rdm = skills(
    [
      [7527, 1000],
      [7521, 2000],
      [7528, 3500],
    ],
    [7527, 7528],
  );
  expect(
    comboIssues("RDM", rdm, [], [], []).map((i) => `${i.type}:${i.actionId}`),
  ).toEqual(["break:7521", "uncomboed:7528"]);
  const jolt = skills(
    [
      [7527, 1000],
      [37004, 5000],
    ],
    [7527, 37004],
  ).map((s) =>
    s.actionId === 37004 ? { ...s, starts: [3000], castMs: [2000] } : s,
  );
  expect(
    comboIssues("RDM", jolt, [], [], []).map((i) => `${i.type}:${i.at}`),
  ).toEqual(["break:3000"]);
});

test("VPR AoE: Bloodied Maw ends the combo, so the next Steel Maw starts a new one", () => {
  // Steel Maw 34614 -> Hunter's Bite 34616 -> Bloodied Maw 34619 (its data block opens on its own line).
  const vpr = [34614, 34616, 34619];
  expect(
    comboIssues(
      "VPR",
      skills(
        [
          [34614, 1000],
          [34616, 3500],
          [34619, 6000],
          [34614, 8500],
        ],
        vpr,
      ),
      [],
      [],
      [],
    ),
  ).toEqual([]);
});
