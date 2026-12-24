import { learned, MAX_LEVEL } from "../level";
import { ownCasts, spansOf } from "../own";
import type { EffectUptime, SkillRow } from "../report";
import { overlap, type Span, within } from "../spans";
import { COMBO_ROWS } from "./combo-data";

// A combo mistake after xivanalysis core Combos: break (a starter or a wrong step mid-combo, or a combo
// breaker), uncomboed (a later step with no combo running), failed (the step hit no enemy) and timeout
// (more than 30 s since the last combo GCD, unless downtime ran up to that moment).
export type ComboIssue = Readonly<{
  type: "break" | "uncomboed" | "failed" | "timeout";
  // The cast that showed the mistake, from the window start.
  at: number;
  actionId: number;
  // The combo it ended, as action ids in order (empty for uncomboed).
  chain: readonly number[];
}>;

type Combo = Readonly<{
  gcd: boolean;
  start: boolean;
  end: boolean;
  from: readonly number[];
  combo: boolean;
  breaks: boolean;
}>;

const rows: ReadonlyMap<number, Combo> = new Map(
  COMBO_ROWS.trim()
    .split("\n")
    .map((line): [number, Combo] => {
      const [id, gcd, flags, breaks, from] = line.split(" ");
      return [
        Number(id),
        {
          gcd: gcd === "1",
          start: flags?.[0] === "1",
          end: flags?.[1] === "1",
          from: from === "-" ? [] : (from ?? "").split(",").map(Number),
          combo: flags !== "-",
          breaks: breaks === "1",
        },
      ];
    }),
);

// Fuga is Fuko below level 86; the source lists only actions of level 100.
const FUGA = 7483;
const FUKO = 25780;
export const COMBOS: ReadonlyMap<number, Combo> = new Map(
  [...rows].flatMap(([id, combo]) =>
    id === FUKO
      ? [
          [id, combo],
          [FUGA, combo],
        ]
      : [
          [
            id,
            combo.from.includes(FUKO)
              ? { ...combo, from: [...combo.from, FUGA] }
              : combo,
          ],
        ],
  ),
);
// At a synced level a step also ends the combo when every action that follows it is still to be learned.
const endsAt = (actionId: number, combo: Combo, level: number) =>
  combo.end ||
  (level < MAX_LEVEL &&
    ![...COMBOS].some(
      ([id, next]) => next.from.includes(actionId) && learned(id, level),
    ));

const TIMEOUT_MS = 30000;
const DOWNTIME_GRACE_MS = 1000;
// What ends a running combo besides the combo actions themselves, by job.
type JobCombo = Readonly<{
  // Abilities that break it, and whether starting any hard cast does.
  breakers: readonly number[];
  hardCasts?: boolean;
  // Under this status every step but the starters stands alone.
  free?: Readonly<{ status: number; except: readonly number[] }>;
}>;
const JOBS: Readonly<Record<string, JobCombo>> = {
  SAM: {
    breakers: [7499], // Meikyo Shisui
    free: { status: 1233, except: [7477, 36963] },
  },
  RDM: { breakers: [7521], hardCasts: true }, // Manafication
};

// death, then breaker (a job hook that only checks breaks), then cast (an own damaging or missed cast): the order of
// steps in one ms, since a prepare precedes its own damage.
const DEATH = 0;
const BREAKER = 1;
const CAST = 2;
type Step = Readonly<{ at: number; id: number; kind: number; hit: boolean }>;

// Combo issues of one player's own casts in one window; deaths are offsets, downtime spans [from, to).
export function comboIssues(
  job: string,
  skills: readonly SkillRow[],
  effects: readonly EffectUptime[],
  deaths: readonly number[],
  downtime: readonly Span[],
  level = MAX_LEVEL,
): ComboIssue[] {
  const { breakers = [], hardCasts = false, free } = JOBS[job] ?? {};
  const steps: Step[] = [
    ...deaths.map((at) => ({ at, id: 0, kind: DEATH, hit: false })),
    ...ownCasts(skills).flatMap(({ id, at, start, castMs, hit }) => [
      ...(breakers.includes(id) ? [{ at, id, kind: BREAKER, hit }] : []),
      ...(hardCasts && castMs > 0
        ? [{ at: start, id, kind: BREAKER, hit }]
        : []),
      // xivanalysis reads damage events: a cast that hit no enemy is only seen as a missed combo step.
      ...(hit || COMBOS.get(id)?.combo ? [{ at, id, kind: CAST, hit }] : []),
    ]),
  ].sort((a, b) => a.at - b.at || a.kind - b.kind);
  const issues: ComboIssue[] = [];
  let chain: number[] = [];
  let lastGcd = 0;
  const record = (type: ComboIssue["type"], { at, id }: Step) =>
    issues.push({ type, at, actionId: id, chain });
  const end = (type: ComboIssue["type"], step: Step) => {
    record(type, step);
    chain = [];
  };
  const expired = (at: number) => at > lastGcd + TIMEOUT_MS && chain.length > 0;
  // Whether the combo goes on after this step (xivanalysis checkCombo).
  const goesOn = (combo: Combo, step: Step) => {
    const last = chain.at(-1);
    // The last Meikyo GCD shares its ms with the status removal; it still counts as under Meikyo.
    if (
      free &&
      !free.except.includes(step.id) &&
      within(spansOf(effects, free.status), step.at)
    )
      return false;
    if (last !== undefined && !combo.start && combo.from.includes(last))
      return !endsAt(step.id, combo, level);
    if (last !== undefined) end("break", step);
    else if (!combo.start) end("uncomboed", step);
    return combo.start;
  };
  for (const step of steps) {
    const combo = COMBOS.get(step.id);
    if (step.kind === DEATH) chain = [];
    if (combo === undefined) continue;
    if (step.kind === BREAKER) {
      if (!combo.breaks || chain.length === 0) continue;
      // SAM: an expired combo is a timeout, not a break; the chain stays for the next GCD (as xivanalysis).
      if (job === "SAM" && expired(step.at)) record("timeout", step);
      else end("break", step);
      continue;
    }
    if (combo.gcd && (combo.combo || combo.breaks)) {
      const due = lastGcd + TIMEOUT_MS;
      if (expired(step.at)) {
        if (overlap(downtime, due - DOWNTIME_GRACE_MS, due) === 0)
          record("timeout", step);
        chain = [];
      }
      lastGcd = step.at;
    }
    if (combo.combo && !step.hit) {
      end("failed", step);
      continue;
    }
    if (combo.combo) chain = goesOn(combo, step) ? [...chain, step.id] : [];
    if (combo.breaks && chain.length > 0) end("break", step);
  }
  return issues;
}
