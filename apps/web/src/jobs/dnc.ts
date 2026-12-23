import type {
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobResult,
  JobRules,
} from "./finding";
import { castTimes, overlapMs, tier } from "./ranged";
import { tinctureGoal } from "./tincture";
import { buffUptime } from "./uptime";

const NONE: JobResult = { goals: [], findings: [] };
const FINISHES = [16004, 16193, 16194, 16195, 16196];
const DANCE_MOVES = [15999, 16000, 16001, 16002];
const ATTACK = 7;
const DEVILMENT = 16011;
const FEATHERS = [16007, 16008];
const STANDARD_STEP = 15997;
const TECHNICAL_FINISH = 1822;
const TECHNICAL_MS = 20000;
const FEATHER_GRACE_MS = 500;
const TECH = "dnc/modules/Technicalities.tsx";

const goal = (
  key: string,
  actual: number,
  source: string,
  unit: Goal["unit"] = "percent",
  target = 100,
): Goal => ({
  job: "DNC",
  key: `job.DNC.${key}`,
  actual,
  target,
  unit,
  higherIsBetter: true,
  confidence: "verified",
  source,
});
const finding = (
  key: string,
  f: Pick<
    Finding,
    "severity" | "fromMs" | "toMs" | "evidence" | "impact" | "params"
  >,
  source: string,
): Finding => ({
  job: "DNC",
  key: `job.DNC.${key}`,
  confidence: "verified",
  source,
  ...f,
});

type Window = Readonly<{
  from: number;
  to: number;
  // Own casts inside it in time order, without dance moves, finishes and auto-attacks (xivanalysis ignoreActions).
  actions: readonly { id: number; at: number }[];
}>;

// Technical windows are the 20 s after the player's own Technical Finish (xivanalysis opens them at the finish
// action, not at the status). Windows another dancer started are not seen: only own finishes open one.
function windows(input: JobInput): Window[] {
  const all = input.row.skills
    .filter(
      (s) =>
        !s.pet && !DANCE_MOVES.includes(s.actionId) && s.actionId !== ATTACK,
    )
    .flatMap((s) => s.times.map((at) => ({ id: s.actionId, at })))
    .filter((c) => !FINISHES.includes(c.id))
    .sort((a, b) => a.at - b.at);
  return castTimes(input, FINISHES).map((from) => ({
    from,
    to: from + TECHNICAL_MS,
    actions: all.filter((c) => c.at >= from && c.at < from + TECHNICAL_MS),
  }));
}
const alive = (input: JobInput, w: Pick<Window, "from" | "to">) =>
  overlapMs(w.from, w.to, input.dead) === 0;

// Devilment (xivanalysis TimelyDevilmentEvaluator and the outside-window suggestion): it should be the first action
// of the Technical window, and not be used outside one (another dancer's Technical Finish on the player counts).
export const devilment: JobModule = (input) => {
  const wins = windows(input);
  const evaluated = wins.filter(
    (w) => alive(input, w) && w.actions.some((a) => a.id === DEVILMENT),
  );
  const late = evaluated.filter((w) => w.actions[0]?.id !== DEVILMENT);
  const buff =
    input.row.effects.find((e) => e.effectId === TECHNICAL_FINISH)?.spans ?? [];
  const outside = castTimes(input, [DEVILMENT]).filter(
    (t) =>
      !wins.some((w) => t >= w.from && t < w.to) &&
      !buff.some(([a, b]) => t >= a && t < b),
  );
  const findings: Finding[] = [];
  if (late.length > 0)
    findings.push(
      finding(
        "devilmentLate",
        {
          severity: tier(late.length, 2, 3),
          fromMs: late[0]?.from ?? 0,
          toMs: late[0]?.to ?? 0,
          evidence: late.map(
            (w) => w.actions.find((a) => a.id === DEVILMENT)?.at ?? w.from,
          ),
          impact: late.length,
          params: { late: late.length, windows: evaluated.length },
        },
        TECH,
      ),
    );
  if (outside.length > 0)
    findings.push(
      finding(
        "devilmentOutside",
        {
          severity: tier(outside.length, 2, 3),
          fromMs: outside[0] ?? 0,
          toMs: outside.at(-1) ?? 0,
          evidence: outside,
          impact: outside.length,
          params: { outside: outside.length },
        },
        TECH,
      ),
    );
  return {
    goals:
      evaluated.length === 0
        ? []
        : [
            goal(
              "devilment",
              ((evaluated.length - late.length) / evaluated.length) * 100,
              TECH,
            ),
          ],
    findings,
  };
};

