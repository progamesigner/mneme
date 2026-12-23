import { actionInfo } from "@review/source-act";
import { expect, test } from "vitest";
import { cooldownUses, defensiveUses, heldCooldowns } from "./cooldowns";
import { DEFENSIVE_ROWS } from "./defensive-data";
import type { SkillRow } from "./report";

const DURATION = 600000;
// Battle Voice, True North and Arcane Circle: support cooldowns that are not defensives.
const SUPPORT = [118, 7546, 24405];

const skill = (actionId: number, times: number[], damage: number) => {
  const info = actionInfo(actionId, 100);
  return {
    actionId,
    name: `a${actionId}`,
    kind: info?.kind ?? "ogcd",
    times,
    casts: times.length,
    recastMs: info?.recastMs ?? 60000,
    charges: info?.charges ?? 0,
    group: info?.group,
    levelCap: info?.levelCap ?? true,
    damage,
  } as unknown as SkillRow;
};

test("every held cooldown is in exactly one of the cooldown and defensives tables, for every job", () => {
  const jobs = DEFENSIVE_ROWS.trim()
    .split("\n")
    .map((line) => line.split(" ")[0] ?? "");
  expect(jobs.length).toBeGreaterThan(20);
  for (const job of jobs) {
    const ids = (
      DEFENSIVE_ROWS.trim()
        .split("\n")
        .find((l) => l.startsWith(`${job} `)) ?? ""
    )
      .split(" ")
      .slice(1)
      .map(Number);
    // Each defensive used once early, so all of them are held later; ten damage cooldowns held less.
    const damage = Array.from({ length: 10 }, (_, i) =>
      skill(900000 + i, [30000 + i * 1000], 1),
    );
    const skills = [
      ...ids.map((id) => skill(id, [5000], 0)),
      ...SUPPORT.filter((id) => !ids.includes(id)).map((id) =>
        skill(id, [5000], 0),
      ),
      ...damage,
    ];
    const all = cooldownUses(skills, DURATION, [], 100).filter(
      (u) => u.heldMs > 0,
    );
    const left = heldCooldowns(all, defensiveUses(job, skills, DURATION, 100));
    const leftIds = new Set(left.flatMap((u) => u.actionIds));
    const rightIds = new Set(ids);
    expect(
      [...leftIds].filter((id) => rightIds.has(id)),
      `${job} in both`,
    ).toEqual([]);
    const shown = new Set([...leftIds, ...rightIds]);
    expect(
      all.flatMap((u) => u.actionIds).filter((id) => !shown.has(id)),
      `${job} in neither`,
    ).toEqual([]);
    for (const id of SUPPORT.filter((s) => !rightIds.has(s)))
      expect(leftIds.has(id), `${job} keeps ${id}`).toBe(true);
    // The 8-row cap applies after the defensives are gone: damage cooldowns fill all eight rows.
    expect(
      left.slice(0, 8).every((u) => u.dealsDamage),
      `${job} fills the cap`,
    ).toBe(true);
  }
});
