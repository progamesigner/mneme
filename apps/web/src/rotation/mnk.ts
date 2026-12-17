import type { OwnStatus, SkillRow } from "../report";

type Span = readonly [number, number];

const OPO = [53, 74, 25767, 36945];
const RAPTOR = [54, 61, 16473, 36946];
const COEURL = [56, 66, 70, 36947];
const FORM_ACTIONS = [...OPO, ...RAPTOR, ...COEURL];
const ELIXIR = [36948, 3545];
const SOLAR = [25882, 25768];
const RESET_NADI = [3543, 25769];
const REVOLUTION = 25765;
const BLITZ = [...ELIXIR, ...SOLAR, ...RESET_NADI, REVOLUTION];
const FORM_SHIFT = 4262;
const FIRES_REPLY = 36950;
const PERFECT_BALANCE = 69;
const FORMS = [107, 108, 109];
const OPO_FORM = 107;
const PB_STATUS = 110;
const FORMLESS = 2513;
// xivanalysis data: Perfect Balance lasts 30 s and applies 3 stacks; forms time out after 30 s.
const PB_DURATION_MS = 30000;
const PB_STACKS = 3;
const BEAST_TIMEOUT_MS = 20000;
const FORM_TIMEOUT_MS = 30000;

export type Ratio = Readonly<{ correct: number; total: number }>;
export type MnkCheck = Readonly<{
  // Forms: opo-opo GCDs without a form, opo-opo GCDs that reset a later form, Form Shift outside downtime,
  // forms that timed out.
  formless: number;
  reset: number;
  skipped: number;
  dropped: number;
  // Perfect Balance: one row per use with its stacks, form GCDs and Form Shifts in it.
  balances: readonly Readonly<{
    at: number;
    stacks: number;
    used: number;
    bads: number;
  }>[];
  // Blitzes onto a nadi already held, and the Phantom Rushes they cost.
  nadiOvercap: number;
  lostPhantomRushes: number;
  // Bookending: Formless Fist spent on opo-opo GCDs, Perfect Balance and Fire's Reply after an opo-opo GCD.
  formlessUse: Ratio;
  balanceAfterOpo: Ratio;
  firesReplyAfterOpo: Ratio;
  formlessOverwrites: number;
  revolutions: number;
}>;

const overlap = (from: number, to: number, spans: readonly Span[]) =>
  spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(to, b) - Math.max(from, a)),
    0,
  );
const inSpans = (at: number, spans: readonly Span[]) =>
  spans.some(([a, b]) => at >= a && at <= b);

