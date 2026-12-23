import { expect, test } from "vitest";
import { PATCHES, rulesFor } from "./patch";
import { SUPPORTED, supportOf, VERIFIED, versionsOf } from "./support";

test("a file is verified only for a checked plugin, region and game version", () => {
  const tc = { plugin: "3.0.3.7", region: "TraditionalChinese" };
  expect(supportOf(tc, "", "")).toMatchObject({
    level: "unverified",
    missing: ["version"],
  });
  expect(supportOf(tc, "", " 7.3 ")).toEqual({
    level: "verified",
    region: "TraditionalChinese",
    version: "7.3",
    missing: [],
  });
  // The plugin says Global, but the user corrects the region.
  const global = { plugin: "3.0.3.7", region: "Global" };
  expect(supportOf(global, "TraditionalChinese", "7.3").level).toBe("verified");
  expect(
    supportOf({ plugin: undefined, region: undefined }, "", "").missing,
  ).toEqual(["plugin", "region", "version"]);
  expect(supportOf(undefined, "Chinese", "7.3")).toMatchObject({
    level: "unverified",
    missing: ["plugin"],
  });
});

test("compared game data without a real log is supported, never verified", () => {
  for (const region of ["Global", "Chinese", "Korean"])
    for (const version of ["7.0", "7.1", "7.2", "7.3", "7.4", "7.5"])
      expect(
        supportOf({ plugin: "3.0.3.7", region }, "", version),
      ).toMatchObject({ level: "supported", missing: [] });
  // The game data holds for any plugin version; its lines were checked for one only.
  const other = { plugin: "9.9.9.9", region: "TraditionalChinese" };
  expect(supportOf(other, "", "7.3").level).toBe("supported");
  expect(supportOf(other, "", "7.4")).toMatchObject({
    level: "unverified",
    missing: ["combination"],
  });
  const tc = { plugin: "3.0.3.7", region: "TraditionalChinese" };
  for (const version of ["7.0", "7.1", "7.2"])
    expect(supportOf(tc, "", version).level).toBe("supported");
  expect(supportOf(tc, "", "7.3").level).toBe("verified");
  // Only the Global version had 7.01 with rules of its own.
  const korean = { plugin: "3.0.3.7", region: "Korean" };
  expect(supportOf(korean, "", "7.01").level).toBe("unverified");
});

test("the picker offers each region's own versions, all with rules", () => {
  expect(versionsOf("TraditionalChinese")).toEqual([
    "7.0",
    "7.1",
    "7.2",
    "7.3",
  ]);
  const later = ["7.0", "7.1", "7.2", "7.3", "7.4", "7.5"];
  expect(versionsOf("Chinese")).toEqual(later);
  expect(versionsOf("Korean")).toEqual(later);
  expect(versionsOf("Global")).toEqual(PATCHES);
  expect(versionsOf("")).toEqual([]);
  for (const r of [...VERIFIED, ...SUPPORTED])
    for (const v of versionsOf(r.region))
      expect(PATCHES).toContain(rulesFor(r.region, v));
});
