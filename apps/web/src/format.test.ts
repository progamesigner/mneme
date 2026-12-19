import { describe, expect, it } from "vitest";
import { shownNpcName } from "./format";

describe("shownNpcName", () => {
  const typed = { player: 2, custom: true } as const;
  const pet = { player: 1, custom: false } as const;
  it("hides a name a player typed for their own NPC when names are off or a share left it out", () => {
    expect(shownNpcName("Boco", typed, false)).toBeUndefined();
    expect(shownNpcName("", typed, true)).toBeUndefined();
    expect(shownNpcName("", typed, false)).toBeUndefined();
    expect(shownNpcName("Boco", typed, true)).toBe("Boco");
  });
  it("keeps game names of pets and unowned NPCs whether names show or not", () => {
    for (const show of [true, false]) {
      expect(shownNpcName("Eos", pet, show)).toBe("Eos");
      expect(shownNpcName("Ifrit", undefined, show)).toBe("Ifrit");
    }
  });
});
