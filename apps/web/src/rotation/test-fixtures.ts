import type { EffectUptime, SkillRow } from "../report";
import { JOB_WINDOWS } from "./jobs";

// Builders for rotation tests: statuses as spans, casts as [actionId, ms], a pull context.
export const effect = (
  effectId: number,
  spans: [number, number][],
): EffectUptime =>
  Object.freeze({
    effectId,
    name: String(effectId),
    share: 0,
    party: false,
    spans: Object.freeze(spans),
  });
// Casts as [actionId, ms]; GCD ids are listed per test so the kind matches the action table.
export const skills = (
  casts: [number, number][],
  gcds: readonly number[],
  pet: readonly number[] = [],
): SkillRow[] => {
  const by = new Map<number, number[]>();
  for (const [id, at] of casts) by.set(id, [...(by.get(id) ?? []), at]);
  return [...by].map(
    ([actionId, times]): SkillRow =>
      Object.freeze({
        actionId,
        name: String(actionId),
        pet: pet.includes(actionId),
        casts: times.length,
        damage: 0,
        heal: 0,
        times,
        starts: times,
        castMs: times.map(() => 0),
        combo: times.map(() => false),
        hit: times.map(() => true),
        mp: times.map(() => undefined),
        enemies: times.map(() => ["40000001"]),
        kind: gcds.includes(actionId) ? "gcd" : "ogcd",
        recastMs: undefined,
        charges: undefined,
        gcdMs: undefined,
        group: undefined,
        levelCap: true,
      }),
  );
};
export const ctx = (durationMs = 120000) => ({
  durationMs,
  gcdMs: 2500,
  dead: [] as [number, number][],
  downtime: [] as [number, number][],
});
export const ruleOf = (job: string, key: string) => {
  const found = JOB_WINDOWS[job]?.find((r) => r.key === key);
  if (!found) throw new Error(`no ${job} rule ${key}`);
  return found;
};
