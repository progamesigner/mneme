import type { SkillRow } from "../report";

type Span = readonly [number, number];

const STANDARD_STEP = 15997;
const TECHNICAL_STEP = 15998;
const MOVES = [15999, 16000, 16001, 16002];
const STANDARD_FINISHES = [16003, 16191, 16192];
const TECHNICAL_FINISHES = [16004, 16193, 16194, 16195, 16196];
const FINISHES = [...STANDARD_FINISHES, ...TECHNICAL_FINISHES];
// xivanalysis: step GCD 1.5 s plus 1 s per move plus 1 s leniency; the full finish for each step.
const DANCE = {
  [STANDARD_STEP]: {
    moves: 2,
    finish: 16192,
    ms: 1500 + 2 * 1000 + 1000,
    zero: 16003,
  },
  [TECHNICAL_STEP]: {
    moves: 4,
    finish: 16196,
    ms: 1500 + 4 * 1000 + 1000,
    zero: 16004,
  },
} as const;

export type Dance = Readonly<{
  at: number;
  step: number;
  // The finish that closed it; undefined when the next step, a death or the pull end did.
  finish: number | undefined;
  moves: number;
  // HitTargetEvaluator: the finish hit nothing.
  missed: boolean;
  // CleanDanceEvaluator: not the full finish, though there was time for it.
  unclean: boolean;
  // FootlooseEvaluator: more moves than the dance has.
  extraMoves: boolean;
  // ZeroStep evaluators: finished without any move.
  zeroStep: boolean;
}>;

// xivanalysis DNC DirtyDancing: a dance opens at a step and closes at its finish, the next step or a death.
// Downtime stands in for invulnerability.
export function dncDances(
  skills: readonly SkillRow[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): readonly Dance[] {
  type Step = { at: number; id: number; hit: boolean };
  const steps: Step[] = [];
  for (const s of skills)
    if (
      !s.pet &&
      [STANDARD_STEP, TECHNICAL_STEP, ...MOVES, ...FINISHES].includes(
        s.actionId,
      )
    )
      s.times.forEach((at, i) => {
        steps.push({ at, id: s.actionId, hit: s.hit[i] ?? true });
      });
  for (const at of deaths) steps.push({ at, id: 0, hit: true });
  steps.sort(
    (a, b) => a.at - b.at || (a.id === 0 ? 1 : 0) - (b.id === 0 ? 1 : 0),
  );
  const inDowntime = (at: number) =>
    downtime.some(([a, b]) => at >= a && at <= b);
  type Open = {
    at: number;
    step: typeof STANDARD_STEP | typeof TECHNICAL_STEP;
    actions: Step[];
  };
  const dances: Dance[] = [];
  let open: Open | undefined;
  const close = () => {
    if (open === undefined) return;
    const { at, step, actions } = open;
    const last = actions.at(-1);
    const finish =
      last !== undefined && FINISHES.includes(last.id) ? last : undefined;
    const want = DANCE[step];
    const end = at + want.ms;
    dances.push(
      Object.freeze({
        at,
        step,
        finish: finish?.id,
        moves: actions.filter((a) => MOVES.includes(a.id)).length,
        missed: finish !== undefined && !finish.hit,
        unclean:
          finish !== undefined &&
          finish.id !== want.finish &&
          end <= durationMs &&
          !inDowntime(end),
        extraMoves: actions.length - 1 > want.moves,
        zeroStep: finish?.id === want.zero,
      }),
    );
    open = undefined;
  };
  for (const s of steps) {
    if (s.id === 0) close();
    else if (s.id === STANDARD_STEP || s.id === TECHNICAL_STEP) {
      close();
      open = { at: s.at, step: s.id, actions: [] };
    } else if (open !== undefined) {
      open.actions.push(s);
      if (FINISHES.includes(s.id)) close();
    }
  }
  close();
  return Object.freeze(dances);
}
