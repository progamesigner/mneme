import { actionInfo } from "@review/source-act";
import { expect, test } from "vitest";
import {
  burstCheck,
  burstRecastMs,
  LATE_MS,
  outOfReach,
  type WindowUses,
} from "./burst";
import { BURST_NAMES } from "./burst-data";
import type { SkillRow } from "./report";

const s = (seconds: number) => seconds * 1000;
// A window from a to b seconds, met by presses at the given seconds (none: missed).
const w = (a: number, b: number, ...uses: number[]): WindowUses => ({
  fromMs: s(a),
  toMs: s(b),
  met: uses.length > 0,
  uses: uses.map(s),
});
// For each window: met, counted as missed, or left out as out of reach.
const verdicts = (windows: readonly WindowUses[], recast: number) => {
  const gone = outOfReach(windows, s(recast));
  return windows.map((x, i) =>
    x.met ? "met" : gone[i] ? "cooling" : "missed",
  );
};

test("two windows 24 s apart: a 120 s cooldown can meet one, so the other is out of reach", () => {
  expect(verdicts([w(370, 390, 372), w(394, 414)], 120)).toEqual([
    "met",
    "cooling",
  ]);
  // Pressing in the first would have pushed out the press that met the second.
  expect(verdicts([w(370, 390), w(394, 414, 396)], 120)).toEqual([
    "cooling",
    "met",
  ]);
  // Both missed: one could have been met, so it counts once.
  expect(verdicts([w(370, 390), w(394, 414)], 120)).toEqual([
    "missed",
    "cooling",
  ]);
});

test("a press that met no window does not put the next window out of reach", () => {
  // The press at 300 s met nothing, so it is not a use here; pressing it later was the better play.
  expect(verdicts([w(370, 390)], 120)).toEqual(["missed"]);
});

test("ties: a press at the window's end is too late, one exactly a cooldown before the next use is in time", () => {
  expect(verdicts([w(200, 220, 250 - 120), w(250, 270)], 120)).toEqual([
    "met",
    "missed",
  ]);
  expect(verdicts([w(0, 20, 0), w(40, 60)], 60)).toEqual(["met", "cooling"]);
  expect(verdicts([w(0, 20), w(60, 80, 60)], 60)).toEqual(["missed", "met"]);
});

test("three windows in a row: each press pushes the earliest next one later", () => {
  expect(verdicts([w(0, 20), w(44, 64), w(88, 108)], 60)).toEqual([
    "missed",
    "missed",
    "cooling",
  ]);
});

test("the two reported counterexamples now count 0 of 2 and 1 of 2", () => {
  // 1:27 still reaches 1:16-1:30; 2:27 misses 2:05-2:17.
  expect(verdicts([w(27, 37), w(76, 90), w(125, 137)], 60)).toEqual([
    "missed",
    "missed",
    "cooling",
  ]);
  // After the 0:24 press, 2:24 reaches 2:03-2:26 and the 3:41 window is out of reach.
  expect(verdicts([w(32, 39, 24), w(123, 146), w(221, 244)], 120)).toEqual([
    "met",
    "missed",
    "cooling",
  ]);
});

test("a press that fits the window but would push out a later press that met a window is not counted", () => {
  expect(verdicts([w(0, 20), w(45, 65, 50)], 60)).toEqual(["cooling", "met"]);
});

test("the cooldown rule applies to single-charge oGCD burst actions with a known cooldown only", () => {
  const ids = [
    ...BURST_NAMES.trim()
      .split("\n")
      .map((l) => l.split(" ").map(Number)),
  ].filter(([id]) => id !== 49 && id !== 1822);
  for (const [id = 0, action = 0] of ids) {
    const info = action ? actionInfo(action, 100) : undefined;
    const r = burstRecastMs(id);
    if ((info?.charges ?? 0) >= 2 || info?.kind !== "ogcd")
      expect(r, String(id)).toBeUndefined();
    else if (r !== undefined) expect(r).toBe(info.recastMs);
  }
  // Opened by the gauge, not the cooldown: Enshroud, Reawaken.
  expect(burstRecastMs(2593)).toBeUndefined();
  expect(burstRecastMs(3670)).toBeUndefined();
  expect(burstRecastMs(1878)).toBe(120000);
  expect(burstRecastMs(1864)).toBe(60000);
});

