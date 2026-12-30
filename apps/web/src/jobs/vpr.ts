import { MIN_LEVEL } from "../level";
import type { Finding, JobModule } from "./finding";
import {
  activeAll,
  castsOf,
  fromLevel,
  type Ids,
  jobRules,
  rulesOf,
  together,
} from "./kit";
import { uptime } from "./rules";

const r = rulesOf("VPR");
// The buffs come from second and third opener GCDs.
const buff = (name: string, status: number) =>
  uptime(r(name, "Buffs.tsx"), { up: [status], target: 95, openerGcds: 3 });
export const vprBuffs = fromLevel(
  MIN_LEVEL,
  together(buff("huntersInstinct", 3668), buff("swiftscaled", 3669)),
);

// Each of follows should come after any of grants, before a GCD that is not among them replaces it; an opportunity
// counts when the player could act for this many GCDs after the grant.
type FollowUp = readonly [grants: Ids, follows: Ids, gcds: number];
const FOLLOW_MS = 30000;

// Unlike whole-pull counters, match each follow-up before an incompatible GCD can replace it.
const followUps = (
  prefix: string,
  module: string,
  table: readonly FollowUp[],
): JobModule =>
  fromLevel(100, (i) => {
    const casts = castsOf(i);
    const counts = new Map<number, { actual: number; target: number }>();
    const findings: Finding[] = [];
    casts.forEach((c, n) => {
      for (const [grants, follows, gcds] of table) {
        if (
          !grants.includes(c.id) ||
          !activeAll(i, c.at, c.at + gcds * i.gcdMs)
        )
          continue;
        const limit = Math.min(i.durationMs, c.at + FOLLOW_MS);
        const after = casts.slice(n + 1).filter((x) => x.at <= limit);
        const other = after.findIndex((x) => x.gcd && !follows.includes(x.id));
        const end = after[other]?.at;
        const seen = other < 0 ? after : after.slice(0, other);
        for (const id of follows) {
          const count = counts.get(id) ?? { actual: 0, target: 0 };
          counts.set(id, count);
          count.target++;
          if (seen.some((x) => x.id === id)) count.actual++;
          else
            findings.push(
              r(`${prefix}${id}`, module).finding(
                "medium",
                [c.at, end ?? limit],
                1,
                { action: id, missed: 1 },
                { evidence: end === undefined ? [c.at] : [c.at, end] },
              ),
            );
        }
      }
    });
    return {
      goals: [...counts].map(([id, n]) =>
        r(`${prefix}${id}`, module).goal(n.actual, n.target),
      ),
      findings,
    };
  });

export const vprTail = followUps("tail", "SerpentsTail.tsx", [
  [[34610, 34611, 34612, 34613], [34634], 1],
  [[34618, 34619], [34635], 1],
  [[34627], [34640], 1],
  [[34628], [34641], 1],
  [[34629], [34642], 1],
  [[34630], [34643], 1],
]);
export const vprVices = followUps("vice", "Vices.tsx", [
  [[34620], [34621, 34622], 2],
  [[34623], [34624, 34625], 2],
  [[34621, 34622], [34636, 34637], 1],
  [[34624, 34625], [34638, 34639], 1],
]);

export const VPR = jobRules(
  "VPR",
  [[vprBuffs, 70], [vprTail], [vprVices]],
  "huntersInstinct swiftscaled tail34634 tail34635 tail34640 tail34641 tail34642 tail34643 vice34621 vice34622 vice34624 vice34625 vice34636 vice34637 vice34638 vice34639",
);
