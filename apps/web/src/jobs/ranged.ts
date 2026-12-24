import { outside } from "../spans";
import type { JobInput, JobResult } from "./finding";
import { type Ids, rule, sum, tier, timesOf } from "./kit";

export { timesOf as castTimes };

export type DriftRule = Readonly<{
  job: string;
  key: string;
  ids: Ids;
  cooldownMs: number;
  // Drift up to this is forgiven; after a downtime longer than minDowntimeMs the cooldown is also allowed reopenerMs.
  bufferMs: number;
  reopenerMs: number;
  minDowntimeMs: number;
  source: string;
}>;

// xivanalysis brd DriftingEa and mch Drift: a use is drifted when it comes later than the previous use plus the
// cooldown. A cooldown that ends in unavailable time waits for its end. Deviation: time dead counts as unavailable
// like downtime (xivanalysis reads downtime only). One finding per action with the count and the worst gap;
// impact is the total drift in ms.
export function driftOf(i: JobInput, o: DriftRule): JobResult {
  const r = rule(o.job, o.key, o.source);
  const off = outside(0, i.durationMs, i.active);
  const findings = o.ids.flatMap((action) => {
    let from = 0;
    const late: { from: number; at: number; ms: number }[] = [];
    for (const at of timesOf(i, [action])) {
      let due = Math.min(from + o.cooldownMs, at);
      const gap = off.find(([a, b]) => due >= a && due < b);
      if (gap)
        due = gap[1] + (gap[1] - gap[0] > o.minDowntimeMs ? o.reopenerMs : 0);
      const ms = Math.max(0, at - due);
      if (ms > o.bufferMs) late.push({ from, at, ms });
      from = at;
    }
    const worst = late.toSorted((a, b) => b.ms - a.ms)[0];
    if (!worst) return [];
    const totalMs = sum(late, (d) => d.ms);
    return r.finding(
      totalMs >= o.cooldownMs ? "major" : tier(worst.ms, 5000, Infinity),
      [worst.from, worst.at],
      totalMs,
      { action, count: late.length, totalMs, worstMs: worst.ms },
      { evidence: late.map((d) => d.at) },
    );
  });
  return { goals: [], findings };
}
