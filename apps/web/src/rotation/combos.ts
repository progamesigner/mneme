import { learned, MAX_LEVEL } from "../level";
import type { EffectUptime, SkillRow } from "../report";
import { COMBO_ROWS } from "./combo-data";

type Span = readonly [number, number];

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
const MEIKYO = 1233;
const MEIKYO_SHISUI = 7499;
const MANAFICATION = 7521;
const SAM_STARTERS = [7477, 36963];

type Step = Readonly<{
  at: number;
  actionId: number;
  // cast: an own damaging (or missed) cast; breaker: a job hook that only checks breaksCombo; death.
  kind: "cast" | "breaker" | "death";
  hit: boolean;
}>;

// Combo issues of one player's own casts in one window; deaths are offsets, downtime spans [from, to).
export function comboIssues(
  job: string,
  skills: readonly SkillRow[],
  effects: readonly EffectUptime[],
  deaths: readonly number[],
  downtime: readonly Span[],
  level = MAX_LEVEL,
): ComboIssue[] {
  const steps: Step[] = [];
  for (const s of skills) {
    if (s.pet) continue;
    const combo = COMBOS.get(s.actionId);
    s.times.forEach((at, i) => {
      const hit = s.hit[i] === true;
      // xivanalysis reads damage events: a cast that hit no enemy is only seen as a missed combo step.
      if (hit || combo?.combo)
        steps.push({ at, actionId: s.actionId, kind: "cast", hit });
      if (job === "SAM" && s.actionId === MEIKYO_SHISUI)
        steps.push({ at, actionId: s.actionId, kind: "breaker", hit });
      if (job === "RDM" && s.actionId === MANAFICATION)
        steps.push({ at, actionId: s.actionId, kind: "breaker", hit });
      // RDM also breaks at the start of a hard cast (prepare).
      const cast = s.castMs[i] ?? 0;
      if (job === "RDM" && cast > 0)
        steps.push({
          at: s.starts[i] ?? at,
          actionId: s.actionId,
          kind: "breaker",
          hit,
        });
    });
  }
  for (const at of deaths)
    steps.push({ at, actionId: 0, kind: "death", hit: false });
  // Same ms: deaths first, then hooks before casts (a prepare precedes its own damage).
  const order = { death: 0, breaker: 1, cast: 2 };
  steps.sort((a, b) => a.at - b.at || order[a.kind] - order[b.kind]);
  const meikyo = effects.find((e) => e.effectId === MEIKYO)?.spans ?? [];
  const issues: ComboIssue[] = [];
  let chain: Step[] = [];
  let lastGcd = 0;
  const record = (type: ComboIssue["type"], step: Step) =>
    issues.push({
      type,
      at: step.at,
      actionId: step.actionId,
      chain: chain.map((c) => c.actionId),
    });
  const broken = (step: Step) => {
    record("break", step);
    chain = [];
  };
  const expired = (at: number) => at > lastGcd + TIMEOUT_MS && chain.length > 0;
  // Whether the combo goes on after this step (xivanalysis checkCombo).
  const check = (combo: Combo, step: Step) => {
    const last = chain.at(-1)?.actionId;
    // The last Meikyo GCD shares its ms with the status removal; it still counts as under Meikyo.
    if (
      job === "SAM" &&
      !SAM_STARTERS.includes(step.actionId) &&
      meikyo.some(([a, b]) => a <= step.at && step.at <= b)
    )
      return false;
    if (last === undefined) {
      if (combo.start) return true;
      record("uncomboed", step);
      chain = [];
      return false;
    }
    if (combo.start) {
      broken(step);
      return true;
    }
    if (combo.from.includes(last)) return !endsAt(step.actionId, combo, level);
    broken(step);
    return false;
  };
  for (const step of steps) {
    if (step.kind === "death") {
      chain = [];
      continue;
    }
    const combo = COMBOS.get(step.actionId);
    if (step.kind === "breaker") {
      if (!combo?.breaks || chain.length === 0) continue;
      // SAM: an expired combo is a timeout, not a break; the chain stays for the next GCD (as xivanalysis).
      if (job === "SAM" && expired(step.at)) record("timeout", step);
      else broken(step);
      continue;
    }
    if (combo === undefined) continue;
    if (combo.gcd && (combo.combo || combo.breaks)) {
      const due = lastGcd + TIMEOUT_MS;
      if (expired(step.at)) {
        const quiet = downtime.some(
          ([a, b]) => Math.min(b, due) > Math.max(a, due - DOWNTIME_GRACE_MS),
        );
        if (!quiet) record("timeout", step);
        chain = [];
      }
      lastGcd = step.at;
    }
    if (combo.combo) {
      if (!step.hit) {
        record("failed", step);
        chain = [];
        continue;
      }
      if (check(combo, step)) chain.push(step);
      else chain = [];
    }
    if (combo.breaks && chain.length > 0) broken(step);
  }
  return issues;
}
