import { during } from "../spans";
import type { Finding, JobInput, JobModule } from "./finding";
import {
  type Cast,
  castsOf,
  deadIn,
  type Ids,
  jobRules,
  NONE,
  type Rule,
  rulesOf,
  type Span,
  statusSpans,
  tier,
  timesOf,
} from "./kit";
import { uptime } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("DNC");
const FINISHES = [16004, 16193, 16194, 16195, 16196];
const DANCE_MOVES = [15999, 16000, 16001, 16002];
const ATTACK = 7;
const DEVILMENT = 16011;
const FEATHERS = [16007, 16008];
const STANDARD_STEP = 15997;
const TECHNICAL_FINISH = 1822;
const TECHNICAL_MS = 20000;
const FEATHER_GRACE_MS = 500;
const TECH = "Technicalities.tsx";

// xivanalysis ignoreActions: dance moves, finishes and auto-attacks.
const IGNORED: Ids = [...FINISHES, ...DANCE_MOVES, ATTACK];
type Window = Readonly<{ from: number; to: number; actions: readonly Cast[] }>;

// Technical windows are the 20 s after the player's own Technical Finish (xivanalysis opens them at the finish
// action, not at the status). Windows another dancer started are not seen: only own finishes open one.
const windows = (i: JobInput): Window[] =>
  timesOf(i, FINISHES).map((from) => {
    const to = from + TECHNICAL_MS;
    const actions = castsOf(i).filter(
      (c) => c.at >= from && c.at < to && !IGNORED.includes(c.id),
    );
    return { from, to, actions };
  });
const alive = (i: JobInput) => (w: Window) => !deadIn(i, w.from, w.to);

// One finding at the first bad window; evidence: a moment in each.
const badWindows = (
  rule: Rule,
  bad: readonly Window[],
  params: Finding["params"],
  moment = (w: Window) => w.from,
) =>
  rule.moments(tier(bad.length, 2, 3), bad.map(moment), params, {
    fromMs: bad[0]?.from ?? 0,
    toMs: bad[0]?.to ?? 0,
  });

const timely = r("devilment", TECH);
const lateUse = r("devilmentLate", TECH);
const outsideUse = r("devilmentOutside", TECH);
// Devilment (xivanalysis TimelyDevilmentEvaluator and the outside-window suggestion): it should be the first action
// of the Technical window, and not be used outside one (another dancer's Technical Finish on the player counts).
export const devilment: JobModule = (i) => {
  const all = windows(i);
  const useIn = (w: Window) => w.actions.find((c) => c.id === DEVILMENT);
  const judged = all.filter(alive(i)).filter(useIn);
  const late = judged.filter((w) => w.actions[0]?.id !== DEVILMENT);
  const buffed: Span[] = [
    ...all.map((w): Span => [w.from, w.to]),
    ...statusSpans(i, TECHNICAL_FINISH),
  ];
  const outside = timesOf(i, [DEVILMENT]).filter((t) => !during(buffed, t));
  return {
    goals: judged.length
      ? [timely.percent(judged.length - late.length, judged.length)]
      : [],
    findings: [
      ...badWindows(
        lateUse,
        late,
        { late: late.length, windows: judged.length },
        (w) => useIn(w)?.at ?? w.from,
      ),
      ...outsideUse.moments(tier(outside.length, 2, 3), outside, {
        outside: outside.length,
      }),
    ],
  };
};

const pooled = r("pooledFeathers", TECH);
const unpooled = r("pooledFeathers", "evaluators/PooledFeathersEvaluator.tsx");
// PooledFeathersEvaluator: a Technical window needs three Fan Dances, or none spent since the previous window ended
// (500 ms grace). The first window and one cut by the pull's end (it needs what could fit, minus one) follow
// xivanalysis. Deviation: a window or the stretch before it with the player dead is not judged.
export const pooledFeathers: JobModule = (i) => {
  const feathers = timesOf(i, FEATHERS);
  let judged = 0;
  const bad: Window[] = [];
  windows(i).forEach((w, n, all) => {
    const prev = all[n - 1];
    if (prev === undefined) return;
    const used = feathers.filter((t) => t >= w.from && t < w.to).length;
    const fits = Math.min(8, Math.ceil((i.durationMs - w.from) / i.gcdMs)) - 1;
    const enough = used >= 3 || (w.to > i.durationMs && used >= fits);
    if (!enough && deadIn(i, prev.to, w.to)) return;
    judged++;
    const from = prev.to + FEATHER_GRACE_MS;
    if (!enough && feathers.some((t) => t >= from && t <= w.from)) bad.push(w);
  });
  if (!judged) return NONE;
  return {
    goals: [pooled.percent(judged - bad.length, judged)],
    findings: badWindows(unpooled, bad, {
      unpooled: bad.length,
      evaluated: judged,
    }),
  };
};

const standard = r("lateStandard", "evaluators/LateStandardEvaluator.tsx");
// The window's last action is a Standard Step, whose finish falls outside the buff.
export const lateStandard: JobModule = (i) => {
  const judged = windows(i)
    .filter(alive(i))
    .filter((w) => w.actions.length > 0);
  const late = judged.filter((w) => w.actions.at(-1)?.id === STANDARD_STEP);
  return {
    goals: [],
    findings: badWindows(
      standard,
      late,
      { late: late.length, windows: judged.length },
      (w) => w.actions.at(-1)?.at ?? w.from,
    ),
  };
};

// dnc/modules/DirtyDancing.tsx checklist, over active time and the player's own status; xivanalysis reads it on any
// friend and removes only downtime.
const danced = (name: string, status: number) =>
  uptime(r(name, "DirtyDancing.tsx"), { up: [status], target: 95 });
export const standardFinish = danced("standardFinish", 1821);
export const closedPosition = danced("closedPosition", 1823);
export const tincture = tinctureOf("DNC");

// Dance correctness (steps, finishes that missed) is in rotation/dnc.ts. Not ported: Gauge (random feathers and Esprit).
export const DNC = jobRules(
  "DNC",
  [
    [devilment, 70],
    [pooledFeathers],
    [lateStandard],
    [standardFinish, 70],
    [closedPosition, 70],
    [tincture, 70],
  ],
  "closedPosition devilment devilmentLate devilmentOutside lateStandard pooledFeathers standardFinish tincture",
);