// A small seeded generator, so a failure names its seed.
function random(seed: number) {
  let x = seed >>> 0 || 1;
  return (n: number) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % n;
  };
}

// Brute force, sharing nothing with outOfReach: presses that met windows stay where they are; each missed window may
// get one press at a whole second inside it, at least the cooldown from every other press. The most missed windows
// that can all get one; with `only`, how many of exactly those can. Added presses rise window by window, so only the
// last one added can be within a cooldown of the next; the search remembers each (window, last press) it tried.
function brute(
  windows: readonly WindowUses[],
  recast: number,
  only?: readonly number[],
): number {
  const fixed = windows.flatMap((x) => x.uses);
  const missed = windows.flatMap((x, i) => (x.met ? [] : [i]));
  const seen = new Map<string, number>();
  const go = (k: number, last: number | undefined): number => {
    if (k === missed.length) return 0;
    const key = `${k} ${last}`;
    const known = seen.get(key);
    if (known !== undefined) return known;
    const i = missed[k] ?? 0;
    const x = windows[i];
    let best = only?.includes(i) ? Number.NEGATIVE_INFINITY : go(k + 1, last);
    if (x && (!only || only.includes(i)))
      for (let t = x.fromMs; t < x.toMs; t += 1000)
        if (
          (last === undefined || t - last >= recast) &&
          fixed.every((p) => Math.abs(p - t) >= recast)
        )
          best = Math.max(best, 1 + go(k + 1, t));
    seen.set(key, best);
    return best;
  };
  return go(0, undefined);
}

function sample(next: (n: number) => number) {
  const recast = s([30, 60, 120][next(3)] ?? 60);
  const windows: WindowUses[] = [];
  let at = 0;
  for (let k = 0; k < 2 + next(4); k++) {
    at += s(5 + next(80));
    const len = s(3 + next(25));
    const met = next(3) === 0;
    windows.push({
      fromMs: at,
      toMs: at + len,
      met,
      uses: met ? [at - s(next(10)) + s(next(3))] : [],
    });
    at += len;
  }
  return { windows, recast };
}

test("every missed window counted can be met together, keeping the presses that met windows", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { windows, recast } = sample(random(seed));
    const gone = outOfReach(windows, recast);
    const counted = windows.flatMap((x, i) => (x.met || gone[i] ? [] : [i]));
    if (counted.length === 0) continue;
    expect(brute(windows, recast, counted), `seed ${seed}`).toBe(
      counted.length,
    );
  }
});

test("no window that could be met is left out: the count matches the most that can be met", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { windows, recast } = sample(random(seed));
    const gone = outOfReach(windows, recast);
    const counted = windows.filter((x, i) => !x.met && !gone[i]);
    expect(counted.length, `seed ${seed}`).toBe(brute(windows, recast));
  }
});

const effect = (effectId: number, spans: (readonly [number, number])[]) => ({
  effectId,
  name: String(effectId),
  share: 0,
  party: false,
  spans,
});
// Only the fields the burst check reads.
const cast = (actionId: number, times: number[]) =>
  ({
    actionId,
    name: String(actionId),
    pet: false,
    times,
  }) as unknown as SkillRow;
// PLD: Fight or Flight (status 76, action 20, 60 s), checked against Battle Litany (786) from a DRG.
const pld = (
  fof: (readonly [number, number])[],
  litany: (readonly [number, number])[],
  casts: number[],
) => ({
  abbreviation: "PLD",
  level: 100,
  effects: [effect(76, fof), effect(786, litany)],
  skills: [cast(20, casts)],
});
const fofOf = (check: ReturnType<typeof burstCheck>) =>
  check?.statuses.find((x) => x.effectId === 76);

