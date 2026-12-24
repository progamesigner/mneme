import { deepFreeze } from "@review/source-act";
import { type Cast, ownCasts } from "../own";
import type { SkillRow } from "../report";
import { type Span, within } from "../spans";

const MOVES = [15999, 16000, 16001, 16002];
// xivanalysis: step GCD 1.5 s plus 1 s per move plus 1 s leniency. finishes: by moves done, none to all.
const dance = (moves: number, finishes: readonly number[]) => ({
  moves,
  finishes,
  ms: 1500 + moves * 1000 + 1000,
});
const DANCES = new Map([
  [15997, dance(2, [16003, 16191, 16192])], // Standard Step
  [15998, dance(4, [16004, 16193, 16194, 16195, 16196])], // Technical Step
]);
const FINISHES = [...DANCES.values()].flatMap((d) => d.finishes);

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
  const casts = ownCasts(skills);
  const steps = casts.filter((c) => DANCES.has(c.id));
  return deepFreeze(
    steps.flatMap(({ at, id: step }, n) => {
      const want = DANCES.get(step);
      if (!want) return [];
      const next = steps[n + 1];
      const died = Math.min(...deaths.filter((d) => d >= at));
      const inside = casts
        .slice(casts.indexOf(steps[n] as Cast) + 1, next && casts.indexOf(next))
        .filter(
          (c) =>
            c.at <= died && (MOVES.includes(c.id) || FINISHES.includes(c.id)),
        );
      const end = inside.findIndex((c) => FINISHES.includes(c.id));
      const finish = inside[end];
      const moves = finish ? end : inside.length;
      const by = at + want.ms;
      return [
        {
          at,
          step,
          finish: finish?.id,
          moves,
          missed: finish !== undefined && !finish.hit,
          unclean:
            finish !== undefined &&
            finish.id !== want.finishes.at(-1) &&
            by <= durationMs &&
            !within(downtime, by),
          // Without a finish the last move stands in its place, as in xivanalysis.
          extraMoves: (finish ? moves : moves - 1) > want.moves,
          zeroStep: finish?.id === want.finishes[0],
        },
      ];
    }),
  );
}
