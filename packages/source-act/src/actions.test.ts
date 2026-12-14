import { describe, expect, it } from "vitest";
import { ACTION_ROWS } from "./action-data";
import { actionInfo, actionKind } from "./actions";

describe("actionInfo", () => {
  it("classifies GCDs, abilities and everything else", () => {
    expect(actionInfo(25859)).toEqual({
      kind: "gcd",
      recastMs: 2500,
      charges: 0,
    }); // Glare III
    expect(actionInfo(24318)).toEqual({
      kind: "gcd",
      recastMs: 120000,
      charges: 0,
    }); // Pneuma
    expect(actionInfo(3571)).toEqual({
      kind: "ogcd",
      recastMs: 40000,
      charges: 0,
    }); // Assize
    expect(actionInfo(3606)).toEqual({
      kind: "ogcd",
      recastMs: 90000,
      charges: 2,
    }); // Lightspeed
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
});
