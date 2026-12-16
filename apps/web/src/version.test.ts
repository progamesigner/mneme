import { expect, test } from "vitest";
import { versionLabel } from "./version";

test("the version label puts the short commit in SemVer build metadata", () => {
  expect(versionLabel("1.4.0", "0123456789abcdef")).toBe("v1.4.0+0123456");
  // Without a commit (a build outside git) only the version shows.
  expect(versionLabel("1.4.0", "")).toBe("v1.4.0");
});
