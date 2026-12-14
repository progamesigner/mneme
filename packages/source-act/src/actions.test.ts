import { describe, expect, it } from "vitest";
import { ACTION_ROWS } from "./action-data";
import { actionInfo, actionKind } from "./actions";
import { COOLDOWN_ROWS } from "./cooldown-data";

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
    expect(info(16498)).toEqual(["gcd", 20000, 2, 2500, "MCH.DRILL", true]); // Drill
    expect(actionInfo(16499)?.group).toBe("MCH.DRILL"); // Bioblaster shares Drill's charges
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
    for (const line of lines)
      expect(line).toMatch(/^\d+ \d+ \d+ \d+ (-|[A-Z]+\.\w+)$/);
    expect(new Set(lines.map((l) => l.split(" ")[0])).size).toBe(lines.length);
  });
});
