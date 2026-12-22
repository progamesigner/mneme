import { actionInfo } from "@review/source-act";
import { expect, test } from "vitest";
import { burstRecastMs, outOfReach, type WindowUses } from "./burst";
import { BURST_NAMES } from "./burst-data";

const s = (seconds: number) => seconds * 1000;
// A window from a to b seconds, met by presses at the given seconds (none: missed).
const w = (a: number, b: number, ...uses: number[]): WindowUses => ({
  fromMs: s(a),
  toMs: s(b),
  uses: uses.map(s),
});
// For each window: met, counted as missed, or left out as out of reach.
const verdicts = (windows: readonly WindowUses[], recast: number) => {
  const gone = outOfReach(windows, s(recast));
  return windows.map((x, i) =>
    x.uses.length ? "met" : gone[i] ? "cooling" : "missed",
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
  ].filter(([id]) => id !== 49);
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
  const missed = windows.flatMap((x, i) => (x.uses.length ? [] : [i]));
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
    const counted = windows.flatMap((x, i) =>
      x.uses.length || gone[i] ? [] : [i],
    );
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
    const counted = windows.filter((x, i) => !x.uses.length && !gone[i]);
    expect(counted.length, `seed ${seed}`).toBe(brute(windows, recast));
  }
});