// PooledFeathersEvaluator: a Technical window needs three Fan Dances, or none spent since the previous window ended
// (500 ms grace). The first window and one cut by the pull's end (it needs what could fit, minus one) follow
// xivanalysis. Deviation: a window or the stretch before it with the player dead is not judged.
export const pooledFeathers: JobModule = (input) => {
  const feathers = castTimes(input, FEATHERS);
  const wins = windows(input);
  const rows: { w: Window; ok: boolean }[] = [];
  wins.forEach((w, i) => {
    const prev = wins[i - 1];
    if (prev === undefined) return;
    const used = feathers.filter((t) => t >= w.from && t < w.to).length;
    const cutBy = input.durationMs;
    const edge =
      w.to > cutBy &&
      used >= Math.min(8, Math.ceil((cutBy - w.from) / input.gcdMs)) - 1;
    if (used >= 3 || edge) {
      rows.push({ w, ok: true });
      return;
    }
    if (!alive(input, { from: prev.to, to: w.to })) return;
    rows.push({
      w,
      ok: !feathers.some((t) => t >= prev.to + FEATHER_GRACE_MS && t <= w.from),
    });
  });
  if (rows.length === 0) return NONE;
  const bad = rows.filter((r) => !r.ok);
  return {
    goals: [
      goal(
        "pooledFeathers",
        ((rows.length - bad.length) / rows.length) * 100,
        TECH,
      ),
    ],
    findings:
      bad.length === 0
        ? []
        : [
            finding(
              "pooledFeathers",
              {
                severity: tier(bad.length, 2, 3),
                fromMs: bad[0]?.w.from ?? 0,
                toMs: bad[0]?.w.to ?? 0,
                evidence: bad.map((r) => r.w.from),
                impact: bad.length,
                params: { unpooled: bad.length, evaluated: rows.length },
              },
              "dnc/modules/evaluators/PooledFeathersEvaluator.tsx",
            ),
          ],
  };
};

// LateStandardEvaluator: the window's last action is a Standard Step, whose finish falls outside the buff.
export const lateStandard: JobModule = (input) => {
  const evaluated = windows(input).filter(
    (w) => alive(input, w) && w.actions.length > 0,
  );
  const late = evaluated.filter((w) => w.actions.at(-1)?.id === STANDARD_STEP);
  if (late.length === 0) return NONE;
  return {
    goals: [],
    findings: [
      finding(
        "lateStandard",
        {
          severity: tier(late.length, 2, 3),
          fromMs: late[0]?.from ?? 0,
          toMs: late[0]?.to ?? 0,
          evidence: late.map((w) => w.actions.at(-1)?.at ?? w.from),
          impact: late.length,
          params: { late: late.length, windows: evaluated.length },
        },
        "dnc/modules/evaluators/LateStandardEvaluator.tsx",
      ),
    ],
  };
};

// dnc/modules/DirtyDancing.tsx checklist: 95% uptime of Standard Finish and Closed Position (over active time, the
// player's own status; xivanalysis reads it on any friend and removes only downtime).
export const standardFinish: JobModule = (input) =>
  buffUptime(input, {
    job: "DNC",
    key: "job.DNC.standardFinish",
    statuses: [1821],
    target: 95,
    source: "dnc/modules/DirtyDancing.tsx",
  });
export const closedPosition: JobModule = (input) =>
  buffUptime(input, {
    job: "DNC",
    key: "job.DNC.closedPosition",
    statuses: [1823],
    target: 95,
    source: "dnc/modules/DirtyDancing.tsx",
  });

export const tincture: JobModule = (input) => tinctureGoal(input, "DNC");

// Dance correctness (steps, finishes that missed) is in rotation/dnc.ts. Not ported: Gauge (random feathers and Esprit).
export const DNC: JobRules = {
  modules: [
    devilment,
    pooledFeathers,
    lateStandard,
    standardFinish,
    closedPosition,
    tincture,
  ],
  verified: [],
  synced: [
    [devilment, 70],
    [standardFinish, 70],
    [closedPosition, 70],
    [tincture, 70],
  ],
};
