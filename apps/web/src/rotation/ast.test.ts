import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { astDraw, divinationExtras } from "./ast";
import { skills } from "./test-fixtures";

const status = (
  kind: "add" | "remove",
  effectId: number,
  at: number,
  targetId = "10000001",
): OwnStatus => ({
  kind,
  effectId,
  self: targetId === "10000001",
  targetId,
  at,
  durationMs: 15000,
  count: 0,
});

test("the prepull card makes the first draw an overwrite unless played; an unused Lord also counts", () => {
  const draw = astDraw(
    skills(
      [
        [37017, 5000],
        [37023, 6000],
        [37018, 65000],
      ],
      [],
    ),
    [],
    120000,
  );
  expect(draw).toEqual({ cards: 3, maxCards: 3, missed: 0, overwritten: 2 });
});

test("holding Draw past a whole cycle loses one; a death clears the cards held", () => {
  const draw = astDraw(
    skills(
      [
        [37017, 5000],
        [37023, 6000],
        [7444, 7000],
        [37017, 140000],
      ],
      [],
    ),
    [100000],
    200000,
  );
  expect(draw).toEqual({ cards: 3, maxCards: 5, missed: 1, overwritten: 1 });
});

test("Divination counts cards put on players in the window and any Lightspeed change", () => {
  const extras = divinationExtras(
    [
      { fromMs: 10000, toMs: 30000 },
      { fromMs: 130000, toMs: 150000 },
    ],
    [
      status("add", 3887, 9000, "10000002"),
      status("add", 3887, 12000, "10000002"),
      status("add", 3889, 15000, "40000001"),
      status("add", 841, 30000),
      status("add", 3889, 131000, "10000003"),
      status("add", 3887, 149000, "10000001"),
      status("remove", 841, 140000),
    ],
  );
  expect(extras).toEqual([
    { fromMs: 10000, toMs: 30000, cards: 1, lightspeed: false },
    { fromMs: 130000, toMs: 150000, cards: 2, lightspeed: true },
  ]);
});
