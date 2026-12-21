import { expect, test } from "vitest";
import { staleNotice } from "./stale";

test("a pull from an older analysis version always shows the banner with that version", () => {
  const stale = [undefined, 1];
  expect(staleNotice(stale, { view: "pull", file: 1 })).toEqual({
    kind: "banner",
    v: 1,
  });
  expect(staleNotice(stale, { view: "pull", file: 0 })).toBeUndefined();
  expect(staleNotice(stale, { view: "home" })).toBeUndefined();
});

test("the fights page names the version when everything shown is that old, and says mixed otherwise", () => {
  expect(staleNotice([2, 2], { view: "fights", files: [0, 1] })).toEqual({
    kind: "banner",
    v: 2,
  });
  expect(
    staleNotice([undefined, 2], { view: "fights", files: [0, 1] }),
  ).toEqual({ kind: "mixed" });
  expect(staleNotice([1, 2], { view: "fights", files: [0, 1] })).toEqual({
    kind: "mixed",
  });
  // Only the files shown count.
  expect(staleNotice([undefined, 2], { view: "fights", files: [1] })).toEqual({
    kind: "banner",
    v: 2,
  });
  expect(
    staleNotice([undefined, 2], { view: "fights", files: [0] }),
  ).toBeUndefined();
  expect(
    staleNotice([undefined, undefined], { view: "fights", files: [0, 1] }),
  ).toBeUndefined();
});
