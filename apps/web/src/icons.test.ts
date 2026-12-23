import { expect, test } from "vitest";
import { actionIcon, jobIcon, mitigationIcon } from "./icons";
import { MITIGATION_ICON_ROWS } from "./mitigation-icon-data";

const asset = (path: string) =>
  `https://v2.xivapi.com/api/asset?path=${path}&format=webp&version=a6763f1ad063eb10`;

test("actions and jobs link to their game icons on XIVAPI at the pinned game version", () => {
  expect(actionIcon(25859)).toBe(asset("ui/icon/002000/002646.tex")); // Glare III
  expect(jobIcon("WHM")).toBe(asset("ui/icon/062000/062124.tex"));
  expect(jobIcon("PCT")).toBe(asset("ui/icon/062000/062142.tex"));
  expect(actionIcon(7)).toBeUndefined(); // auto attack is not a player action in the table
  expect(jobIcon("unknown")).toBeUndefined();
});

test("each mitigation status maps to a player action with an icon, the one players know it by", () => {
  for (const line of MITIGATION_ICON_ROWS.trim().split("\n")) {
    const [status, action] = line.split(" ").map(Number);
    expect(actionIcon(action ?? 0), line).toBeDefined();
    expect(mitigationIcon(status ?? 0)).toBe(actionIcon(action ?? 0));
  }
  expect(mitigationIcon(2680)).toBe(actionIcon(25751)); // Stem the Tide: Bloodwhetting
  expect(mitigationIcon(1191)).toBe(actionIcon(7531)); // Rampart
  expect(mitigationIcon(317)).toBe(actionIcon(16538)); // Fey Illumination: the scholar's, not the fairy's
  expect(mitigationIcon(3365)).toBe(actionIcon(24310)); // Holosakos: Holos applies it
});

// Party and personal mitigation statuses of the current jobs, as found in raidwide coverage.
const PARTY_MITIGATION = [
  89, 168, 297, 298, 299, 317, 488, 746, 848, 849, 1175, 1176, 1178, 1179, 1191,
  1193, 1195, 1203, 1218, 1232, 1362, 1457, 1826, 1834, 1856, 1858, 1873, 1894,
  1898, 1918, 1944, 1951, 2596, 2597, 2607, 2608, 2609, 2612, 2613, 2618, 2619,
  2674, 2675, 2678, 2679, 2680, 2682, 2707, 2708, 3003, 3365, 3686, 3687, 3829,
  3830, 3832, 3853, 3854, 3890, 3892, 3903,
];
// Tank limit breaks are no player action with an icon; their tiles show the name's first character.
const NO_ICON = [863, 864];

test("every party and personal mitigation status has an icon, or is a listed exception", () => {
  for (const id of PARTY_MITIGATION)
    expect(mitigationIcon(id), String(id)).toBeDefined();
  for (const id of NO_ICON) expect(mitigationIcon(id)).toBeUndefined();
});
