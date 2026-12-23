import type { Finding, Goal, JobInput, JobModule, JobRules } from "./finding";
import { gaugeWaste, ownCasts } from "./tank-common";
import { tinctureGoal } from "./tincture";

// GNB: Gnashing Fang chain (gnb/modules/GnashingFang.tsx), Lion Heart chain (Lionheart.tsx), Cartridges (Ammo.tsx),
// Tincture. No Mercy windows live in rotation/jobs.ts. Not ported: SonicBreak (needs the DoT's damage ticks on the
// enemy, which the log summary does not keep).
const GNASHING = [16146, 16147, 16150, 16156, 16157, 16158];
const GNASHING_GCDS = [16146, 16147, 16150];
const GNASHING_END = 16158;
const REIGN = [36937, 36938, 36939];
const REIGN_END = 36939;
const COMBO_STARTERS = [16137, 16139, 16145];

type Chain = {
  from: number;
  to: number;
  hits: number[];
  end: "done" | "broken" | "open";
};

// xivanalysis' two parallel combo trackers. A chain starts on its first action, collects its own actions in order, and
// ends on its last action, on a combo starter or the other chain's action (a break), or when the pull ends (open).
function chains(
  input: JobInput,
  own: readonly number[],
  start: number,
  last: number,
  breakers: readonly number[],
): Chain[] {
  const out: Chain[] = [];
  let cur: Chain | undefined;
  const close = (end: Chain["end"], at: number) => {
    if (cur === undefined) return;
    cur.end = end;
    cur.to = at;
    out.push(cur);
    cur = undefined;
  };
  for (const c of ownCasts(input.row)) {
    if (!own.includes(c.id) && !breakers.includes(c.id)) continue;
    if (c.id === start) close("broken", c.at);
    else if (breakers.includes(c.id)) close("broken", c.at);
    if (c.id === start) cur = { from: c.at, to: c.at, hits: [], end: "open" };
    if (cur !== undefined && own.includes(c.id)) {
      cur.hits.push(c.id);
      cur.to = c.at;
      if (c.id === last) close("done", c.at);
    }
  }
  if (cur !== undefined) {
    cur.end = "open";
    out.push(cur);
  }
  return out;
}

// A broken chain counts unless the player died inside it; an open one (the pull ended mid-chain) never does.
function chainModule(
  input: JobInput,
  o: Readonly<{
    key: string;
    own: readonly number[];
    start: number;
    last: number;
    breakers: readonly number[];
    gcds: readonly number[];
    source: string;
  }>,
) {
  const all = chains(input, o.own, o.start, o.last, o.breakers).filter(
    (c) =>
      c.end !== "open" && !input.deaths.some((d) => d >= c.from && d <= c.to),
  );
  if (all.length === 0) return { goals: [], findings: [] };
  const bad = all.filter((c) => c.hits.length < o.own.length);
  const goal: Goal = {
    job: "GNB",
    key: o.key,
    actual: ((all.length - bad.length) / all.length) * 100,
    target: 100,
    unit: "percent",
    higherIsBetter: true,
    confidence: "verified",
    source: o.source,
  };
  const findings: Finding[] = bad.map((c) => {
    const missingGcd =
      o.gcds.length - c.hits.filter((h) => o.gcds.includes(h)).length;
    return {
      job: "GNB",
      key: o.key,
      // A missing GCD step is a lost weaponskill; only missing oGCD continuations is the smaller loss.
      severity: missingGcd > 0 ? "major" : "medium",
      confidence: "verified",
      fromMs: c.from,
      toMs: c.to,
      evidence: [c.from],
      // Missing actions of the chain (GCDs and continuations alike).
      impact: o.own.length - c.hits.length,
      params: {
        hits: c.hits.length,
        expected: o.own.length,
        missingGcd,
      },
      source: o.source,
    };
  });
  return { goals: [goal], findings };
}

export const gnashingFang: JobModule = (input) =>
  chainModule(input, {
    key: "job.GNB.gnashingFang",
    own: GNASHING,
    start: 16146,
    last: GNASHING_END,
    breakers: [...COMBO_STARTERS, ...REIGN],
    gcds: GNASHING_GCDS,
    source: "gnb/modules/GnashingFang.tsx",
  });

export const lionHeart: JobModule = (input) =>
  chainModule(input, {
    key: "job.GNB.lionHeart",
    own: REIGN,
    start: 36937,
    last: REIGN_END,
    breakers: [...COMBO_STARTERS, ...GNASHING],
    gcds: REIGN,
    source: "gnb/modules/Lionheart.tsx",
  });

// Cartridges lost to the cap (gnb/modules/Ammo.tsx: 1 medium, 3 major); the replay is an estimate.
export const ammo: JobModule = (input) =>
  gaugeWaste(input, {
    job: "GNB",
    key: "job.GNB.ammo",
    gauge: "cartridge",
    tiers: [
      [1, "medium"],
      [3, "major"],
    ],
    source: "gnb/modules/Ammo.tsx",
  });

export const tincture: JobModule = (input) => tinctureGoal(input, "GNB");

export const GNB: JobRules = {
  modules: [gnashingFang, lionHeart, ammo, tincture],
  verified: [],
  synced: [
    [gnashingFang, 70],
    [ammo, 70],
    [tincture, 70],
  ],
};
