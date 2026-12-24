import type { Finding, JobInput, JobModule } from "./finding";
import {
  activeIn,
  castIn,
  castsOf,
  endedByDeath,
  type Ids,
  instances,
  jobRules,
  rulesOf,
  sum,
  tier,
  USE_SLACK_MS,
  useOf,
} from "./kit";
import { gaugeWaste, unspent } from "./rules";
import { tinctureOf } from "./tincture";

// Fight or Flight and Requiescat windows live in rotation/jobs.ts.
const r = rulesOf("PLD");
const CONFITEOR_READY = 3019;
const CONFITEOR = 16459;
const ATONEMENT_READY = 1902;
const DIVINE_MIGHT = 2673;
const ATONEMENT_CHAIN: Ids = [16460, 36918, 36919];
const HOLY = [7384, 16458];
const CHAIN_STEP_MS = 30000;
const TARGET = 94;

// A Confiteor Ready that ended without Confiteor. Not counted: one that ended by death or with the window, or that
// the player had less than one GCD of active time to use.
const ready = r("confiteor", "Confiteor.tsx");
export const confiteor: JobModule = (i) => {
  const lost = unspent(i, CONFITEOR_READY, [CONFITEOR], USE_SLACK_MS).filter(
    ({ from, to }) => activeIn(i, from, to) >= i.gcdMs,
  );
  return {
    goals: [ready.limit(lost.length)],
    // The Confiteor combo is four casts; dropping Confiteor loses all of them.
    findings: lost.map(({ from, to }) =>
      ready.finding("major", [from, to], 4, {
        seconds: Math.round((to - from) / 100) / 10,
      }),
    ),
  };
};

type Uses = Readonly<{ used: number; total: number; findings: Finding[] }>;

// Atonement, Supplication and Sepulchre per Atonement Ready (xivanalysis counts all three for each one, so a dropped
// Atonement loses the chain). Deviation: a step is only an opportunity if it was used or the player had a GCD of
// active time left to use it before the next chain, a death or the window's end (xivanalysis counts the cut-off round
// as missed).
const authority = r("royalAuthority", "RoyalAuthority.tsx");
function atonements(i: JobInput): Uses {
  const rounds = instances(i, ATONEMENT_READY).map(({ from }, n, all) => {
    const end = Math.min(
      all[n + 1]?.from ?? i.durationMs,
      i.deaths.find((d) => d >= from) ?? Infinity,
    );
    let used = 0;
    let missed = 0;
    ATONEMENT_CHAIN.forEach((id, k) => {
      const until = Math.min(end, from + CHAIN_STEP_MS * (k + 1));
      if (castIn(i, [id], from, end + USE_SLACK_MS)) used++;
      else if (activeIn(i, from + k * i.gcdMs, until) >= i.gcdMs) missed++;
    });
    return { from, end, used, missed };
  });
  return {
    used: sum(rounds, (x) => x.used),
    total: sum(rounds, (x) => x.used + x.missed),
    findings: rounds
      .filter((x) => x.missed > 0)
      .map(({ from, end, used, missed }) =>
        authority.finding(
          tier(missed, 1, 2),
          [from, end],
          missed,
          { missed, used },
          {
            evidence: castsOf(i, ATONEMENT_CHAIN)
              .map((c) => c.at)
              .filter((at) => at >= from && at <= end + USE_SLACK_MS),
          },
        ),
      ),
  };
}

// Divine Might stacks against Holy Spirit and Holy Circle.
const might = r("divineMight", "RoyalAuthority.tsx");
function divineMights(i: JobInput): Uses {
  const all = instances(i, DIVINE_MIGHT);
  const lost = all.filter((s) => !useOf(i, s, HOLY));
  const missed = lost.filter(
    ({ from, to }) => !endedByDeath(i, to) && activeIn(i, from, to) >= i.gcdMs,
  );
  const used = all.length - lost.length;
  return {
    used,
    total: used + missed.length,
    findings: missed.map(({ from, to, end }) =>
      might.finding("medium", [from, to], 1, {
        overwritten: end === "overwritten" ? 1 : 0,
      }),
    ),
  };
}

export const royalAuthority: JobModule = (i) => {
  const judged = [
    { rule: authority, uses: atonements(i) },
    { rule: might, uses: divineMights(i) },
  ]
    .filter(({ uses }) => uses.total > 0)
    .map(({ rule, uses }) => ({
      goal: rule.percent(uses.used, uses.total, TARGET),
      findings: uses.findings,
    }));
  return {
    goals: judged.map((x) => x.goal),
    findings: judged.flatMap((x) => (x.goal.actual < TARGET ? x.findings : [])),
  };
};

// Oath Gauge lost to the cap; the replay is an estimate.
export const oathGauge = gaugeWaste(
  r("oathGauge", "Gauge.tsx", "estimated"),
  "oath",
  [[1, "minor"]],
);
export const tincture = tinctureOf("PLD");

export const PLD = jobRules(
  "PLD",
  [
    [confiteor, 90],
    [royalAuthority, 70],
    [oathGauge, 70],
    [tincture, 70],
  ],
  "confiteor royalAuthority divineMight oathGauge tincture",
);
