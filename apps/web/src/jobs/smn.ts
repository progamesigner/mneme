import type { Finding, JobInput, JobModule, Severity } from "./finding";
import {
  activeAll,
  activeAt,
  castsOf,
  diedIn,
  type Ids,
  jobRules,
  NONE,
  type Rule,
  rulesOf,
  sum,
  tier,
  timesOf,
} from "./kit";
import { misuse } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("SMN");
const RUIN_4 = 7426;

// Findings of several rules of one module; each rule's goal is the sum of its findings.
function collect(rules: readonly Rule[]) {
  const findings: Finding[] = [];
  return {
    add: (
      rule: Rule,
      severity: Severity,
      from: number,
      to: number,
      count: number,
    ) => {
      if (count > 0)
        findings.push(
          rule.finding(
            severity,
            [from, to],
            count,
            { count },
            { evidence: [from, to] },
          ),
        );
    },
    result: () => ({
      goals: rules.map((rule) => {
        const goal = rule.limit(0);
        const own = findings.filter((f) => f.key === goal.key);
        return { ...goal, actual: sum(own, (f) => f.impact) };
      }),
      findings,
    }),
  };
}

const FLOW = {
  gives: [16508, 16510],
  stacks: 2,
  spenders: [181, 36990, 3578],
  // Ruin III and Tri-disaster, cast when nothing better is left.
  fillers: [3579, 25826],
  fillersAllowed: 2,
};
const flow = r("aetherflow", "Aetherflow.tsx");
const ruin = r("ruin4", "Aetherflow.tsx");
const filler = r("filler", "Aetherflow.tsx");
export const aetherflow: JobModule = (i) => {
  const { add, result } = collect([flow, ruin, filler]);
  const gives = timesOf(i, FLOW.gives);
  gives.slice(1).forEach((b, n) => {
    const a = gives[n] ?? 0;
    // A refill proves the preceding opportunity ended; a pull-end stack can still be useful later.
    if (diedIn(i, a, b) || !activeAll(i, a, b) || !activeAt(i, b)) return;
    const used = castsOf(i).filter((c) => a < c.at && c.at < b);
    const count = (ids: Ids) => used.filter((c) => ids.includes(c.id)).length;
    const fillers = count(FLOW.fillers);
    add(flow, "major", a, b, FLOW.stacks - count(FLOW.spenders));
    add(ruin, "major", a, b, fillers && !count([RUIN_4]) ? 1 : 0);
    add(filler, "major", a, b, fillers - FLOW.fillersAllowed);
  });
  return result();
};

export const physick = misuse(r("physick", "Physick.tsx"), [16230], "major");

// Each demi: its own ability (Deathflare, Rekindle, Sunflare), how bad missing it is, and its Enkindle.
const DEMIS = new Map<number, readonly [number, Severity, number]>([
  [7427, [3582, "major", 7429]],
  [25831, [25830, "minor", 16516]],
  [36992, [36996, "major", 36998]],
]);
const DEMI_MS = 15000;
const DEMI_GCDS = { ids: [25820, 25821, 16514, 16515, 36994, 36995], fit: 6 };
// Titan's rites, each of which gives a Mountain Buster.
const TITAN_RITES = [25818, 25815, 25824, 25833];
const MOUNTAIN_BUSTER = 25836;
const summon = (name: string) => r(name, "Summons.tsx");
const gcds = summon("demiGcds");
const ability = summon("demiFlow");
const enkindle = summon("enkindle");
const buster = summon("mountainBuster");
const ruinDemi = summon("ruin4Demi");
export const summons: JobModule = (i) => {
  const { add, result } = collect([gcds, ability, enkindle, buster, ruinDemi]);
  const demis = castsOf(i, [...DEMIS.keys()]);
  demis.forEach(({ id, at }, n) => {
    const end = Math.min(i.durationMs, demis[n + 1]?.at ?? Infinity);
    const stop = at + DEMI_MS;
    const used = castsOf(i).filter((c) => at <= c.at && c.at < end);
    const inDemi = used.filter((c) => c.at < stop);
    const count = (ids: Ids) => inDemi.filter((c) => ids.includes(c.id)).length;
    const [own, severity, burst] = DEMIS.get(id) ?? [0, "major", 0];
    if (stop <= end && activeAll(i, at, stop)) {
      const missing = DEMI_GCDS.fit - count(DEMI_GCDS.ids);
      add(gcds, tier(missing, 2, 4), at, stop, missing);
      add(ability, severity, at, stop, count([own]) ? 0 : 1);
      add(enkindle, "major", at, stop, count([burst]) ? 0 : 1);
    }
    for (const c of inDemi)
      if (c.id === RUIN_4 && activeAt(i, c.at))
        add(ruinDemi, "major", c.at, c.at, 1);
    const rites = used.filter((c) => TITAN_RITES.includes(c.id));
    for (const c of rites) {
      const next = rites.find((x) => x.at > c.at)?.at ?? end;
      if (next - c.at < i.gcdMs || !activeAll(i, c.at, c.at + i.gcdMs))
        continue;
      const done = used.some(
        (x) => x.id === MOUNTAIN_BUSTER && c.at <= x.at && x.at < next,
      );
      add(buster, "minor", c.at, next, done ? 0 : 1);
    }
  });
  return result();
};

const SLIPSTREAM = { action: 25837, durationMs: 15000 };
const ticks = r("slipstream", "Slipstream.tsx", "missing");
// ACT 24 sums periodic effects per target, so individual Slipstream ticks cannot be recovered.
export const slipstream: JobModule = (i: JobInput) => {
  const [at] = timesOf(i, [SLIPSTREAM.action]);
  if (at === undefined) return NONE;
  const to = Math.min(at + SLIPSTREAM.durationMs, i.durationMs);
  const params = { missing: "逐來源的 Slipstream tick" };
  return { goals: [], findings: [ticks.finding("minor", [at, to], 0, params)] };
};
export const tincture = tinctureOf("SMN");

export const SMN = jobRules(
  "SMN",
  [[summons], [aetherflow], [physick, 70], [slipstream], [tincture, 70]],
  "aetherflow demiFlow demiGcds enkindle filler mountainBuster physick ruin4 ruin4Demi slipstream tincture",
);
