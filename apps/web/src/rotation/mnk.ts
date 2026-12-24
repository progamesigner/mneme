import { deepFreeze } from "@review/source-act";
import { BLITZES, FORM_GCDS, OPO } from "../jobs/mnk";
import { ownCasts } from "../own";
import type { OwnStatus, SkillRow } from "../report";
import { overlap, type Span, within } from "../spans";

type Nadi = "lunar" | "solar";
// The nadi each blitz gives; Celestial Revolution (either) and the two that spend both are not here.
const NADI: ReadonlyMap<number, Nadi> = new Map([
  [36948, "lunar"],
  [3545, "lunar"],
  [25882, "solar"],
  [25768, "solar"],
]);
const REVOLUTION = 25765;
const FORM_SHIFT = 4262;
const FIRES_REPLY = 36950;
const PERFECT_BALANCE = 69;
const FORMS = [107, 108, 109];
const OPO_FORM = 107;
const PB_STATUS = 110;
const FORMLESS = 2513;
const TRACKED = [...FORMS, PB_STATUS, FORMLESS];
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

const ratio = () => ({ correct: 0, total: 0 });
const count = (r: { correct: number; total: number }, correct: boolean) => {
  r.total++;
  if (correct) r.correct++;
};

// xivanalysis MNK Forms, PerfectBalance, Bookending and Revolution. ACT logs status lines after the cast of
// the same ms, so casts go first, then deaths, then status lines in log order.
export function mnkCheck(
  skills: readonly SkillRow[],
  statuses: readonly OwnStatus[],
  deaths: readonly number[],
  downtime: readonly Span[],
  durationMs: number,
): MnkCheck {
  const has = new Set<number>();
  const n = { formless: 0, reset: 0, skipped: 0, dropped: 0 };
  const formlessUse = ratio();
  const balanceAfterOpo = ratio();
  const firesReplyAfterOpo = ratio();
  let formlessOverwrites = 0;
  let revolutions = 0;

  // The last status change of a form, and whether it gave one.
  let formHook = false;
  let lastChanged = 0;
  let lastDropped = 0;
  // Perfect Balance ended and no GCD without a form has followed yet.
  let fresh = false;
  const form = (id: number, at: number) => {
    const away = overlap(downtime, lastChanged, at) > 0;
    const opo = OPO.includes(id);
    if (id === FORM_SHIFT) {
      if (!away) n.skipped++;
    } else if (!has.has(PB_STATUS) && !has.has(FORMLESS)) {
      const held = FORMS.find((f) => has.has(f));
      // In Opo-opo form no GCD counts as a form mistake.
      if (held !== undefined) {
        if (held !== OPO_FORM && opo) n.reset++;
      } else if (fresh) fresh = false;
      else {
        if (!away && lastDropped - lastChanged > FORM_TIMEOUT_MS) n.dropped++;
        if (opo) n.formless++;
      }
    }
  };

  type Balance = { at: number; stacks: number; used: number; bads: number };
  const balances: Balance[] = [];
  let current: Balance | undefined;
  let timeoutAt = Infinity;
  const save = () => {
    if (current) balances.push(current);
    current = undefined;
    timeoutAt = Infinity;
  };

  const nadi = new Set<Nadi>();
  let nadiOvercap = 0;
  const blitz = (id: number) => {
    save();
    const gained =
      id === REVOLUTION
        ? nadi.has("lunar")
          ? "solar"
          : "lunar"
        : NADI.get(id);
    if (!gained) nadi.clear();
    else if (nadi.has(gained)) nadiOvercap++;
    else nadi.add(gained);
  };

  let lastForm = 0;
  const cast = (id: number, at: number, gcd: boolean) => {
    const isForm = FORM_GCDS.includes(id);
    const isBlitz = BLITZES.includes(id);
    if (formHook && gcd) form(id, at);
    if (current && id === FORM_SHIFT) current.bads++;
    if (current && isForm) current.used++;
    if (isBlitz) blitz(id);
    if (isForm) {
      lastForm = id;
      if (has.has(FORMLESS)) count(formlessUse, OPO.includes(id));
    }
    if (
      (isBlitz || id === FORM_SHIFT || id === FIRES_REPLY) &&
      has.has(FORMLESS) &&
      !within(downtime, at)
    ) {
      formlessOverwrites++;
      count(formlessUse, false);
    }
    if (id === PERFECT_BALANCE) count(balanceAfterOpo, OPO.includes(lastForm));
    if (id === FIRES_REPLY) count(firesReplyAfterOpo, OPO.includes(lastForm));
    if (id === REVOLUTION) revolutions++;
  };

  const status = ({ effectId, kind, at, count: stacks }: OwnStatus) => {
    const added = kind === "add";
    if (added) has.add(effectId);
    else has.delete(effectId);
    if (FORMS.includes(effectId)) {
      if (added) lastChanged = at;
      else lastDropped = at;
      formHook = added;
    } else if (effectId === PB_STATUS && added) {
      if (stacks === PB_STACKS || !current)
        current = { at, stacks, used: 0, bads: 0 };
    } else if (effectId === PB_STATUS) {
      fresh = true;
      if (at - (current?.at ?? 0) === PB_DURATION_MS) save();
      else timeoutAt = at + BEAST_TIMEOUT_MS;
    }
  };

  const steps = [
    ...ownCasts(skills).map((c) => ({
      at: c.at,
      order: 0,
      run: () => cast(c.id, c.at, c.gcd),
    })),
    // Deaths after the pull's end (kept by the report) would clear the nadi xivanalysis reads at the end.
    ...deaths
      .filter((at) => at <= durationMs)
      .map((at) => ({ at, order: 1, run: () => nadi.clear() })),
    ...statuses
      .filter((s) => s.self && TRACKED.includes(s.effectId))
      .map((s) => ({ at: s.at, order: 2, run: () => status(s) })),
  ].sort((a, b) => a.at - b.at || a.order - b.order);
  for (const { at, run } of steps) {
    if (at >= timeoutAt) save();
    run();
  }
  save();
  const left = nadiOvercap % 3;
  return deepFreeze({
    ...n,
    balances,
    nadiOvercap,
    lostPhantomRushes:
      Math.floor(nadiOvercap / 3) + (left > 0 && nadi.size >= 3 - left ? 1 : 0),
    formlessUse,
    balanceAfterOpo,
    firesReplyAfterOpo,
    formlessOverwrites,
    revolutions,
  });
}
