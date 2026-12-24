import { atPatch, jobKnown } from "../../patch";
import type { JobModule, JobRules } from "../finding";
import { activeAt, castsOf, fromLevel, NONE, rule, sum, tier } from "../kit";
import { AOE_CHANGES, AOE_ROWS } from "./aoe-data";

const rows = AOE_ROWS.trim()
  .split("\n")
  .map((line) => {
    const [job = "", module = "", ...pairs] = line.split(" ");
    const actions = pairs.map((pair) => {
      const [id = 0, min = 0] = pair.split(":").map(Number);
      return [id, min] as const;
    });
    return { job, module, actions };
  });
export const AOE_ACTIONS: Readonly<
  Record<string, readonly (readonly [number, number])[]>
> = Object.fromEntries(rows.map((r) => [r.job, r.actions]));

export const aoeUsage: JobModule = fromLevel(100, (i) => {
  const job = i.row.abbreviation;
  const table = rows.find((r) => r.job === job);
  if (!table || !jobKnown(job, i.window.patch)) return NONE;
  const least = new Map(
    table.actions.map(([id, min]) => [
      id,
      atPatch(AOE_CHANGES, id, i.window.patch) ?? min,
    ]),
  );
  const usage = rule(
    job,
    "common.aoe.usage",
    `${job.toLowerCase()}/modules/${table.module}`,
  );
  // Exclude downtime/death and casts without a landed enemy hit; no inferred nearby enemies.
  const casts = castsOf(i, [...least.keys()]).filter(
    (c) => c.hit && c.enemies.length > 0 && activeAt(i, c.at),
  );
  // One finding per action: its short casts as evidence, so a panel lists each skill once.
  const ids = new Set(i.row.skills.map((s) => s.actionId));
  const short = [...ids].flatMap((actionId) => {
    const minTargets = least.get(actionId) ?? 0;
    const bad = casts.filter(
      (c) => c.id === actionId && c.enemies.length < minTargets,
    );
    return bad.length ? [{ actionId, minTargets, bad }] : [];
  });
  const misses = sum(short, (x) => x.bad.length);
  return {
    goals: [usage.goal(casts.length - misses, casts.length)],
    findings: short.flatMap(({ actionId, minTargets, bad }) =>
      usage.moments(
        tier(misses, 4, 7),
        bad.map((c) => c.at),
        {
          actionId,
          count: bad.length,
          maxTargets: Math.max(...bad.map((c) => c.enemies.length)),
          minTargets,
        },
      ),
    ),
  };
});

export const aoe: JobRules = {
  modules: [aoeUsage],
  verified: ["common.aoe.usage"],
};
