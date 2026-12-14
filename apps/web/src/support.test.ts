import { expect, test } from "vitest";
import { supportOf } from "./support";

test("a file is verified only for a checked plugin, region and game version", () => {
  const tc = { plugin: "3.0.3.7", region: "TraditionalChinese" };
  expect(supportOf(tc, "", "").missing).toEqual(["version"]);
  expect(supportOf(tc, "", " 7.3 ")).toMatchObject({
    verified: true,
    region: "TraditionalChinese",
    version: "7.3",
    missing: [],
  });
  // The plugin says Global, but the user corrects the region.
  const global = { plugin: "3.0.3.7", region: "Global" };
  expect(supportOf(global, "", "7.3").missing).toEqual(["combination"]);
  expect(supportOf(global, "TraditionalChinese", "7.3").verified).toBe(true);
  expect(supportOf(tc, "", "7.4").missing).toEqual(["combination"]);
  expect(
    supportOf({ plugin: undefined, region: undefined }, "", "").missing,
  ).toEqual(["plugin", "region", "version"]);
  expect(supportOf(undefined, "Chinese", "7.3").missing).toEqual(["plugin"]);
});
