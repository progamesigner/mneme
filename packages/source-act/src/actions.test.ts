import { describe, expect, it } from "vitest";
import { ACTION_ROWS } from "./action-data";
import {
  actionInfo,
  actionKind,
  isPvpAction,
  recastReductions,
} from "./actions";
import { COOLDOWN_ROWS } from "./cooldown-data";
import { TRAIT_ROWS } from "./trait-data";

describe("actionInfo", () => {
  it("classifies GCDs, abilities and everything else", () => {
    const info = (id: number) => {
      const a = actionInfo(id);
      return a && [a.kind, a.recastMs, a.charges, a.gcdMs, a.group, a.levelCap];
    };
    expect(info(25859)).toEqual(["gcd", 2500, 0, 2500, undefined, false]); // Glare III
    expect(info(24318)).toEqual(["gcd", 120000, 0, 2500, undefined, true]); // Pneuma
    expect(info(3571)).toEqual(["ogcd", 40000, 0, 0, undefined, true]); // Assize
    // Level-cap values from xivanalysis where XIVAPI has the base ones.
    expect(info(3570)).toEqual(["ogcd", 60000, 2, 0, undefined, true]); // Tetragrammaton: 2 charges
    expect(info(7561)).toEqual(["ogcd", 40000, 0, 0, undefined, true]); // Swiftcast: 40 s
    expect(info(16498)?.slice(0, 4)).toEqual(["gcd", 20000, 2, 2500]); // Drill
    // Bioblaster shares Drill's charges; Hypercharge has a group of its own.
    expect(actionInfo(16499)?.group).toBe(actionInfo(16498)?.group);
    expect(actionInfo(16498)?.group).toBeDefined();
    expect(actionInfo(17209)?.group).not.toBe(actionInfo(16498)?.group);
    expect(actionInfo(7527)?.gcdMs).toBe(1500); // Enchanted Riposte
    expect(actionKind(36918)).toBe("gcd"); // Supplication, a combo follow-up
    expect(actionKind(7)).toBe("other"); // auto attack
    expect(actionKind(3)).toBe("other"); // Sprint
    expect(actionKind(27524)).toBe("other"); // Pneuma's spell row off the GCD timer
  });

  it("has one well-formed line per action id", () => {
    const lines = ACTION_ROWS.trim().split("\n");
    expect(lines.length).toBeGreaterThan(1500);
    const ids = new Set<number>();
    for (const line of lines) {
      expect(line).toMatch(/^\d+ [go] \d+ \d+$/);
      ids.add(Number(line.split(" ")[0]));
    }
    expect(ids.size).toBe(lines.length);
  });

  it("has one well-formed cooldown line per action id", () => {
    const lines = COOLDOWN_ROWS.trim().split("\n");
    expect(lines.length).toBeGreaterThan(400);
    for (const line of lines) expect(line).toMatch(/^\d+ \d+ \d+ \d+ (-|\d+)$/);
    expect(new Set(lines.map((l) => l.split(" ")[0])).size).toBe(lines.length);
  });

  it("takes xivanalysis's patch-layer values, and XIVAPI's where the logs contradict them", () => {
    const info = (id: number) => {
      const a = actionInfo(id);
      return a && [a.recastMs, a.charges, a.levelCap];
    };
    expect(info(7430)).toEqual([60000, 2, true]); // Thin Air: 60 s, not 120 s
    expect(info(3573)).toEqual([120000, 2, true]); // Ley Lines: 2 charges
    expect(info(3606)).toEqual([60000, 2, true]); // Lightspeed: 60 s, 2 charges (patch 7.01 layer)
    expect(info(7492)).toEqual([5000, 0, true]); // Hissatsu: Gyoten: 5 s (patch 7.1 layer)
    expect(info(16144)).toEqual([30000, 0, true]); // Danger Zone: its data block opens with a comment
    expect(info(37017)).toEqual([55000, 0, true]); // Astral Draw: 55 s
    expect(info(34683)?.[0]).toBe(1000); // Subtractive Palette: gauge-gated, 1 s recast
  });

  it("takes recast and charges below the level cap from the traits learned by then", () => {
    const info = (id: number, level: number) => {
      const a = actionInfo(id, level);
      return a && [a.recastMs, a.charges];
    };
    expect(info(3606, 60)).toEqual([90000, 2]); // Lightspeed before Hyper Lightspeed (68)
    expect(info(3606, 68)).toEqual([60000, 2]);
    expect(info(7561, 90)).toEqual([60000, 0]); // Swiftcast before Enhanced Swiftcast (94)
    expect(info(7561, 94)).toEqual([40000, 0]);
    expect(info(16010, 60)?.[1]).toBe(1); // En Avant: 1, 2 at 68, 3 at 78
    expect(info(16010, 70)?.[1]).toBe(2);
    expect(info(2874, 70)?.[1]).toBe(2); // Gauss Round: third charge at 74
    expect(actionInfo(3606, 60)?.levelCap).toBe(true);
    expect(actionInfo(3573, 60)).toBe(actionInfo(3573)); // no trait changes Ley Lines
  });

  it("agrees with xivanalysis's level-cap values once every trait is learned, but for Enhanced Aurora", () => {
    const table = (text: string) =>
      text
        .trim()
        .split("\n")
        .map((l) => l.split(" "));
    const steps = table(TRAIT_ROWS).map((r) => r.map(Number));
    const base = new Map(
      table(ACTION_ROWS).map(([id, , r, c]) => [
        Number(id),
        [Number(r) * 100, Number(c)],
      ]),
    );
    const cap = new Map(
      table(COOLDOWN_ROWS).map(([id, r, c]) => [
        Number(id),
        [Number(r), Number(c)],
      ]),
    );
    const off: number[] = [];
    for (const id of new Set(steps.map(([id]) => id as number))) {
      const own = steps.filter(([i]) => i === id);
      const recast = own.findLast(([, , r]) => r)?.[2] ?? base.get(id)?.[0];
      const charges =
        own.findLast(([, , , c]) => c)?.[3] ?? base.get(id)?.[1] ?? 0;
      const [r, c] = cap.get(id) ?? [];
      if (
        (r || base.get(id)?.[0]) !== recast ||
        Math.max(1, c ?? 0) !== Math.max(1, charges)
      )
        off.push(id);
      expect([actionInfo(id)?.recastMs, actionInfo(id)?.charges]).toEqual([
        recast,
        charges,
      ]);
    }
    expect(off).toEqual([16151]); // xivanalysis gives Aurora one charge; trait 425 (84) gives two
  });

  it("lists the casts that shorten a cooldown", () => {
    expect(recastReductions(52)).toEqual([
      { actionIds: [3549, 3550, 16463, 16465], ms: 5000 },
    ]); // Infuriate
    expect(recastReductions(36980)).toEqual([
      { actionIds: [36978], ms: 15000 },
    ]); // Checkmate by Blazing Shot
    expect(recastReductions(7531)).toEqual([]);
    expect(recastReductions(52, 65)).toEqual([]); // Enhanced Infuriate comes at 66
    expect(recastReductions(36926, 84)).toHaveLength(1); // Enhanced Unmend at 84
  });
});

it("PvP actions come from the game data's IsPvP flag", () => {
  // Heavy Swing: 31 is the PvE action, 29074 the PvP one.
  expect(isPvpAction(29074)).toBe(true);
  expect(isPvpAction(31)).toBe(false);
  expect(isPvpAction(7)).toBe(false);
});