test("a window the status overlapped stays met when the cast that opened it is not in the log", () => {
  // Pressed before the log starts: no cast for the first window, a cast for the second.
  const check = burstCheck(
    pld(
      [
        [0, 20000],
        [70000, 90000],
      ],
      [
        [2000, 22000],
        [72000, 92000],
      ],
      [70000],
    ),
    200000,
    [],
  );
  expect(fofOf(check)).toMatchObject({ windows: 2, missed: [], cooling: [] });
  // The status landed more than PRESS_LEAD_MS after the logged cast.
  const late = burstCheck(
    pld(
      [
        [13000, 33000],
        [70000, 90000],
      ],
      [
        [12000, 32000],
        [72000, 92000],
      ],
      [10000, 70000],
    ),
    200000,
    [],
  );
  expect(fofOf(late)).toMatchObject({ windows: 2, missed: [], cooling: [] });
});

test("the cooldown rule never changes how many windows a status met, whatever casts the log lost", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const next = random(seed);
    const duration = s(400);
    const litany: [number, number][] = [];
    for (let at = s(next(30)); at < duration; at += s(30 + next(120)))
      litany.push([at, at + s(20)]);
    const fof: [number, number][] = [];
    const presses: number[] = [];
    for (let at = s(next(20)); at < duration; at += s(60 + next(90))) {
      const lag = s(next(4));
      presses.push(at);
      fof.push([at + lag, at + lag + s(20)]);
    }
    const kept = presses.filter(() => next(3) !== 0);
    const listed = litany.filter(([a]) => a < duration - LATE_MS);
    const met = listed.filter(([a, b]) =>
      fof.some(([x, y]) => x < b && y > a),
    ).length;
    for (const casts of [presses, kept, []]) {
      const x = fofOf(burstCheck(pld(fof, litany, casts), duration, []));
      expect(
        (x?.windows ?? 0) - (x?.missed.length ?? 0),
        `seed ${seed}, ${casts.length} of ${presses.length} casts`,
      ).toBe(met);
    }
  }
});

test("every action in the burst table is a player action, so its cooldown and name can be looked up", () => {
  const rows = BURST_NAMES.trim()
    .split("\n")
    .map((l) => l.split(" ").map(Number));
  for (const [id = 0, action = 0] of rows)
    if (action)
      expect(actionInfo(action, 100), `${id} ${action}`).toBeDefined();
  // Searing Light is the summoner's 25801, not the pet's 25842 of the same name.
  expect(rows.find(([id]) => id === 2703)?.[1]).toBe(25801);
  expect(burstRecastMs(2703)).toBe(120000);
});

test("Technical Finish takes Technical Step's cooldown, and any Finish counts as its press", () => {
  expect(burstRecastMs(1822)).toBe(actionInfo(15998, 100)?.recastMs);
  expect(burstRecastMs(1822)).toBe(120000);
  // Windows 24 s apart: a Quadruple Technical Finish met the first, so the second is out of reach.
  const dnc = (finish: number) =>
    burstCheck(
      {
        abbreviation: "DNC",
        level: 100,
        effects: [
          effect(1822, [[372000, 392000]]),
          effect(786, [
            [370000, 390000],
            [394000, 414000],
          ]),
        ],
        skills: [cast(finish, [371000])],
      },
      600000,
      [],
    )?.statuses.find((x) => x.effectId === 1822);
  for (const finish of [16004, 16193, 16194, 16195, 16196])
    expect(dnc(finish), String(finish)).toMatchObject({
      windows: 1,
      missed: [],
      cooling: [{ fromMs: 394000, toMs: 414000 }],
    });
});