// xivanalysis MNK Forms, PerfectBalance, Bookending and Revolution. ACT logs status lines after the cast of
// the same ms, so casts go first, then deaths, then status lines in log order.
export function mnkCheck(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): MnkCheck {
  type Step =
    | { at: number; order: number; kind: "cast"; id: number; gcd: boolean }
    | { at: number; order: number; kind: "death" }
    | {
        at: number;
        order: number;
        kind: "add" | "remove";
        status: number;
        count: number;
      };
  const steps: Step[] = [];
  for (const s of skills)
    if (!s.pet)
      for (const at of s.times)
        steps.push({
          at,
          order: 0,
          kind: "cast",
          id: s.actionId,
          gcd: s.kind === "gcd",
        });
  // Deaths after the pull's end (kept by the report) would clear the nadi xivanalysis reads at the end.
  for (const at of deaths)
    if (at <= durationMs) steps.push({ at, order: 1, kind: "death" });
  for (const s of statuses)
    if (s.self && [...FORMS, PB_STATUS, FORMLESS].includes(s.effectId))
      steps.push({
        at: s.at,
        order: 2,
        kind: s.kind,
        status: s.effectId,
        count: s.count,
      });
  steps.sort((a, b) => a.at - b.at || a.order - b.order);

  const has = new Set<number>();
  let formless = 0;
  let reset = 0;
  let skipped = 0;
  let dropped = 0;
  let formHook = false;
  let lastChanged: number | undefined;
  let lastDropped: number | undefined;
  let fresh: number | undefined;
  type Balance = { at: number; stacks: number; used: number; bads: number };
  const balances: Balance[] = [];
  let current: Balance | undefined;
  let timeoutAt: number | undefined;
  const nadi = new Set<"lunar" | "solar">();
  let nadiOvercap = 0;
  const gain = (v: "lunar" | "solar") => {
    if (nadi.has(v)) nadiOvercap++;
    else nadi.add(v);
  };
  const save = () => {
    if (current !== undefined) {
      balances.push(current);
      timeoutAt = undefined;
    }
    current = undefined;
  };
  let lastForm = 0;
  const formlessUse = { correct: 0, total: 0 };
  const balanceAfterOpo = { correct: 0, total: 0 };
  const firesReplyAfterOpo = { correct: 0, total: 0 };
  let formlessOverwrites = 0;
  let revolutions = 0;

  for (const step of steps) {
    if (timeoutAt !== undefined && step.at >= timeoutAt) {
      timeoutAt = undefined;
      save();
    }
    if (step.kind === "death") {
      nadi.clear();
      continue;
    }
    if (step.kind !== "cast") {
      if (step.kind === "add") has.add(step.status);
      else has.delete(step.status);
      if (FORMS.includes(step.status)) {
        if (step.kind === "add") lastChanged = step.at;
        else lastDropped = step.at;
        formHook = step.kind === "add";
      } else if (step.status === PB_STATUS) {
        if (step.kind === "add") {
          if (step.count === PB_STACKS || current === undefined)
            current = { at: step.at, stacks: step.count, used: 0, bads: 0 };
        } else {
          fresh = step.at;
          const lasted = step.at - (current?.at ?? 0);
          if (lasted === PB_DURATION_MS) save();
          else timeoutAt = step.at + BEAST_TIMEOUT_MS;
        }
      }
      continue;
    }
    const { at, id, gcd } = step;
    // Forms
    if (formHook && gcd) {
      const form = FORMS.find((f) => has.has(f)) ?? 0;
      const away =
        lastChanged === undefined ? 0 : overlap(lastChanged, at, downtime);
      if (id === FORM_SHIFT) {
        if (away === 0) skipped++;
      } else if (!has.has(PB_STATUS) && !has.has(FORMLESS)) {
        if (form === OPO_FORM) {
          // In Opo-opo form no GCD counts as a form mistake.
        } else if (form !== 0) {
          if (OPO.includes(id)) reset++;
        } else if (fresh !== undefined) fresh = undefined;
        else {
          if (
            away === 0 &&
            lastDropped !== undefined &&
            lastChanged !== undefined
          )
            if (lastDropped - lastChanged > FORM_TIMEOUT_MS) dropped++;
          if (OPO.includes(id)) formless++;
        }
      }
    }
    // Perfect Balance
    if (
      current !== undefined &&
      (id === FORM_SHIFT || FORM_ACTIONS.includes(id))
    ) {
      if (id === FORM_SHIFT) current.bads++;
      else current.used++;
    }
    if (BLITZ.includes(id)) {
      save();
      if (ELIXIR.includes(id)) gain("lunar");
      else if (SOLAR.includes(id)) gain("solar");
      else if (RESET_NADI.includes(id)) nadi.clear();
      else gain(nadi.has("lunar") ? "solar" : "lunar");
    }
    // Bookending
    if (FORM_ACTIONS.includes(id)) {
      lastForm = id;
      if (has.has(FORMLESS)) {
        if (OPO.includes(id)) formlessUse.correct++;
        formlessUse.total++;
      }
    }
    if (
      (BLITZ.includes(id) || id === FORM_SHIFT || id === FIRES_REPLY) &&
      !inSpans(at, downtime)
    )
      if (has.has(FORMLESS)) {
        formlessOverwrites++;
        formlessUse.total++;
      }
    if (id === PERFECT_BALANCE || id === FIRES_REPLY) {
      const ratio =
        id === PERFECT_BALANCE ? balanceAfterOpo : firesReplyAfterOpo;
      if (OPO.includes(lastForm)) ratio.correct++;
      ratio.total++;
    }
    if (id === REVOLUTION) revolutions++;
  }
  save();
  const left = nadiOvercap % 3;
  const lostPhantomRushes =
    Math.floor(nadiOvercap / 3) +
    ((left === 2 && nadi.size > 0) || (left === 1 && nadi.size === 2) ? 1 : 0);
  return Object.freeze({
    formless,
    reset,
    skipped,
    dropped,
    balances: Object.freeze(balances.map((b) => Object.freeze(b))),
    nadiOvercap,
    lostPhantomRushes,
    formlessUse: Object.freeze(formlessUse),
    balanceAfterOpo: Object.freeze(balanceAfterOpo),
    firesReplyAfterOpo: Object.freeze(firesReplyAfterOpo),
    formlessOverwrites,
    revolutions,
  });
}
