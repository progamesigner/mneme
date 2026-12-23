import type { OwnStatus, SkillRow } from "../report";

const ASTRAL_DRAW = 37017;
const UMBRAL_DRAW = 37018;
const PLAY_I = [37023, 37026];
const LORD_OF_CROWNS = 7444;
const OFFENSIVE_CARDS = [3887, 3889];
const LIGHTSPEED = 841;
// Draw's 55 s cooldown plus the 5 s xivanalysis adds to line it up with Divination.
const DRAW_CYCLE_MS = 60000;
// In 7.0 alone the cooldown was 60 s.
export const DRAW_CYCLE_7_0_MS = 65000;
// xivanalysis: about 3 GCDs at the end, and the opener draw held for burst.
const OGCD_ALLOWANCE_MS = 7500;
const OPENER_DRIFT_MS = 7500;

export type AstDraw = Readonly<{
  // Cards obtained (the prepull card plus draws) against the most the pull allowed.
  cards: number;
  maxCards: number;
  // Whole draw cycles lost to holding Draw (0 when none).
  missed: number;
  // Draws while a Play I card or Lord of Crowns was still unused.
  overwritten: number;
}>;

// xivanalysis AST Draw: the prepull card counts as drawn, so the first draw overwrites unless it was played.
export function astDraw(
  skills: readonly SkillRow[],
  deaths: readonly number[],
  durationMs: number,
  cycleMs = DRAW_CYCLE_MS,
): AstDraw {
  type Step = { at: number; order: number; id: number };
  const steps: Step[] = [];
  for (const s of skills)
    if (!s.pet)
      for (const at of s.times) steps.push({ at, order: 0, id: s.actionId });
  for (const at of deaths) steps.push({ at, order: 1, id: 0 });
  steps.sort((a, b) => a.at - b.at || a.order - b.order);
  let readyAt = 0;
  let drift = 0;
  let draws = 0;
  let overwritten = 0;
  let play = true;
  let lord = true;
  for (const { at, order, id } of steps) {
    if (order === 1) {
      play = false;
      lord = false;
    } else if (id === ASTRAL_DRAW || id === UMBRAL_DRAW) {
      if (at > 0) {
        drift += Math.max(0, at - readyAt);
        readyAt = cycleMs + Math.max(readyAt, at);
        draws++;
      }
      if (play || lord) overwritten++;
      play = true;
      if (id === ASTRAL_DRAW) lord = true;
    } else if (PLAY_I.includes(id)) play = false;
    else if (id === LORD_OF_CROWNS) lord = false;
  }
  drift += Math.max(0, durationMs - readyAt) - OGCD_ALLOWANCE_MS;
  drift = Math.min(durationMs, drift);
  const fromDraws = Math.ceil(
    Math.max(0, durationMs - OGCD_ALLOWANCE_MS - OPENER_DRIFT_MS) / cycleMs,
  );
  return Object.freeze({
    cards: 1 + draws,
    maxCards: fromDraws + 1,
    missed: Math.max(0, Math.floor(drift / cycleMs)),
    overwritten,
  });
}

export type DivinationExtra = Readonly<{
  fromMs: number;
  toMs: number;
  // Balance or Spear put on a player while the window was open (xivanalysis expects 2).
  cards: number;
  // Lightspeed gained or lost while the window was open.
  lightspeed: boolean;
}>;

// xivanalysis Divination ExpectedCardsEvaluator and LightspeedEvaluator, per window [from, to).
export const divinationExtras = (
  windows: readonly Readonly<{ fromMs: number; toMs: number }>[],
  statuses: readonly OwnStatus[],
): readonly DivinationExtra[] =>
  windows.map(({ fromMs, toMs }) => {
    const inside = statuses.filter((s) => s.at >= fromMs && s.at < toMs);
    return Object.freeze({
      fromMs,
      toMs,
      cards: inside.filter(
        (s) =>
          s.kind === "add" &&
          OFFENSIVE_CARDS.includes(s.effectId) &&
          s.targetId.startsWith("10"),
      ).length,
      lightspeed: inside.some((s) => s.self && s.effectId === LIGHTSPEED),
    });
  });
